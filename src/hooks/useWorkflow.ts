import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CityRecord, Client, CloudImage, Permission, Person, PersonInput, Point, ProductionStatus, Tag, WorkflowData, Weekday } from '../types'
import { buildGraph, cityIdOf, cleanName, normalizeName } from '../services/relationshipService'
import { ensurePositions, invalidateCities, isCityId } from '../utils/graphUtils'
import { isOpen } from '../utils/status'
import { TAG_COLORS } from '../utils/constants'
import { normalizeWeekdays } from '../utils/cargo'
import { loadWorkflow, saveWorkflow } from '../services/workflowRepository'
import { supabase } from '../services/supabase'

interface History { data: WorkflowData; past: WorkflowData[]; future: WorkflowData[] }
interface RealtimeBatch { byTable: Record<string, number>; count: number; firstEventAt: number }
const WORKFLOW_REALTIME_TABLES = ['items', 'item_tags', 'item_images', 'clients', 'cities', 'city_weekdays', 'tags'] as const
const mergeRealtimeBatches = (a: RealtimeBatch | null, b: RealtimeBatch): RealtimeBatch => {
  if (!a) return b
  const byTable = { ...a.byTable }
  for (const [table, count] of Object.entries(b.byTable)) byTable[table] = (byTable[table] ?? 0) + count
  return { byTable, count: a.count + b.count, firstEventAt: Math.min(a.firstEventAt, b.firstEventAt) }
}
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`

/** `can` vem do usuário logado: as ações protegidas se recusam a executar sem permissão (a UI esconder o botão não basta). */
export function useWorkflow(can: (p: Permission) => boolean = () => true, sessionUserId: string | null = null) {
  const canRef = useRef(can)
  canRef.current = can
  const [h, setH] = useState<History>(() => ({
    data: { people: [], tags: [], clients: [], cityRecords: [], positions: {} },
    past: [],
    future: []
  }))
  const [ready, setReady] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const dataRef = useRef(h.data)
  const queue = useRef(Promise.resolve())
  const savingRef = useRef(false)
  const reloadRef = useRef<(() => void) | null>(null)
  const afterSaveRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    let alive = true
    if (!sessionUserId) { setReady(false); return () => { alive = false } }
    let refreshInFlight = false
    let debounceTimer: number | undefined
    let pendingBatch: RealtimeBatch | null = null
    let deferredBatch: RealtimeBatch | null = null
    let flushRealtime: () => void = () => undefined
    let fullReloads = 0

    const scheduleDeferred = () => {
      if (!deferredBatch || !alive) return
      pendingBatch = mergeRealtimeBatches(pendingBatch, deferredBatch)
      deferredBatch = null
      window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(flushRealtime, 250)
    }

    const refresh = async (blocking = true, realtimeBatch?: RealtimeBatch) => {
      if (refreshInFlight) {
        if (realtimeBatch) deferredBatch = mergeRealtimeBatches(deferredBatch, realtimeBatch)
        return
      }
      refreshInFlight = true
      const startedAt = performance.now()
      if (blocking) setReady(false)
      if (realtimeBatch) fullReloads++
      try {
        const data = ensurePositions(await loadWorkflow())
        const durationMs = Math.round((performance.now() - startedAt) * 100) / 100
        console.info('[perf] workflow.load', { durationMs, calls: 7, source: realtimeBatch ? 'realtime' : blocking ? 'initial_or_retry' : 'queued' })
        if (realtimeBatch) console.info('[perf] workflow.realtime_update', {
          eventsByTable: realtimeBatch.byTable,
          eventsReceived: realtimeBatch.count,
          eventsGroupedByDebounce: Math.max(0, realtimeBatch.count - 1),
          fullReloads,
          queries: 7,
          durationMs: Math.round((performance.now() - realtimeBatch.firstEventAt) * 100) / 100
        })
        if (alive) { dataRef.current = data; setH({ data, past: [], future: [] }); setSaveError(null); setLoadError(null) }
      }
      catch (e) {
        const durationMs = Math.round((performance.now() - startedAt) * 100) / 100
        console.info('[perf] workflow.load', { durationMs, calls: 7, failed: true, source: realtimeBatch ? 'realtime' : blocking ? 'initial_or_retry' : 'queued' })
        if (realtimeBatch) console.info('[perf] workflow.realtime_update', {
          eventsByTable: realtimeBatch.byTable,
          eventsReceived: realtimeBatch.count,
          eventsGroupedByDebounce: Math.max(0, realtimeBatch.count - 1),
          fullReloads,
          queries: 7,
          durationMs: Math.round((performance.now() - realtimeBatch.firstEventAt) * 100) / 100,
          failed: true
        })
        if (alive) setLoadError(e instanceof Error ? e.message : 'Falha ao carregar dados do servidor.')
      }
      finally {
        refreshInFlight = false
        if (alive && blocking) setReady(true)
        scheduleDeferred()
      }
    }
    flushRealtime = () => {
      debounceTimer = undefined
      const batch = pendingBatch
      pendingBatch = null
      if (!batch || !alive) return
      if (savingRef.current || refreshInFlight) {
        deferredBatch = mergeRealtimeBatches(deferredBatch, batch)
        return
      }
      void refresh(false, batch)
    }
    reloadRef.current = () => {
      if (deferredBatch) scheduleDeferred()
      else void refresh(true)
    }
    afterSaveRef.current = () => { if (deferredBatch) scheduleDeferred() }
    void refresh(true)
    if (!supabase) { if (alive) setReady(true); return () => { alive = false } }
    const db = supabase
    const onRealtime = (table: typeof WORKFLOW_REALTIME_TABLES[number]) => {
      if (!alive) return
      const event: RealtimeBatch = { byTable: { [table]: 1 }, count: 1, firstEventAt: performance.now() }
      pendingBatch = mergeRealtimeBatches(pendingBatch, event)
      window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(flushRealtime, 250)
    }
    let channel = db.channel(`workflow-data:${crypto.randomUUID()}`)
    for (const table of WORKFLOW_REALTIME_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => onRealtime(table))
    }
    channel.subscribe()
    return () => { alive = false; window.clearTimeout(debounceTimer); reloadRef.current = null; afterSaveRef.current = null; void db.removeChannel(channel) }
  }, [sessionUserId])

  // Toda mutação passa por aqui: normaliza posições/cidades e registra histórico (desfazer/refazer).
  const commit = useCallback((fn: (d: WorkflowData) => WorkflowData) => {
    queue.current = queue.current.then(async () => {
      const before = dataRef.current
      const next = ensurePositions(fn(before))
      if (next === before) return
      savingRef.current = true
      setSaving(true)
      try {
        await saveWorkflow(before, next)
        dataRef.current = next
        setH((s) => ({ data: next, past: [...s.past.slice(-49), before], future: [] }))
        setSaveError(null)
      } catch (e) { setSaveError(e instanceof Error ? e.message : 'Não foi possível salvar no Supabase.') }
      finally {
        savingRef.current = false
        setSaving(false)
        afterSaveRef.current?.()
      }
    })
  }, [])

  /** Esvazia o desfazer/refazer (troca de usuário). Os dados atuais não mudam. */
  const clearHistory = useCallback(() => setH((s) => (s.past.length || s.future.length ? { data: s.data, past: [], future: [] } : s)), [])

  // O canvas só mostra itens em aberto; "Pronto" continua salvo em data.people.
  const openPeople = useMemo(() => h.data.people.filter(isOpen), [h.data.people])
  const graph = useMemo(() => buildGraph(openPeople), [openPeople])

  /** Nome e cidade do item vêm sempre do cliente cadastrado (e da cidade dele). */
  const resolve = (d: WorkflowData, clientId: string) => {
    const client = d.clients.find((c) => c.id === clientId)
    const city = client && d.cityRecords.find((c) => c.id === client.cityId)
    return client && city ? { client, city } : null
  }

  const addPerson = useCallback((input: PersonInput): string | null => {
    if (!canRef.current('addPerson')) return null
    const id = newId('person')
    const createdAt = Date.now() // data real do cadastro, gravada uma única vez
    commit((d) => {
      const r = resolve(d, input.clientId)
      if (!r) return d
      return { ...d, people: [...d.people, { id, name: r.client.name, city: r.city.name, clientId: r.client.id, tagIds: input.tagIds, notes: input.notes?.trim() || undefined, imageId: input.imageId ?? undefined, image: input.image ?? undefined, createdAt, status: 'pendente' }] }
    })
    return id
  }, [commit])

  const updatePerson = useCallback((id: string, input: PersonInput) => {
    const existing = h.data.people.find((p) => p.id === id)
    const contentChanged = !!existing && (existing.clientId !== input.clientId || (existing.notes ?? '').trim() !== (input.notes ?? '').trim() || existing.tagIds.length !== input.tagIds.length || existing.tagIds.some((tagId, index) => tagId !== input.tagIds[index]))
    const imageChanged = !!existing && (existing.image?.id ?? null) !== (input.image?.id ?? null)
    if (contentChanged && !canRef.current('editOrders')) return
    if (imageChanged && !canRef.current('editOrders') && !canRef.current('addPerson')) return
    commit((d) => {
      const old = d.people.find((p) => p.id === id)
      const r = resolve(d, input.clientId)
      if (!old || !r) return d
      const moved = cityIdOf(r.city.name) !== cityIdOf(old.city) || normalizeName(r.client.name) !== normalizeName(old.name)
      const people = d.people.map((p): Person => (p.id === id ? { ...p, name: r.client.name, city: r.city.name, clientId: r.client.id, tagIds: input.tagIds, notes: input.notes?.trim() || undefined, ...(canRef.current('addPerson') ? { imageId: input.imageId ?? undefined, image: input.image ?? undefined } : {}) } : p)) // sem permissão, a imagem não muda
      const positions = { ...d.positions }
      if (moved) invalidateCities(positions, people, [old.city, r.city.name]) // recalcula os agrupamentos afetados
      return { ...d, people, positions }
    })
  }, [commit, h.data.people])

  /** Migração automática (imagens locais antigas -> nuvem). Não entra no desfazer/refazer. */
  const applyCloudImages = useCallback((list: { personId: string; image: CloudImage }[]) => {
    const by = new Map(list.map((x) => [x.personId, x.image]))
    setH((s) => ({
      ...s,
      data: { ...s.data, people: s.data.people.map((p): Person => { const image = by.get(p.id); if (!image || p.image) return p; const { imageId: _legacy, ...rest } = p; return { ...rest, image } }) }
    }))
  }, [])

  const deletePeople = useCallback((ids: string[]) => {
    if (!canRef.current('deleteOrders')) return
    commit((d) => {
      const gone = d.people.filter((p) => ids.includes(p.id))
      const people = d.people.filter((p) => !ids.includes(p.id))
      const positions = { ...d.positions }
      invalidateCities(positions, people, gone.map((p) => p.city)) // reequilibra os agrupamentos afetados
      return { ...d, people, positions }
    })
  }, [commit])

  /** Altera só a situação (nada é apagado). Ao ir para Pronto o item sai do canvas e o agrupamento se reequilibra. */
  const setStatus = useCallback((id: string, status: ProductionStatus) => {
    if (!canRef.current('changeStatus')) return // validação na ação, não só na tela
    const now = Date.now() // instante exato da mudança (absoluto; exibido em America/Sao_Paulo)
    commit((d) => {
      const p = d.people.find((x) => x.id === id)
      if (!p || (p.status ?? 'pendente') === status) return d
      // finishedAt só existe enquanto o item está Pronto: gravado ao finalizar, apagado ao reabrir.
      const people = d.people.map((x): Person => {
        if (x.id !== id) return x
        const { finishedAt: _old, ...rest } = x
        return status === 'pronto' ? { ...rest, status, finishedAt: now } : { ...rest, status }
      })
      const positions = { ...d.positions }
      if (status === 'pronto') {
        delete positions[id]
        invalidateCities(positions, people.filter(isOpen), [p.city])
      } // ao reabrir, o item volta ao canvas e é encaixado no agrupamento da cidade
      return { ...d, people, positions }
    })
  }, [commit])

  const setPositions = useCallback((moved: Record<string, Point>) => {
    commit((d) => {
      const differs = Object.entries(moved).some(([id, p]) => !d.positions[id] || Math.abs(d.positions[id].x - p.x) > 0.5 || Math.abs(d.positions[id].y - p.y) > 0.5)
      return differs ? { ...d, positions: { ...d.positions, ...moved } } : d
    })
  }, [commit])

  const addTag = useCallback((name: string, color?: string): Tag | null => {
    if (!canRef.current('manageTags')) return null
    const existing = h.data.tags.find((t) => t.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())
    if (existing) return existing
    const tag: Tag = { id: newId('tag'), name: name.trim(), color: color ?? TAG_COLORS[h.data.tags.length % TAG_COLORS.length] }
    commit((d) => ({ ...d, tags: [...d.tags, tag] }))
    return tag
  }, [commit, h.data.tags])

  const updateTag = useCallback((id: string, patch: Partial<Omit<Tag, 'id'>>) => {
    if (!canRef.current('manageTags')) return
    commit((d) => ({ ...d, tags: d.tags.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  }, [commit])

  const deleteTag = useCallback((id: string) => {
    if (!canRef.current('manageTags')) return
    commit((d) => ({ ...d, tags: d.tags.filter((t) => t.id !== id), people: d.people.map((p) => ({ ...p, tagIds: p.tagIds.filter((x) => x !== id) })) }))
  }, [commit])

  // ---- Cadastros: cidades e clientes (propagam as mudanças para os itens do canvas) ----
  const taken = (list: { id: string; name: string }[], name: string, ignoreId?: string) =>
    list.some((x) => x.id !== ignoreId && normalizeName(x.name) === normalizeName(name))

  const addCity = useCallback((name: string, weekdays: Weekday[]): string | null => {
    if (!canRef.current('manageCities')) return 'Sem permissão para gerenciar cidades.'
    if (!cleanName(name)) return 'Informe o nome da cidade.'
    if (!weekdays.length) return 'Selecione ao menos um dia de carga.'
    if (taken(h.data.cityRecords, name)) return 'Essa cidade já está cadastrada.'
    const rec: CityRecord = { id: newId('cityrec'), name: cleanName(name), weekdays: normalizeWeekdays(weekdays) }
    commit((d) => ({ ...d, cityRecords: [...d.cityRecords, rec] }))
    return null
  }, [commit, h.data.cityRecords])

  const updateCity = useCallback((id: string, name: string, weekdays: Weekday[]): string | null => {
    if (!canRef.current('manageCities')) return 'Sem permissão para gerenciar cidades.'
    if (!cleanName(name)) return 'Informe o nome da cidade.'
    if (!weekdays.length) return 'Selecione ao menos um dia de carga.'
    if (taken(h.data.cityRecords, name, id)) return 'Essa cidade já está cadastrada.'
    commit((d) => {
      const old = d.cityRecords.find((c) => c.id === id)
      if (!old) return d
      const nn = cleanName(name)
      const positions = { ...d.positions }
      if (cityIdOf(old.name) !== cityIdOf(nn) && positions[cityIdOf(old.name)]) {
        positions[cityIdOf(nn)] = positions[cityIdOf(old.name)] // o nó da cidade mantém o lugar
        delete positions[cityIdOf(old.name)]
      }
      const clientIds = new Set(d.clients.filter((c) => c.cityId === id).map((c) => c.id))
      return {
        ...d, positions,
        cityRecords: d.cityRecords.map((c) => (c.id === id ? { ...c, name: nn, weekdays: normalizeWeekdays(weekdays) } : c)),
        people: d.people.map((p) => (p.clientId && clientIds.has(p.clientId) ? { ...p, city: nn } : p))
      }
    })
    return null
  }, [commit, h.data.cityRecords])

  const deleteCity = useCallback((id: string): string | null => {
    if (!canRef.current('manageCities')) return 'Sem permissão para gerenciar cidades.'
    const n = h.data.clients.filter((c) => c.cityId === id).length
    if (n > 0) return `Existem ${n} cliente(s) vinculados a esta cidade.`
    commit((d) => ({ ...d, cityRecords: d.cityRecords.filter((c) => c.id !== id) }))
    return null
  }, [commit, h.data.clients])

  const addClient = useCallback((name: string, cityId: string): string | null => {
    if (!canRef.current('manageClients')) return 'Sem permissão para gerenciar clientes.'
    if (!cleanName(name)) return 'Informe o nome do cliente.'
    if (!h.data.cityRecords.some((c) => c.id === cityId)) return 'Selecione uma cidade cadastrada.'
    if (h.data.clients.some((c) => c.cityId === cityId && normalizeName(c.name) === normalizeName(name))) return 'Esse cliente já existe nessa cidade.'
    const client: Client = { id: newId('client'), name: cleanName(name), cityId }
    commit((d) => ({ ...d, clients: [...d.clients, client] }))
    return null
  }, [commit, h.data.cityRecords, h.data.clients])

  const updateClient = useCallback((id: string, name: string, cityId: string): string | null => {
    if (!canRef.current('manageClients')) return 'Sem permissão para gerenciar clientes.'
    if (!cleanName(name)) return 'Informe o nome do cliente.'
    if (!h.data.cityRecords.some((c) => c.id === cityId)) return 'Selecione uma cidade cadastrada.'
    if (h.data.clients.some((c) => c.id !== id && c.cityId === cityId && normalizeName(c.name) === normalizeName(name))) return 'Esse cliente já existe nessa cidade.'
    commit((d) => {
      const city = d.cityRecords.find((c) => c.id === cityId)!
      const nn = cleanName(name)
      const positions = { ...d.positions }
      const touched = new Set<string>()
      const people = d.people.map((p) => {
        if (p.clientId !== id) return p
        if (normalizeName(p.name) !== normalizeName(nn) || cityIdOf(p.city) !== cityIdOf(city.name)) { touched.add(p.city); touched.add(city.name) }
        return { ...p, name: nn, city: city.name }
      })
      invalidateCities(positions, people, [...touched])
      return { ...d, positions, people, clients: d.clients.map((c) => (c.id === id ? { ...c, name: nn, cityId } : c)) }
    })
    return null
  }, [commit, h.data.cityRecords, h.data.clients])

  /** Excluir um cliente remove também os itens dele do canvas. */
  const deleteClient = useCallback((id: string) => {
    if (!canRef.current('manageClients')) return
    if (!canRef.current('deleteOrders') && h.data.people.some((p) => p.clientId === id)) return
    commit((d) => {
      const gone = d.people.filter((p) => p.clientId === id)
      const people = d.people.filter((p) => p.clientId !== id)
      const positions = { ...d.positions }
      invalidateCities(positions, people, gone.map((p) => p.city))
      return { ...d, clients: d.clients.filter((c) => c.id !== id), people, positions }
    })
  }, [commit, h.data.people])

  // Cidades são fixas: a organização só redistribui as pessoas ao redor das cidades onde já estão.
  const autoArrange = useCallback(() => commit((d) => ({
    ...d, positions: Object.fromEntries(Object.entries(d.positions).filter(([id]) => isCityId(id)))
  })), [commit])

  const undo = useCallback(() => queue.current = queue.current.then(async () => {
    const target = h.past[h.past.length - 1]; if (!target) return
    try { const before = dataRef.current; await saveWorkflow(before, target); dataRef.current = target; setH((s) => ({ data: target, past: s.past.slice(0, -1), future: [before, ...s.future] })); setSaveError(null) }
    catch (e) { setSaveError(e instanceof Error ? e.message : 'Não foi possível desfazer no servidor.') }
  }), [h.past])
  const redo = useCallback(() => queue.current = queue.current.then(async () => {
    const target = h.future[0]; if (!target) return
    try { const before = dataRef.current; await saveWorkflow(before, target); dataRef.current = target; setH((s) => ({ data: target, past: [...s.past, before], future: s.future.slice(1) })); setSaveError(null) }
    catch (e) { setSaveError(e instanceof Error ? e.message : 'Não foi possível refazer no servidor.') }
  }), [h.future])

  return {
    data: h.data, graph, ready, saving, saveError, loadError, retryLoad: () => reloadRef.current?.(), canUndo: h.past.length > 0, canRedo: h.future.length > 0,
    addPerson, updatePerson, applyCloudImages, deletePeople, setStatus, setPositions, openPeople,
    addTag, updateTag, deleteTag, autoArrange, undo, redo, clearHistory,
    addCity, updateCity, deleteCity, addClient, updateClient, deleteClient
  }
}

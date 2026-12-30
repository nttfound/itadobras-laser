import type { WorkflowData, Person, Tag, Client, CityRecord, Weekday, ProductionStatus, Point } from '../types'
import { requireSupabase } from './supabase'
import { cityIdOf } from './relationshipService'

type Row = Record<string, any>
const fail = (e: unknown): never => { throw e instanceof Error ? e : new Error('Falha de comunicação com o Supabase.') }
const rows = async (query: PromiseLike<{ data: any; error: any }>) => { const { data, error } = await query; if (error) fail(error); return data ?? [] }
const versions = new Map<string, number>()

export async function loadWorkflow(): Promise<WorkflowData> {
  const db = requireSupabase()
  const [cities, weekdays, clients, tags, items, itemTags, images] = await Promise.all([
    rows(db.from('cities').select('id,name,color,pos_x,pos_y,version')),
    rows(db.from('city_weekdays').select('city_id,weekday')),
    rows(db.from('clients').select('id,name,city_id,version')),
    rows(db.from('tags').select('id,name,color')),
    rows(db.from('items').select('id,client_id,notes,status,pos_x,pos_y,created_at,finished_at,image_id,version')),
    rows(db.from('item_tags').select('item_id,tag_id,position')),
    rows(db.from('item_images').select('id,public_id,secure_url,format,bytes,width,height,owner_type,owner_id,uploaded_at'))
  ])
  const dayMap = new Map<string, Weekday[]>()
  for (const r of weekdays) dayMap.set(r.city_id, [...(dayMap.get(r.city_id) ?? []), r.weekday as Weekday])
  const tagMap = new Map<string, string[]>()
  for (const r of [...itemTags].sort((a, b) => a.position - b.position)) tagMap.set(r.item_id, [...(tagMap.get(r.item_id) ?? []), r.tag_id])
  const imageMap = new Map(images.map((i: Row) => [i.id, { id: i.id, publicId: i.public_id, url: i.secure_url, format: i.format, bytes: Number(i.bytes ?? 0), width: i.width ?? undefined, height: i.height ?? undefined, uploadedAt: new Date(i.uploaded_at).getTime(), ownerId: i.owner_id, ownerType: i.owner_type }]))
  versions.clear()
  for (const i of items) versions.set(`item:${i.id}`, i.version)
  for (const c of clients) versions.set(`client:${c.id}`, c.version)
  for (const c of cities) versions.set(`city:${c.id}`, c.version)
  const cityRecords: CityRecord[] = cities.map((c: Row) => ({ id: c.id, name: c.name, weekdays: dayMap.get(c.id) ?? [] }))
  const clientsOut: Client[] = clients.map((c: Row) => ({ id: c.id, name: c.name, cityId: c.city_id }))
  const tagsOut: Tag[] = tags.map((t: Row) => ({ id: t.id, name: t.name, color: t.color }))
  const people: Person[] = items.map((i: Row) => {
    const client = clientsOut.find((c) => c.id === i.client_id)
    const city = cityRecords.find((c) => c.id === client?.cityId)
    const im = i.image_id ? imageMap.get(i.image_id) : undefined
    return { id: i.id, clientId: i.client_id, name: client?.name ?? '', city: city?.name ?? '', notes: i.notes ?? undefined, tagIds: tagMap.get(i.id) ?? [], status: i.status as ProductionStatus, createdAt: new Date(i.created_at).getTime(), finishedAt: i.finished_at ? new Date(i.finished_at).getTime() : undefined, image: im as Person['image'] }
  })
  const positions: Record<string, Point> = {}
  for (const c of cities) if (typeof c.pos_x === 'number' && typeof c.pos_y === 'number') positions[cityIdOf(c.name)] = { x: c.pos_x, y: c.pos_y }
  for (const i of items) if (typeof i.pos_x === 'number' && typeof i.pos_y === 'number') positions[i.id] = { x: i.pos_x, y: i.pos_y }
  return { people, tags: tagsOut, clients: clientsOut, cityRecords, positions }
}

export async function saveWorkflow(before: WorkflowData, after: WorkflowData) {
  const startedAt = performance.now()
  let calls = 0
  let succeeded = false
  const operations: Record<string, number> = {}
  const track = (operation: string) => { calls++; operations[operation] = (operations[operation] ?? 0) + 1 }
  try {
    const db = requireSupabase()
    const bCities = new Map(before.cityRecords.map((x) => [x.id, x])), aCities = new Map(after.cityRecords.map((x) => [x.id, x]))
    const bClients = new Map(before.clients.map((x) => [x.id, x])), aClients = new Map(after.clients.map((x) => [x.id, x]))
    const bTags = new Map(before.tags.map((x) => [x.id, x])), aTags = new Map(after.tags.map((x) => [x.id, x]))
    const bPeople = new Map(before.people.map((x) => [x.id, x])), aPeople = new Map(after.people.map((x) => [x.id, x]))
    const checked = async (q: PromiseLike<{ error: any }>, operation: string) => {
      track(operation)
      const { error } = await q
      if (error) fail(error)
    }
    const saveItem = async (p: Person, old: Person | undefined) => {
      const key = `item:${p.id}`
      const version = old ? versions.get(key) : undefined
      if (old && version === undefined) throw new Error('A versão do pedido não está disponível. Recarregue os dados e tente novamente.')
      track('save_item')
      const { data, error } = await db.rpc('save_item', {
        p_id: p.id, p_client_id: p.clientId, p_notes: p.notes ?? '', p_tag_ids: p.tagIds,
        p_image_id: p.image?.id ?? null, p_expected_version: old ? version : null
      })
      if (error) fail(error)
      versions.set(key, Number(data?.version ?? (version ?? 0) + 1))
    }
    const updateItem = async (id: string, patch: Record<string, unknown>) => {
      const key = `item:${id}`
      const version = versions.get(key)
      if (version === undefined) throw new Error('A versão do pedido não está disponível. Recarregue os dados e tente novamente.')
      track('items_update')
      const { data, error } = await db.from('items').update(patch).eq('id', id).eq('version', version).select('id,version').maybeSingle()
      if (error) fail(error)
      if (!data) throw new Error('O pedido foi alterado por outro usuário. Recarregue os dados e tente novamente.')
      versions.set(key, Number(data.version))
    }

    for (const old of before.people) if (!aPeople.has(old.id)) await checked(db.from('items').delete().eq('id', old.id), 'items_delete')
    for (const old of before.clients) if (!aClients.has(old.id)) await checked(db.from('clients').delete().eq('id', old.id), 'clients_delete')
    for (const old of before.cityRecords) if (!aCities.has(old.id)) await checked(db.from('cities').delete().eq('id', old.id), 'cities_delete')
    for (const old of before.tags) if (!aTags.has(old.id)) await checked(db.from('tags').delete().eq('id', old.id), 'tags_delete')
    for (const c of after.cityRecords) {
      const old = bCities.get(c.id); if (old && JSON.stringify(old) === JSON.stringify(c)) continue
      track('save_city')
      const { data, error } = await db.rpc('save_city', { p_id: c.id, p_name: c.name, p_color: null, p_weekdays: c.weekdays, p_expected_version: old ? versions.get(`city:${c.id}`) ?? null : null })
      if (error) fail(error)
      versions.set(`city:${c.id}`, Number(data?.version ?? (versions.get(`city:${c.id}`) ?? 0) + 1))
    }
    for (const c of after.clients) {
      const old = bClients.get(c.id); if (old && JSON.stringify(old) === JSON.stringify(c)) continue
      track('save_client')
      const { data, error } = await db.rpc('save_client', { p_id: c.id, p_name: c.name, p_city_id: c.cityId, p_expected_version: old ? versions.get(`client:${c.id}`) ?? null : null })
      if (error) fail(error)
      versions.set(`client:${c.id}`, Number(data?.version ?? (versions.get(`client:${c.id}`) ?? 0) + 1))
    }
    for (const t of after.tags) {
      const old = bTags.get(t.id); if (old && JSON.stringify(old) === JSON.stringify(t)) continue
      await checked(old ? db.from('tags').update({ name: t.name, color: t.color }).eq('id', t.id) : db.from('tags').insert({ id: t.id, name: t.name, color: t.color }), old ? 'tags_update' : 'tags_insert')
    }
    for (const p of after.people) {
      const old = bPeople.get(p.id)
      const status = p.status ?? 'pendente'
      const tagsChanged = !old || old.tagIds.length !== p.tagIds.length || old.tagIds.some((tagId, index) => tagId !== p.tagIds[index])
      const imageId = p.image?.id ?? null
      const recordChanged = !old || old.clientId !== p.clientId || (old.notes ?? '').trim() !== (p.notes ?? '').trim() || (old.image?.id ?? null) !== imageId
      const statusChanged = old ? (old.status ?? 'pendente') !== status : status !== 'pendente'
      if (tagsChanged) {
        await saveItem(p, old)
        if (statusChanged) await updateItem(p.id, { status })
      } else if (!old) {
        await saveItem(p, undefined)
        if (statusChanged) await updateItem(p.id, { status })
      } else if (recordChanged || statusChanged) {
        const patch: Record<string, unknown> = {}
        if (old.clientId !== p.clientId) patch.client_id = p.clientId
        if ((old.notes ?? '').trim() !== (p.notes ?? '').trim()) patch.notes = p.notes?.trim() || null
        if ((old.image?.id ?? null) !== imageId) patch.image_id = imageId
        if (statusChanged) patch.status = status
        await updateItem(p.id, patch)
      }
    }
    if (JSON.stringify(before.positions) !== JSON.stringify(after.positions)) {
      const pItems: Record<string, Point> = {}, pCities: Record<string, Point> = {}
      for (const [id, p] of Object.entries(after.positions)) {
        if (id.startsWith('city:')) {
          const city = after.cityRecords.find((c) => cityIdOf(c.name) === id)
          if (city) pCities[city.id] = p
        } else pItems[id] = p
      }
      track('set_positions')
      const { error } = await db.rpc('set_positions', { p_items: pItems, p_cities: pCities })
      if (error) fail(error)
    }
    succeeded = true
  } finally {
    console.info('[perf] workflow.save', { durationMs: Math.round((performance.now() - startedAt) * 100) / 100, calls, operations, succeeded })
  }
}

import type { WorkflowData } from '../types'
import { CorruptDataError, isObject, readJson, safeWrite } from './safeStorage'

/** Dados salvos por versões anteriores podem não ter clientes/cidades cadastradas. */
export type StoredData = Pick<WorkflowData, 'people' | 'tags' | 'positions'> & Partial<WorkflowData>

export interface Viewport { x: number; y: number; zoom: number }

/** Contrato de persistência: trocar localStorage por banco de dados = nova implementação. */
export interface StorageService {
  loadData(): StoredData | null
  saveData(data: WorkflowData): boolean
  loadViewport(): Viewport | null
  saveViewport(v: Viewport): void
}

const DATA_KEY = 'vcm:data:v1'
const VIEW_KEY = 'vcm:viewport:v1'

const hasStrings = (v: unknown, ...keys: string[]) => isObject(v) && keys.every((k) => typeof v[k] === 'string')
const listOf = (v: unknown, ok: (x: unknown) => boolean) => Array.isArray(v) && v.every(ok)

/**
 * Confere só o que o app precisa para funcionar (campos novos e formatos antigos continuam aceitos).
 * Retorna o motivo quando o conteúdo não pode ser usado com segurança.
 */
function problemIn(d: unknown): string | null {
  if (!isObject(d)) return 'formato inesperado'
  if (!listOf(d.people, (p) => hasStrings(p, 'id', 'name', 'city') && listOf((p as Record<string, unknown>).tagIds, (t) => typeof t === 'string'))) return 'lista de itens inválida'
  if (!listOf(d.tags, (t) => hasStrings(t, 'id', 'name'))) return 'lista de tags inválida'
  if (!isObject(d.positions) || !Object.values(d.positions).every(isObject)) return 'posições inválidas'
  if (d.clients !== undefined && !listOf(d.clients, (c) => hasStrings(c, 'id', 'name', 'cityId'))) return 'lista de clientes inválida'
  if (d.cityRecords !== undefined && !listOf(d.cityRecords, (c) => hasStrings(c, 'id', 'name'))) return 'lista de cidades inválida'
  return null
}

export const storageService: StorageService = {
  /** null = primeiro uso. Conteúdo ilegível lança CorruptDataError: nunca é tratado como "sem dados". */
  loadData() {
    const d = readJson(DATA_KEY)
    if (d === undefined) return null
    const problem = problemIn(d)
    if (problem) throw new CorruptDataError(DATA_KEY, problem)
    return d as StoredData
  },
  saveData: (data) => safeWrite(DATA_KEY, JSON.stringify(data)),
  // O enquadramento do canvas é só preferência de tela: se estiver ilegível, usa o padrão.
  loadViewport() {
    try { return (readJson(VIEW_KEY) as Viewport | undefined) ?? null } catch { return null }
  },
  saveViewport: (v) => { try { localStorage.setItem(VIEW_KEY, JSON.stringify(v)) } catch (e) { console.error(e) } }
}

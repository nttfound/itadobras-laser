import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowData } from '../types'

const mock = vi.hoisted(() => {
  const calls: Array<{ table: string; method: string; values?: any; filters?: Record<string, unknown>; rpc?: string; args?: any }> = []
  const rows: Record<string, any[]> = {}
  let failNextItemUpdate = false
  const db: any = {
    from: (table: string) => {
      let method = 'select'
      let values: any
      const filters: Record<string, unknown> = {}
      const query: any = {
        select: () => query,
        update: (v: any) => { method = 'update'; values = v; calls.push({ table, method, values, filters }); return query },
        insert: (v: any) => { method = 'insert'; values = v; calls.push({ table, method, values, filters }); return query },
        delete: () => { method = 'delete'; calls.push({ table, method, filters }); return query },
        eq: (column: string, value: unknown) => { filters[column] = value; return query },
        maybeSingle: async () => {
          if (failNextItemUpdate && table === 'items' && method === 'update') {
            failNextItemUpdate = false
            return { data: null, error: new Error('temporary write failure') }
          }
          return { data: method === 'update' ? { id: filters.id, version: Number(filters.version ?? 0) + 1 } : null, error: null }
        },
        then: (resolve: any, reject: any) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve, reject)
      }
      return query
    },
    rpc: async (name: string, args: any) => {
      calls.push({ table: '', method: 'rpc', rpc: name, args })
      return { data: { version: Number(args.p_expected_version ?? 0) + 1 }, error: null }
    }
  }
  return { calls, rows, db, setFailNextItemUpdate: (value: boolean) => { failNextItemUpdate = value }, reset: () => { calls.length = 0; failNextItemUpdate = false } }
})

vi.mock('./supabase', () => ({ requireSupabase: () => mock.db }))
import { loadWorkflow, saveWorkflow } from './workflowRepository'

const initialRows = () => ({
  cities: [{ id: 'city-1', name: 'Cidade', color: '#123456', pos_x: null, pos_y: null, version: 1 }],
  city_weekdays: [{ city_id: 'city-1', weekday: 1 }],
  clients: [{ id: 'client-1', name: 'Cliente', city_id: 'city-1', version: 2 }],
  tags: [{ id: 'tag-1', name: 'Tag existente', color: '#654321' }],
  items: [{ id: 'item-1', client_id: 'client-1', notes: 'nota inicial', status: 'pendente', pos_x: null, pos_y: null, created_at: '2026-12-01T00:00:00Z', finished_at: null, image_id: null, version: 3 }],
  item_tags: [{ item_id: 'item-1', tag_id: 'tag-1', position: 1 }],
  item_images: []
})

const writes = () => mock.calls.filter((call) => call.method !== 'select')
const rpcCalls = (name: string) => writes().filter((call) => call.method === 'rpc' && call.rpc === name)
const updates = (table: string) => writes().filter((call) => call.method === 'update' && call.table === table)

async function snapshot(): Promise<WorkflowData> { return loadWorkflow() }

beforeEach(() => {
  mock.reset()
  Object.assign(mock.rows, initialRows())
})

describe('workflowRepository write minimization', () => {
  it('creates a pending order with one save_item RPC and no redundant status update', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people.push({ id: 'item-2', clientId: 'client-1', name: 'Cliente', city: 'Cidade', tagIds: [], status: 'pendente', createdAt: 2 })
    mock.reset()
    await saveWorkflow(before, after)
    expect(rpcCalls('save_item')).toHaveLength(1)
    expect(updates('items')).toHaveLength(0)
    expect(writes()).toHaveLength(1)
  })

  it('edits a person with unchanged tags without calling save_item or touching item_tags', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].notes = 'observação alterada'
    mock.reset()
    await saveWorkflow(before, after)
    expect(rpcCalls('save_item')).toHaveLength(0)
    expect(updates('items')).toHaveLength(1)
    expect(updates('items')[0].values).toEqual({ notes: 'observação alterada' })
    expect(mock.calls.some((call) => call.table === 'item_tags' && call.method !== 'select')).toBe(false)
  })

  it('uses save_item atomically when tags change', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].tagIds = []
    mock.reset()
    await saveWorkflow(before, after)
    expect(rpcCalls('save_item')).toHaveLength(1)
    expect(updates('items')).toHaveLength(0)
    expect(writes()).toHaveLength(1)
  })

  it('changes status in one version-checked items update', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].status = 'produzindo'
    mock.reset()
    await saveWorkflow(before, after)
    expect(rpcCalls('save_item')).toHaveLength(0)
    expect(updates('items')).toHaveLength(1)
    expect(updates('items')[0].values).toEqual({ status: 'produzindo' })
    expect(updates('items')[0].filters).toEqual({ id: 'item-1', version: 3 })
  })

  it('does no write when the requested status and all persisted fields are unchanged', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].status = 'pendente'
    mock.reset()
    await saveWorkflow(before, after)
    expect(writes()).toHaveLength(0)
  })

  it('saves an observation without rewriting tags or unrelated fields', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].notes = 'somente observação'
    mock.reset()
    await saveWorkflow(before, after)
    expect(writes()).toHaveLength(1)
    expect(updates('items')[0].values).toEqual({ notes: 'somente observação' })
  })

  it('associates an image with one guarded items update', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].image = { id: 'image-1', publicId: 'visual-connection-manager/pessoas/c_0123456789abcdef', url: 'https://res.cloudinary.com/x/image/upload/v1/a.webp', format: 'webp', bytes: 1, uploadedAt: 1, ownerId: 'client-1', ownerType: 'pessoa' }
    mock.reset()
    await saveWorkflow(before, after)
    expect(writes()).toHaveLength(1)
    expect(updates('items')[0].values).toEqual({ image_id: 'image-1' })
  })

  it('surfaces a failed write and can retry with the same version', async () => {
    const before = await snapshot()
    const after = structuredClone(before)
    after.people[0].notes = 'tentativa novamente'
    mock.reset()
    mock.setFailNextItemUpdate(true)
    await expect(saveWorkflow(before, after)).rejects.toThrow('temporary write failure')
    await expect(saveWorkflow(before, after)).resolves.toBeUndefined()
    expect(updates('items')).toHaveLength(2)
    expect(updates('items').map((call) => call.filters?.version)).toEqual([3, 3])
  })
})

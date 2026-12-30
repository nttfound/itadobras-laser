// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowData } from '../types'

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (payload: unknown) => void>()
  const channel: any = {
    on: vi.fn((_kind: string, filter: { table?: string }, callback: (payload: unknown) => void) => {
      if (filter.table) handlers.set(filter.table, callback)
      return channel
    }),
    subscribe: vi.fn(() => channel)
  }
  const repository = { loadWorkflow: vi.fn(), saveWorkflow: vi.fn() }
  const db = { channel: vi.fn(() => channel), removeChannel: vi.fn() }
  return { handlers, channel, repository, db }
})

vi.mock('../services/workflowRepository', () => mocks.repository)
vi.mock('../services/supabase', () => ({ supabase: mocks.db }))
import { useWorkflow } from './useWorkflow'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const baseData = (): WorkflowData => ({
  people: [{ id: 'item-1', clientId: 'client-1', name: 'Cliente', city: 'Cidade', tagIds: [], status: 'pendente', createdAt: 1 }],
  tags: [], clients: [{ id: 'client-1', name: 'Cliente', cityId: 'city-1' }],
  cityRecords: [{ id: 'city-1', name: 'Cidade', weekdays: [1] }], positions: {}
})

async function renderWorkflow() {
  const result = { current: null as unknown as ReturnType<typeof useWorkflow> }
  const root = createRoot(document.createElement('div'))
  function Probe() { result.current = useWorkflow(() => true, 'user-1'); return null }
  act(() => root.render(createElement(Probe)))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  return { result, unmount: () => act(() => root.unmount()) }
}

async function waitForDebounce() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
}

function emit(table: string, event = 'UPDATE') {
  mocks.handlers.get(table)?.({ event, table, new: {}, old: {} })
}

let serverData: WorkflowData
beforeEach(() => {
  mocks.handlers.clear()
  mocks.channel.on.mockClear()
  mocks.channel.subscribe.mockClear()
  mocks.db.channel.mockClear()
  serverData = baseData()
  mocks.repository.loadWorkflow.mockReset().mockImplementation(async () => structuredClone(serverData))
  mocks.repository.saveWorkflow.mockReset().mockResolvedValue(undefined)
})
afterEach(() => vi.restoreAllMocks())

describe('workflow Realtime synchronization', () => {
  it('reloads after another user edits a person', async () => {
    const { result, unmount } = await renderWorkflow()
    serverData.people[0].notes = 'Alterado em outro computador'
    emit('items')
    await waitForDebounce()
    expect(result.current.data.people[0].notes).toBe('Alterado em outro computador')
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('reloads after another user creates a person', async () => {
    const { result, unmount } = await renderWorkflow()
    serverData.people.push({ id: 'item-2', clientId: 'client-1', name: 'Cliente', city: 'Cidade', tagIds: [], status: 'pendente', createdAt: 2 })
    emit('items', 'INSERT')
    await waitForDebounce()
    expect(result.current.data.people.map((person) => person.id)).toContain('item-2')
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('groups tag and item_tags events into one consistent reload', async () => {
    const { result, unmount } = await renderWorkflow()
    serverData.tags.push({ id: 'tag-1', name: 'Nova', color: '#123456' })
    serverData.people[0].tagIds = ['tag-1']
    emit('tags')
    emit('item_tags', 'INSERT')
    await waitForDebounce()
    expect(result.current.data.tags.map((tag) => tag.name)).toEqual(['Nova'])
    expect(result.current.data.people[0].tagIds).toEqual(['tag-1'])
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('reloads city and cargo weekdays changes together', async () => {
    const { result, unmount } = await renderWorkflow()
    serverData.cityRecords[0].name = 'Cidade Atualizada'
    serverData.cityRecords[0].weekdays = [2, 4]
    emit('cities')
    emit('city_weekdays', 'DELETE')
    await waitForDebounce()
    expect(result.current.data.cityRecords[0]).toMatchObject({ name: 'Cidade Atualizada', weekdays: [2, 4] })
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('subscribes only to workflow tables, not chat, attachments or auth tables', async () => {
    const { unmount } = await renderWorkflow()
    const tables = mocks.channel.on.mock.calls.map((call: unknown[]) => (call[1] as { table: string }).table)
    expect(tables).toEqual(['items', 'item_tags', 'item_images', 'clients', 'cities', 'city_weekdays', 'tags'])
    expect(mocks.handlers.has('messages')).toBe(false)
    expect(mocks.handlers.has('attachments')).toBe(false)
    expect(mocks.handlers.has('profiles')).toBe(false)
    expect(mocks.handlers.has('user_permissions')).toBe(false)
    unmount()
  })

  it('coalesces simultaneous table events into one reload and reports counts', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const { unmount } = await renderWorkflow()
    for (let i = 0; i < 5; i++) emit('items')
    for (let i = 0; i < 3; i++) emit('item_tags')
    emit('tags')
    await waitForDebounce()
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    const report = info.mock.calls.find((call) => call[0] === '[perf] workflow.realtime_update')?.[1]
    expect(report).toMatchObject({ eventsReceived: 9, eventsGroupedByDebounce: 8, queries: 7, eventsByTable: { items: 5, item_tags: 3, tags: 1 } })
    unmount()
  })

  it('keeps one follow-up refresh when events arrive during an active reload', async () => {
    let finishReload: (() => void) | undefined
    mocks.repository.loadWorkflow.mockImplementationOnce(async () => structuredClone(serverData))
    mocks.repository.loadWorkflow.mockImplementationOnce(() => new Promise((resolve) => {
      finishReload = () => resolve(structuredClone(serverData))
    }))
    const { unmount } = await renderWorkflow()
    emit('items')
    await waitForDebounce()
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    for (let i = 0; i < 6; i++) emit('item_tags')
    await waitForDebounce()
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    await act(async () => { finishReload?.(); await Promise.resolve() })
    await waitForDebounce()
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(3)
    unmount()
  })

  it('does not block the loaded workflow after a sync error and retry succeeds', async () => {
    const { result, unmount } = await renderWorkflow()
    mocks.repository.loadWorkflow.mockRejectedValueOnce(new Error('falha transitória'))
    emit('items')
    await waitForDebounce()
    expect(result.current.ready).toBe(true)
    expect(result.current.loadError).toBe('falha transitória')
    act(() => result.current.retryLoad())
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(result.current.ready).toBe(true)
    expect(result.current.loadError).toBeNull()
    unmount()
  })

  it('keeps local changes working and groups their Realtime echoes', async () => {
    const { result, unmount } = await renderWorkflow()
    act(() => { result.current.addTag('Local') })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(mocks.repository.saveWorkflow).toHaveBeenCalledTimes(1)
    expect(result.current.data.tags.map((tag) => tag.name)).toContain('Local')
    serverData.tags.push({ id: result.current.data.tags[0].id, name: 'Local', color: result.current.data.tags[0].color })
    emit('tags')
    emit('item_tags')
    await waitForDebounce()
    expect(mocks.repository.loadWorkflow).toHaveBeenCalledTimes(2)
    unmount()
  })
})

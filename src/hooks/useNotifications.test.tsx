// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  let value: { messages: number; attachments: number } = { messages: 0, attachments: 0 }
  const handlers = new Map<string, (payload: unknown) => void>()
  const channel: any = {
    on: vi.fn((_event: string, filter: { table?: string; filter?: string }, callback: (payload: unknown) => void) => {
      if (filter.table) handlers.set(filter.table, callback)
      return channel
    }),
    subscribe: vi.fn(() => channel)
  }
  const db = {
    rpc: vi.fn(async () => ({ data: value, error: null })),
    channel: vi.fn(() => channel),
    removeChannel: vi.fn()
  }
  return {
    db, channel, handlers,
    setCounts: (next: { messages: number; attachments: number }) => { value = next },
    emit: (table: string) => handlers.get(table)?.({})
  }
})

vi.mock('../services/supabase', () => ({ supabase: mocks.db }))
import { useNotifications } from './useNotifications'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function renderHook(userId: string) {
  const result = { current: null as unknown as ReturnType<typeof useNotifications> }
  const root = createRoot(document.createElement('div'))
  function Probe() { result.current = useNotifications(userId); return null }
  act(() => root.render(createElement(Probe)))
  return { result, unmount: () => act(() => root.unmount()) }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 110))

beforeEach(() => {
  mocks.setCounts({ messages: 2, attachments: 1 })
  mocks.handlers.clear()
  mocks.db.rpc.mockClear()
  mocks.db.channel.mockClear()
})

describe('Supabase notification counts', () => {
  it('loads the server snapshot and refreshes after the current user read event', async () => {
    const { result, unmount } = await renderHook('user-a')
    await act(async () => { await settle() })
    expect(result.current).toMatchObject({ messages: 2, attachments: 1, total: 3 })
    expect(mocks.channel.on.mock.calls.map((call: any[]) => (call[1] as { table: string }).table)).toEqual([
      'messages', 'attachments', 'message_reads', 'attachment_reads'
    ])
    expect(mocks.channel.on.mock.calls[2][1]).toMatchObject({ filter: 'user_id=eq.user-a' })

    mocks.setCounts({ messages: 0, attachments: 1 })
    await act(async () => { mocks.emit('message_reads'); await settle() })
    expect(result.current).toMatchObject({ messages: 0, attachments: 1, total: 1 })

    mocks.setCounts({ messages: 0, attachments: 0 })
    await act(async () => { mocks.emit('attachment_reads'); await settle() })
    expect(result.current).toMatchObject({ messages: 0, attachments: 0, total: 0 })
    unmount()
  })
})

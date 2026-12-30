// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  let rows: any[] = []
  let statusHandler: ((status: string) => void) | undefined
  const load = vi.fn(async () => ({ data: rows, error: null }))
  const query: any = { select: vi.fn(() => query), order: vi.fn(() => load()) }
  const channel: any = {
    on: vi.fn(() => channel),
    subscribe: vi.fn((handler: (status: string) => void) => { statusHandler = handler; return channel })
  }
  const db = { from: vi.fn(() => query), channel: vi.fn(() => channel), removeChannel: vi.fn() }
  return {
    db, channel, load,
    setRows: (value: any[]) => { rows = value },
    reconnect: () => statusHandler?.('SUBSCRIBED')
  }
})

vi.mock('../services/supabase', () => ({ supabase: mocks.db }))
import { useChat } from './useChat'
import type { AppUser } from '../types'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const user = { id: 'u1', name: 'Ana' } as AppUser

async function renderHook() {
  const result = { current: null as unknown as ReturnType<typeof useChat> }
  const root = createRoot(document.createElement('div'))
  function Probe() { result.current = useChat(user); return null }
  act(() => root.render(createElement(Probe)))
  await act(async () => { await Promise.resolve() })
  return { result, unmount: () => act(() => root.unmount()) }
}

beforeEach(() => {
  mocks.setRows([])
  mocks.load.mockClear()
  mocks.db.from.mockClear()
  mocks.channel.subscribe.mockClear()
})

describe('useChat Realtime reconnect', () => {
  it('reloads a fresh snapshot after a reconnect so messages are not missed', async () => {
    const { result, unmount } = await renderHook()
    expect(mocks.load).toHaveBeenCalledTimes(1)
    mocks.setRows([{ id: 'm1', user_id: 'u2', user_name: 'Bia', content: 'Nova mensagem', created_at: '2026-12-29T12:00:00Z' }])
    await act(async () => { mocks.reconnect(); await Promise.resolve() })
    expect(mocks.load).toHaveBeenCalledTimes(2)
    expect(result.current.state.messages.map((message) => message.id)).toEqual(['m1'])
    unmount()
  })
})

// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  let rows: any[] = []
  let statusHandler: ((status: string) => void) | undefined
  const query: any = { select: vi.fn(() => query), order: vi.fn(async () => ({ data: rows, error: null })) }
  const channel: any = {
    on: vi.fn(() => channel),
    subscribe: vi.fn((handler: (status: string) => void) => { statusHandler = handler; return channel })
  }
  const db = { from: vi.fn(() => query), channel: vi.fn(() => channel), removeChannel: vi.fn() }
  Object.assign(db, {
    rpc: vi.fn(async () => ({ data: true, error: null })),
    storage: { from: vi.fn(() => ({ createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://files.invalid/file.pdf' }, error: null })) })) }
  })
  return {
    db, channel, query,
    setRows: (value: any[]) => { rows = value },
    reconnect: () => statusHandler?.('SUBSCRIBED')
  }
})

vi.mock('../services/supabase', () => ({ supabase: mocks.db }))
import { useAttachments } from './useAttachments'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const row = (id: string, uploadedBy: string) => {
  const uploadedAt = new Date()
  const expiresAt = new Date(uploadedAt.getTime() + 60 * 60 * 1000)
  return {
    id, name: `${id}.pdf`, ext: '.pdf', size: 10, storage_path: `${uploadedBy}/${id}.pdf`,
    uploaded_at: uploadedAt.toISOString(), expires_at: expiresAt.toISOString(), uploaded_by: uploadedBy
  }
}

async function renderHook() {
  const result = { current: null as unknown as ReturnType<typeof useAttachments> }
  const root = createRoot(document.createElement('div'))
  function Probe() { result.current = useAttachments('u1', () => undefined); return null }
  act(() => root.render(createElement(Probe)))
  await act(async () => { await Promise.resolve() })
  return { result, unmount: () => act(() => root.unmount()) }
}

beforeEach(() => {
  mocks.setRows([row('own', 'u1'), row('first', 'u2')])
  mocks.db.from.mockClear()
  mocks.channel.subscribe.mockClear()
  ;(mocks.db as any).rpc.mockClear()
})

describe('useAttachments Realtime reconnect', () => {
  it('reconciles the attachment snapshot after reconnect without duplicates', async () => {
    const { result, unmount } = await renderHook()
    expect(result.current.items.map((item) => item.id)).toEqual(['own', 'first'])
    mocks.setRows([row('own', 'u1'), row('first', 'u2'), row('second', 'u3')])
    await act(async () => { mocks.reconnect(); await Promise.resolve() })
    expect(result.current.items.map((item) => item.id)).toEqual(['own', 'first', 'second'])
    unmount()
  })

  it('does not mark an incoming attachment on receipt, and marks only after download starts', async () => {
    const { result, unmount } = await renderHook()
    expect((mocks.db as any).rpc).not.toHaveBeenCalled()
    await act(async () => { await result.current.download('first') })
    expect((mocks.db as any).rpc).toHaveBeenCalledWith('mark_attachment_viewed', { p_attachment_id: 'first' })
    unmount()
  })

  it('does not mark the current user’s own attachment as viewed', async () => {
    const { result, unmount } = await renderHook()
    await act(async () => { await result.current.download('own') })
    expect((mocks.db as any).rpc).not.toHaveBeenCalled()
    unmount()
  })
})

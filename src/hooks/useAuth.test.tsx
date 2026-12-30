// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => {
  const stateListeners: Array<(event: string, session: any) => void> = []
  const counts: Record<string, number> = { profiles: 0, user_permissions: 0 }
  let session: any = null
  let getSessionError: Error | null = null
  const profile = { id: 'user-1', username: 'ana', name: 'Ana', role: 'user', status: 'active', is_primary: false }
  const query = (table: string) => {
    const builder: any = {
      select: () => { counts[table]++; return builder },
      eq: () => builder,
      then: (resolve: any, reject: any) => Promise.resolve({ data: table === 'profiles' ? [profile] : [], error: null }).then(resolve, reject)
    }
    return builder
  }
  const auth: any = {
    getSession: vi.fn(async () => ({ data: { session }, error: getSessionError })),
    onAuthStateChange: vi.fn((callback: any) => {
      stateListeners.push(callback)
      queueMicrotask(() => callback('INITIAL_SESSION', session))
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    }),
    signInWithPassword: vi.fn(async () => {
      session = { user: { id: 'user-1' } }
      for (const callback of stateListeners) callback('SIGNED_IN', session)
      return { error: null }
    }),
    signOut: vi.fn(async () => {
      session = null
      for (const callback of stateListeners) callback('SIGNED_OUT', null)
      return { error: null }
    })
  }
  const db: any = {
    auth,
    functions: { invoke: vi.fn(async () => ({ data: null, error: new Error('Somente administradores ativos podem executar esta operação.') })) },
    from: (table: string) => query(table),
    channel: () => ({ on() { return this }, subscribe() { return this } }),
    removeChannel: vi.fn()
  }
  return {
    db, auth, counts, stateListeners, profile,
    reset: () => {
      counts.profiles = 0; counts.user_permissions = 0; session = null; getSessionError = null
      stateListeners.length = 0; auth.getSession.mockClear(); auth.onAuthStateChange.mockClear()
      auth.signInWithPassword.mockClear(); auth.signOut.mockClear()
      db.functions.invoke.mockClear()
    },
    setSession: (value: any) => { session = value },
    setGetSessionError: (value: Error | null) => { getSessionError = value }
  }
})

vi.mock('../services/supabase', () => ({ supabase: mock.db, requireSupabase: () => mock.db }))
import { useAuth } from './useAuth'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function renderAuth() {
  const result = { current: null as unknown as ReturnType<typeof useAuth> }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(() => { result.current = useAuth(); return null })))
  return { result, unmount: () => act(() => root.unmount()) }
}

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

describe('useAuth startup and session flow', () => {
  beforeEach(() => mock.reset())

  it('restores an existing session and coalesces the initial auth event', async () => {
    mock.setSession({ user: { id: 'user-1' } })
    const { result, unmount } = renderAuth()
    await settle()
    expect(result.current.ready).toBe(true)
    expect(result.current.currentUser?.id).toBe('user-1')
    expect(mock.counts).toEqual({ profiles: 1, user_permissions: 1 })
    unmount()
  })

  it('finishes initialization without a session and makes no profile queries', async () => {
    const { result, unmount } = renderAuth()
    await settle()
    expect(result.current.ready).toBe(true)
    expect(result.current.currentUser).toBeNull()
    expect(mock.counts).toEqual({ profiles: 0, user_permissions: 0 })
    unmount()
  })

  it('logs in and loads profiles once from the auth event', async () => {
    const { result, unmount } = renderAuth()
    await settle()
    let ok = false
    await act(async () => { ok = await result.current.login('ana', 'secret') })
    await settle()
    expect(ok).toBe(true)
    expect(result.current.currentUser?.id).toBe('user-1')
    expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1)
    expect(mock.counts).toEqual({ profiles: 1, user_permissions: 1 })
    unmount()
  })

  it('reports the server denial for administrative user changes', async () => {
    const { result, unmount } = renderAuth()
    await settle()
    let error: string | null = null
    await act(async () => { error = await result.current.addUser({ name: 'Nova pessoa', username: 'nova', password: 'secret' }) })
    expect(error).toContain('Somente administradores ativos')
    expect(mock.db.functions.invoke).toHaveBeenCalledTimes(1)
    expect(result.current.users).toEqual([])
    unmount()
  })

  it('clears the active user on logout and ignores stale session data', async () => {
    mock.setSession({ user: { id: 'user-1' } })
    const { result, unmount } = renderAuth()
    await settle()
    await act(async () => { result.current.logout(); await Promise.resolve() })
    expect(result.current.currentUser).toBeNull()
    expect(result.current.users).toEqual([])
    unmount()
  })

  it('keeps automatic token refresh from reloading unchanged profiles', async () => {
    mock.setSession({ user: { id: 'user-1' } })
    const { result, unmount } = renderAuth()
    await settle()
    act(() => mock.stateListeners[0]('TOKEN_REFRESHED', { user: { id: 'user-1' } }))
    await settle()
    expect(result.current.currentUser?.id).toBe('user-1')
    expect(mock.counts).toEqual({ profiles: 1, user_permissions: 1 })
    unmount()
  })

  it('reports session recovery errors and still completes initialization', async () => {
    mock.setGetSessionError(new Error('session unavailable'))
    const { result, unmount } = renderAuth()
    await settle()
    expect(result.current.ready).toBe(true)
    expect(result.current.error).toBe('session unavailable')
    expect(result.current.currentUser).toBeNull()
    unmount()
  })
})

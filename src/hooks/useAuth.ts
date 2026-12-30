import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppUser, Permission } from '../types'
import { noPermissions, allPermissions } from '../utils/permissions'
import { requireSupabase, supabase } from '../services/supabase'

export type UserInput = Pick<AppUser, 'name' | 'username'> & { password?: string }
const internalEmail = (username: string) => `${username.trim().toLowerCase()}@vcm.internal`

type UserSnapshot = { users: AppUser[]; currentUser: AppUser | null }
const logPerformance = (stage: string, startedAt: number, calls: number) => {
  console.info(`[perf] ${stage}`, { durationMs: Math.round((performance.now() - startedAt) * 100) / 100, calls })
}

export function useAuth() {
  const [users, setUsers] = useState<AppUser[]>([])
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aliveRef = useRef(false)
  const revisionRef = useRef(0)
  const activeUidRef = useRef<string | null>(null)
  const loadedUidRef = useRef<string | null>(null)
  const signedOutRef = useRef(false)
  const loadsRef = useRef(new Map<string, Promise<UserSnapshot>>())

  const loadUsers = useCallback((uid: string): Promise<UserSnapshot> => {
    const existing = loadsRef.current.get(uid)
    if (existing) return existing

    const db = requireSupabase()
    const profilesStartedAt = performance.now()
    const permissionsStartedAt = performance.now()
    const pending = Promise.all([
      db.from('profiles').select('id,username,name,role,status,is_primary').eq('status', 'active').then((result) => {
        logPerformance('auth.profiles', profilesStartedAt, 1)
        return result
      }),
      db.from('user_permissions').select('user_id,permission_id').then((result) => {
        logPerformance('auth.permissions', permissionsStartedAt, 1)
        return result
      })
    ]).then(([{ data: profiles, error: pe }, { data: grants, error: ge }]) => {
      if (pe) throw pe
      if (ge) throw ge
      const mapped = (profiles ?? []).map((p) => {
        const role = p.role === 'admin' ? 'admin' as const : 'user' as const
        const permissions = role === 'admin' ? allPermissions() : noPermissions()
        if (role === 'user') for (const grant of grants ?? []) if (grant.user_id === p.id && grant.permission_id in permissions) permissions[grant.permission_id as Permission] = true
        return { id: p.id, username: p.username, name: p.name, password: '', role, permissions }
      })
      return { users: mapped, currentUser: mapped.find((u) => u.id === uid) ?? null }
    }).finally(() => {
      if (loadsRef.current.get(uid) === pending) loadsRef.current.delete(uid)
    })
    loadsRef.current.set(uid, pending)
    return pending
  }, [])

  const refreshSessionUser = useCallback(async (uid: string, revision: number, force = false) => {
    if (!force && activeUidRef.current === uid && loadedUidRef.current === uid) return
    activeUidRef.current = uid
    try {
      const snapshot = await loadUsers(uid)
      if (!aliveRef.current || revisionRef.current !== revision || activeUidRef.current !== uid) return
      loadedUidRef.current = uid
      setUsers(snapshot.users)
      setCurrentUser(snapshot.currentUser)
      setError(snapshot.currentUser ? null : 'O perfil deste usuário não está ativo.')
    } catch (e) {
      if (!aliveRef.current || revisionRef.current !== revision || activeUidRef.current !== uid) return
      setError(e instanceof Error ? e.message : 'Falha ao carregar usuários.')
    }
  }, [loadUsers])

  useEffect(() => {
    aliveRef.current = true
    if (!supabase) {
      setError('Esta versão não tem a configuração do Supabase.')
      setReady(true)
      return () => { aliveRef.current = false }
    }

    const db = supabase
    const initRevision = revisionRef.current
    const { data: { subscription } } = db.auth.onAuthStateChange((event, session) => {
      if (!aliveRef.current) return
      const revision = ++revisionRef.current
      const uid = session?.user.id ?? null
      if (!uid) {
        if (event === 'SIGNED_OUT') signedOutRef.current = true
        activeUidRef.current = null
        loadedUidRef.current = null
        setCurrentUser(null)
        setUsers([])
        setError(null)
        setReady(true)
        return
      }
      signedOutRef.current = false
      if (activeUidRef.current === uid && loadedUidRef.current === uid) return
      void refreshSessionUser(uid, revision)
    })

    const init = async () => {
      const startedAt = performance.now()
      try {
        const { data: { session }, error: sessionError } = await db.auth.getSession()
        if (sessionError) throw sessionError
        logPerformance('auth.session_recovery', startedAt, 1)
        // If an auth event (login/logout/refresh) arrived while getSession was pending,
        // that event is the source of truth and has already handled the newer state.
        if (revisionRef.current === initRevision) {
          const revision = ++revisionRef.current
          const uid = session?.user.id ?? null
          if (!uid) {
            activeUidRef.current = null
            loadedUidRef.current = null
            setCurrentUser(null)
            setUsers([])
          } else {
            await refreshSessionUser(uid, revision)
          }
        }
      } catch (e) {
        logPerformance('auth.session_recovery', startedAt, 1)
        if (aliveRef.current && (revisionRef.current === initRevision || (activeUidRef.current === null && !signedOutRef.current))) {
          setError(e instanceof Error ? e.message : 'Falha ao iniciar a sessão.')
        }
      } finally {
        if (aliveRef.current) setReady(true)
      }
    }
    void init()

    const refreshCurrentUser = () => {
      const uid = activeUidRef.current
      if (!uid) return
      void refreshSessionUser(uid, revisionRef.current, true)
    }
    const channel = db.channel(`auth-profiles:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, refreshCurrentUser)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_permissions' }, refreshCurrentUser)
      .subscribe()

    return () => {
      aliveRef.current = false
      revisionRef.current++
      activeUidRef.current = null
      subscription.unsubscribe()
      void db.removeChannel(channel)
    }
  }, [refreshSessionUser])

  const login = useCallback(async (username: string, password: string) => {
    setError(null)
    const startedAt = performance.now()
    try {
      const { error: e } = await requireSupabase().auth.signInWithPassword({ email: internalEmail(username), password })
      logPerformance('auth.login', startedAt, 1)
      if (e) throw e
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível entrar.')
      return false
    }
  }, [])
  const logout = useCallback(() => { void requireSupabase().auth.signOut() }, [])

  const adminAction = useCallback(async (body: Record<string, unknown>) => {
    const { data, error: e } = await requireSupabase().functions.invoke('admin-users', { body })
    if (e) throw e
    if (data?.error) throw new Error(data.error)
    return data
  }, [])
  const addUser = useCallback(async (i: UserInput) => {
    try { await adminAction({ action: 'create', ...i }); return null } catch (e) { return e instanceof Error ? e.message : 'Falha ao criar usuário.' }
  }, [adminAction])
  const updateUser = useCallback(async (id: string, i: UserInput) => {
    try {
      const old = users.find((u) => u.id === id)
      if (!old) throw new Error('Usuário não encontrado.')
      if (i.username.trim().toLowerCase() !== old.username) throw new Error('A alteração de nome de usuário exige recriar a conta; mantenha o nome atual.')
      if (i.name !== old.name) await adminAction({ action: 'update', id, name: i.name })
      if (i.password) await adminAction({ action: 'set_password', id, password: i.password })
      return null
    } catch (e) { return e instanceof Error ? e.message : 'Falha ao atualizar usuário.' }
  }, [adminAction, users])
  const deleteUser = useCallback(async (id: string) => {
    try { await adminAction({ action: 'delete', id }); return null } catch (e) { return e instanceof Error ? e.message : 'Falha ao excluir usuário.' }
  }, [adminAction])
  const setPermission = useCallback(async (id: string, permission: Permission, value: boolean) => {
    try {
      const db = requireSupabase()
      const { data, error: readError } = await db.from('user_permissions').select('user_id').eq('user_id', id).eq('permission_id', permission).maybeSingle()
      if (readError) throw readError
      if (value && !data) { const { error: e } = await db.from('user_permissions').insert({ user_id: id, permission_id: permission }); if (e) throw e }
      if (!value && data) { const { error: e } = await db.from('user_permissions').delete().eq('user_id', id).eq('permission_id', permission); if (e) throw e }
      const uid = activeUidRef.current
      if (uid) await refreshSessionUser(uid, revisionRef.current, true)
      return null
    } catch (e) { return e instanceof Error ? e.message : 'Falha ao salvar permissão.' }
  }, [refreshSessionUser])

  return { users, currentUser, ready, error, setPermission, login, logout, addUser, updateUser, deleteUser }
}

// POST /functions/v1/admin-users   { action: 'create' | 'update' | 'set_password' | 'delete', ... }   (somente administradores)
import { authenticate, serviceClient } from '../_shared/context.ts'
import { CORS, reply, toResponse } from '../_shared/http.ts'
import { handleAdminUsers, type Profile, type UsersRepo } from '../_shared/adminUsers.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return toResponse(reply(405, { error: 'Método não permitido.' }))
  const a = await authenticate(req)
  if (a instanceof Response) return a
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return toResponse(reply(400, { error: 'JSON inválido.' })) }
  const s = serviceClient()
  // Falha de consulta nunca é tratada como "não encontrado" ou "zero".
  const must = <T extends { error: { message: string } | null }>(r: T): T => { if (r.error) throw new Error(r.error.message); return r }
  const repo: UsersRepo = {
    getProfile: async (id) => must(await s.from('profiles').select('id,username,name,role,status,is_primary').eq('id', id).maybeSingle()).data as Profile | null,
    usernameTaken: async (u) => (must(await s.from('profiles').select('id', { count: 'exact', head: true }).eq('username', u)).count ?? 0) > 0,
    activeAdminsExcept: async (id) => must(await s.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin').eq('status', 'active').neq('id', id)).count ?? 0,
    createAuthUser: async (email, password, meta) => {
      const { data, error } = await s.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })
      return error || !data.user ? { error: error?.message ?? 'erro' } : { id: data.user.id }
    },
    deleteAuthUser: async (id) => ({ error: (await s.auth.admin.deleteUser(id)).error?.message }),
    hasStoredFiles: async (id) => (must(await s.storage.from('attachments').list(id, { limit: 1 })).data ?? []).length > 0,
    setPassword: async (id, password) => ({ error: (await s.auth.admin.updateUserById(id, { password })).error?.message }),
    setBanned: async (id, banned) => ({ error: (await s.auth.admin.updateUserById(id, { ban_duration: banned ? '876000h' : 'none' })).error?.message }),
    insertProfile: async (p) => { must(await s.from('profiles').insert(p)) },
    updateProfile: async (id, patch) => { must(await s.from('profiles').update(patch).eq('id', id)) },
    audit: async (e) => ({ error: (await s.from('audit_log').insert({ ...e, table_name: 'profiles' })).error?.message })
  }
  try {
    return toResponse(await handleAdminUsers(repo, { id: a.userId, name: a.name, role: a.role, status: a.status }, body))
  } catch (e) {
    console.error(e)
    return toResponse(reply(500, { error: 'Falha no servidor. Tente novamente.' }))
  }
})

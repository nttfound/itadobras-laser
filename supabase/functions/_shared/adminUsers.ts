import { type Reply, reply } from './http.ts'

export interface Actor { id: string; name: string; role: 'admin' | 'user'; status: 'active' | 'blocked' }
export interface Profile { id: string; username: string; name: string; role: 'admin' | 'user'; status: 'active' | 'blocked'; is_primary: boolean }
export interface UsersRepo {
  getProfile(id: string): Promise<Profile | null>
  usernameTaken(username: string): Promise<boolean>
  activeAdminsExcept(id: string): Promise<number>
  createAuthUser(email: string, password: string, meta: Record<string, string>): Promise<{ id: string } | { error: string }>
  deleteAuthUser(id: string): Promise<{ error?: string }>
  hasStoredFiles(id: string): Promise<boolean>
  setPassword(id: string, password: string): Promise<{ error?: string }>
  setBanned(id: string, banned: boolean): Promise<{ error?: string }>
  insertProfile(p: Profile & { email: string }): Promise<void>
  updateProfile(id: string, patch: Partial<Pick<Profile, 'name' | 'role' | 'status'>>): Promise<void>
  audit(e: AuditEntry): Promise<{ error?: string }>
}

export interface AuditEntry { user_id: string; user_name: string; action: string; record_id: string; old_value?: unknown; new_value?: unknown }

/** A ação já foi feita: falha no histórico não a desfaz, mas é informada (nunca silenciosa). */
async function audited(repo: UsersRepo, entry: AuditEntry, status: number, body: Record<string, unknown>): Promise<Reply> {
  const failed = await repo.audit(entry).then((r) => r.error, (e) => String(e))
  if (!failed) return reply(status, body)
  console.error('Falha ao registrar o histórico', entry.action, entry.record_id, failed)
  return reply(status, { ...body, auditWarning: true })
}

export const USERNAME_RE = /^[a-z0-9._-]{2,32}$/
export const INTERNAL_DOMAIN = 'vcm.internal'
const strOr = (v: unknown) => (typeof v === 'string' ? v : '')

/** Gestão de usuários: SOMENTE administradores ativos. Regras de proteção validadas aqui (e a RLS impede o resto). */
export async function handleAdminUsers(repo: UsersRepo, actor: Actor, body: Record<string, unknown>): Promise<Reply> {
  if (actor.role !== 'admin' || actor.status !== 'active') return reply(403, { error: 'Somente administradores.' })
  const action = strOr(body.action)

  if (action === 'create') {
    const username = strOr(body.username).trim().toLowerCase(), name = strOr(body.name).trim(), password = strOr(body.password)
    const role = body.role === 'admin' ? 'admin' : 'user'
    if (!USERNAME_RE.test(username)) return reply(400, { error: 'Usuário inválido (2–32 caracteres: letras minúsculas, números, ponto, hífen, sublinhado).' })
    if (!name || name.length > 80) return reply(400, { error: 'Informe o nome (até 80 caracteres).' })
    if (password.length < 6 || password.length > 72) return reply(400, { error: 'A senha deve ter de 6 a 72 caracteres.' })
    if (await repo.usernameTaken(username)) return reply(409, { error: 'Este usuário já existe.' })
    const email = `${username}@${INTERNAL_DOMAIN}`
    const created = await repo.createAuthUser(email, password, { username, name })
    if ('error' in created) return reply(400, { error: 'Não foi possível criar o usuário.' })
    const profile: Profile = { id: created.id, username, name, role, status: 'active', is_primary: false }
    try { await repo.insertProfile({ ...profile, email }) } catch {
      const undo = await repo.deleteAuthUser(created.id) // sem conta "pela metade"
      if (undo.error) console.error('Login sem perfil; remover manualmente', created.id, undo.error)
      return reply(500, { error: undo.error ? 'Não foi possível criar o usuário e o login ficou incompleto. Remova-o no painel do Supabase.' : 'Não foi possível criar o usuário.' })
    }
    return audited(repo, { user_id: actor.id, user_name: actor.name, action: 'admin_create_user', record_id: created.id, new_value: { username, name, role } },
      201, { id: created.id, username, name, role, status: 'active' })
  }

  const target = await repo.getProfile(strOr(body.id))
  if (!target) return reply(404, { error: 'Usuário não encontrado.' })
  const self = target.id === actor.id

  if (action === 'update') {
    const patch: Partial<Pick<Profile, 'name' | 'role' | 'status'>> = {}
    if (typeof body.name === 'string') { const n = body.name.trim(); if (!n || n.length > 80) return reply(400, { error: 'Nome inválido.' }); patch.name = n }
    if (body.role === 'admin' || body.role === 'user') patch.role = body.role
    if (body.status === 'active' || body.status === 'blocked') patch.status = body.status
    if (target.is_primary && (patch.role || patch.status)) return reply(403, { error: 'O administrador principal não pode ser alterado.' })
    if (self && (patch.status === 'blocked' || patch.role === 'user')) return reply(400, { error: 'Você não pode bloquear nem rebaixar a própria conta.' })
    const losesAdmin = target.role === 'admin' && target.status === 'active' && (patch.role === 'user' || patch.status === 'blocked')
    if (losesAdmin && (await repo.activeAdminsExcept(target.id)) === 0) return reply(400, { error: 'Deve existir ao menos um administrador ativo.' })
    if (!Object.keys(patch).length) return reply(400, { error: 'Nada para alterar.' })
    // O bloqueio no login vem primeiro; se o perfil falhar em seguida, é desfeito (nada pela metade).
    if (patch.status && (await repo.setBanned(target.id, patch.status === 'blocked')).error) return reply(502, { error: 'Não foi possível alterar o acesso do usuário. Nada foi mudado.' })
    try { await repo.updateProfile(target.id, patch) } catch {
      if (patch.status && (await repo.setBanned(target.id, target.status === 'blocked')).error) console.error('Acesso divergente do perfil', target.id)
      return reply(500, { error: 'Não foi possível salvar o usuário.' })
    }
    return audited(repo, { user_id: actor.id, user_name: actor.name, action: 'admin_update_user', record_id: target.id, old_value: { name: target.name, role: target.role, status: target.status }, new_value: patch },
      200, { id: target.id, ...patch })
  }

  if (action === 'set_password') {
    const password = strOr(body.password)
    if (password.length < 6 || password.length > 72) return reply(400, { error: 'A senha deve ter de 6 a 72 caracteres.' })
    if (target.is_primary && !self) return reply(403, { error: 'Somente o administrador principal altera a própria senha.' })
    const r = await repo.setPassword(target.id, password)
    if (r.error) return reply(400, { error: 'Não foi possível alterar a senha.' })
    return audited(repo, { user_id: actor.id, user_name: actor.name, action: 'admin_reset_password', record_id: target.id }, 200, { ok: true }) // a senha nunca é registrada
  }

  if (action === 'delete') {
    if (self) return reply(400, { error: 'Você não pode excluir a própria conta.' })
    if (target.is_primary) return reply(403, { error: 'O administrador principal não pode ser excluído.' })
    if (target.role === 'admin' && target.status === 'active' && (await repo.activeAdminsExcept(target.id)) === 0) return reply(400, { error: 'Deve existir ao menos um administrador ativo.' })
    // O Supabase não exclui quem é dono de arquivos. Eles não são apagados aqui: saem sozinhos quando vencem.
    if (await repo.hasStoredFiles(target.id)) return reply(409, { error: 'Este usuário tem anexos armazenados. Bloqueie-o agora e exclua depois que os anexos vencerem.' })
    if ((await repo.deleteAuthUser(target.id)).error) return reply(500, { error: 'Não foi possível excluir o usuário.' }) // o perfil e as permissões saem em cascata
    return audited(repo, { user_id: actor.id, user_name: actor.name, action: 'admin_delete_user', record_id: target.id, old_value: { username: target.username, name: target.name, role: target.role } }, 200, { ok: true })
  }
  return reply(400, { error: 'Ação inválida.' })
}

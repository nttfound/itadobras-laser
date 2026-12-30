import type { AppUser } from '../types'
import { allPermissions } from '../utils/permissions'
import { CorruptDataError, isObject, readJson, safeWrite } from './safeStorage'

/**
 * Persistência local de usuários e sessão (simulação, sem backend).
 * ATENÇÃO: senhas em texto puro só são aceitáveis nesta fase local;
 * a futura autenticação deve guardar apenas hash no servidor.
 */
const USERS_KEY = 'vcm:users:v1'
const SESSION_KEY = 'vcm:session:v1'

const defaultAdmin: AppUser = { id: 'user-admin', name: 'Administrador', username: 'admin', password: 'admin', role: 'admin', permissions: allPermissions() }

/**
 * Migra usuários salvos por versões anteriores (sem role/permissions): o admin principal vira 'admin';
 * os demais continuam podendo tudo o que já podiam (nada é retirado sem o administrador decidir).
 * Garante sempre ao menos um administrador.
 */
export function normalizeUsers(raw: unknown): AppUser[] {
  const list = (Array.isArray(raw) ? raw : []) as Partial<AppUser>[]
  const users: AppUser[] = list.map((u) => {
    const role = u.role ?? (u.id === 'user-admin' ? 'admin' : 'user')
    // Grants exist only for the original catalog; newly introduced capabilities start off until an admin grants them.
    const permissions = role === 'admin' ? allPermissions() : {
      ...allPermissions(), manageClients: false, manageCities: false, editOrders: false, deleteOrders: false,
      ...(u.permissions ?? {})
    }
    return { id: u.id!, name: u.name ?? '', username: u.username ?? '', password: u.password ?? '', role, permissions }
  })
  if (!users.length) return [defaultAdmin]
  if (!users.some((u) => u.role === 'admin')) users[0] = { ...users[0], role: 'admin', permissions: allPermissions() }
  return users
}

export const userService = {
  /** Sem a chave = primeiro uso (admin padrão). Ilegível lança CorruptDataError: nunca volta para admin/admin por cima. */
  loadUsers(): AppUser[] {
    const raw = readJson(USERS_KEY)
    if (raw === undefined) return normalizeUsers(null)
    const valid = (u: unknown) => isObject(u) && ['id', 'username', 'password'].every((k) => typeof u[k] === 'string')
    if (!Array.isArray(raw) || !raw.every(valid)) throw new CorruptDataError(USERS_KEY, 'lista de usuários inválida')
    return normalizeUsers(raw)
  },
  saveUsers(users: AppUser[]): boolean {
    return safeWrite(USERS_KEY, JSON.stringify(users))
  },
  loadSession(): string | null {
    try { return localStorage.getItem(SESSION_KEY) } catch { return null }
  },
  saveSession(id: string | null): void {
    safeWrite(SESSION_KEY, id || null)
  }
}

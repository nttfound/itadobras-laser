// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { cloudinaryConfig, sign } from '../functions/_shared/cloudinary.ts'
import { authorized, handleImageUpload } from '../functions/_shared/images.ts'
import { handleAdminUsers, type Actor, type Profile, type UsersRepo } from '../functions/_shared/adminUsers.ts'
import { findStray, runMaintenance, type MaintenanceRepo } from '../functions/_shared/maintenance.ts'
import { safeEqual } from '../functions/_shared/http.ts'

const SECRET = 'segredo-super-secreto'
const cfg = cloudinaryConfig((k) => ({ CLOUDINARY_URL: `cloudinary://999:${SECRET}@dhinax1hg` } as Record<string, string>)[k])!
const WEBP = new Uint8Array([...Buffer.from('RIFF'), 1, 2, 3, 4, ...Buffer.from('WEBPVP8 '), ...new Uint8Array(64).fill(7)])

describe('Cloudinary (somente no servidor)', () => {
  it('lê CLOUDINARY_URL ou variáveis separadas; recusa o modelo do .env', () => {
    expect(cfg).toMatchObject({ apiKey: '999', cloudName: 'dhinax1hg' })
    expect(cloudinaryConfig((k) => ({ CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's', CLOUDINARY_CLOUD_NAME: 'c' } as Record<string, string>)[k])).toMatchObject({ apiKey: 'k', cloudName: 'c' })
    expect(cloudinaryConfig((k) => ({ CLOUDINARY_URL: 'cloudinary://API_KEY:API_SECRET@dhinax1hg' } as Record<string, string>)[k])).toBeNull()
    expect(cloudinaryConfig(() => undefined)).toBeNull()
  })
  it('assinatura SHA-1 dos parâmetros ordenados + secret', async () => {
    const { createHash } = await import('node:crypto')
    expect(await sign({ timestamp: 1, public_id: 'a', file: 'x', api_key: 'k' }, SECRET)).toBe(createHash('sha1').update(`public_id=a&timestamp=1${SECRET}`).digest('hex'))
  })
  it('comparação de segredos em tempo constante', async () => {
    expect(await safeEqual('abc', 'abc')).toBe(true); expect(await safeEqual('abc', 'abd')).toBe(false); expect(await safeEqual('', 'x')).toBe(false)
  })
})

describe('função images', () => {
  function setup(fail = false) {
    const calls: { url: string; fields: Record<string, string> }[] = []
    const fetchImpl = (async (url: string, init: { body: FormData }) => {
      const fields: Record<string, string> = {}; for (const [k, v] of init.body.entries()) fields[k] = String(v)
      calls.push({ url: String(url), fields })
      if (fail) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify({ public_id: fields.public_id, secure_url: `https://res.cloudinary.com/dhinax1hg/image/upload/v1/${fields.public_id}.webp`, format: 'webp' }))
    }) as unknown as typeof fetch
    const run = (over: Record<string, unknown> = {}) => handleImageUpload({ cfg, bytes: WEBP, folder: 'pessoas', owner: 'person-1', fetchImpl, ...over } as never)
    return { run, calls }
  }
  it('exige a chave do aplicativo, com 32+ caracteres no servidor', async () => {
    const key = 'k'.repeat(64)
    expect(await authorized(key, key)).toBe(true)
    for (const [e, g] of [[key, ''], [key, key + 'x'], ['', ''], ['curta', 'curta']]) expect(await authorized(e, g)).toBe(false)
  })
  it('valida destino, tamanho e formato real antes de falar com o Cloudinary', async () => {
    const t = setup()
    for (const over of [{ folder: '../x' }, { owner: '../x' }, { bytes: new Uint8Array() }]) expect((await t.run(over)).status).toBe(400)
    expect((await t.run({ bytes: new Uint8Array(5 * 1024 * 1024 + 1) })).status).toBe(413)
    expect((await t.run({ bytes: new TextEncoder().encode('%PDF-1.4 x') })).status).toBe(415)
    expect((await t.run({ cfg: null })).status).toBe(500)
    expect(t.calls).toHaveLength(0)
  })
  it('só envia (nunca apaga nem sobrescreve) e não devolve a secret', async () => {
    const t = setup(); const r = await t.run()
    expect(r.status).toBe(200); expect(JSON.stringify(r.body)).not.toContain(SECRET)
    expect(t.calls.map((c) => c.url.split('/').pop())).toEqual(['upload'])
    expect(t.calls[0].fields.overwrite).toBe('false'); expect(t.calls[0].fields.public_id).toMatch(/pessoas\/person-1_[a-f0-9]{16}$/)
    expect(Object.values(t.calls[0].fields).join()).not.toContain(SECRET)
  })
  it('falha do Cloudinary vira erro claro', async () => { expect((await setup(true).run()).status).toBe(502) })
})

describe('função admin-users', () => {
  const admin: Actor = { id: 'a1', name: 'Admin', role: 'admin', status: 'active' }
  const P = (o: Partial<Profile>): Profile => ({ id: 'u1', username: 'maria', name: 'Maria', role: 'user', status: 'active', is_primary: false, ...o })
  function repo(profiles: Profile[], o: { taken?: boolean; adminsLeft?: number; profileFails?: boolean; deleteFails?: boolean; banFails?: boolean; auditFails?: boolean; files?: boolean; updateFails?: boolean } = {}) {
    const audit: Record<string, unknown>[] = []
    const r = {
      getProfile: async (id: string) => profiles.find((p) => p.id === id) ?? null,
      usernameTaken: async () => !!o.taken, activeAdminsExcept: async () => o.adminsLeft ?? 1,
      createAuthUser: vi.fn(async () => ({ id: 'new-1' })), deleteAuthUser: vi.fn(async () => (o.deleteFails ? { error: 'x' } : {})), hasStoredFiles: async () => !!o.files, setPassword: vi.fn(async () => ({})), setBanned: vi.fn(async () => (o.banFails ? { error: 'x' } : {})),
      insertProfile: vi.fn(async () => { if (o.profileFails) throw new Error('x') }), updateProfile: vi.fn(async () => { if (o.updateFails) throw new Error('x') }),
      audit: async (e: Record<string, unknown>) => { if (o.auditFails) return { error: 'x' }; audit.push(e); return {} }
    }
    return { r: r as unknown as UsersRepo & typeof r, audit }
  }
  it('exclusão que falha não é informada como sucesso nem vai para o histórico', async () => {
    const { r, audit } = repo([P({})], { deleteFails: true })
    expect((await handleAdminUsers(r, admin, { action: 'delete', id: 'u1' })).status).toBe(500)
    expect(audit).toEqual([])
  })
  it('usuário com anexos armazenados não é excluído (e nada é apagado)', async () => {
    const { r } = repo([P({})], { files: true })
    expect((await handleAdminUsers(r, admin, { action: 'delete', id: 'u1' })).status).toBe(409)
    expect(r.deleteAuthUser).not.toHaveBeenCalled()
  })
  it('bloqueio não fica pela metade; falha no histórico é informada', async () => {
    const ban = repo([P({})], { banFails: true })
    expect((await handleAdminUsers(ban.r, admin, { action: 'update', id: 'u1', status: 'blocked' })).status).toBe(502)
    expect(ban.r.updateProfile).not.toHaveBeenCalled()
    const upd = repo([P({})], { updateFails: true })
    expect((await handleAdminUsers(upd.r, admin, { action: 'update', id: 'u1', status: 'blocked' })).status).toBe(500)
    expect(upd.r.setBanned).toHaveBeenLastCalledWith('u1', false)
    const aud = await handleAdminUsers(repo([P({})], { auditFails: true }).r, admin, { action: 'delete', id: 'u1' })
    expect(aud.body).toMatchObject({ ok: true, auditWarning: true })
  })
  it('somente administradores ativos', async () => {
    const { r } = repo([])
    for (const a of [{ ...admin, role: 'user' as const }, { ...admin, status: 'blocked' as const }]) expect((await handleAdminUsers(r, a, { action: 'create' })).status).toBe(403)
  })
  it('cria com e-mail interno gerado, valida entradas e nunca registra a senha', async () => {
    const { r, audit } = repo([])
    expect((await handleAdminUsers(r, admin, { action: 'create', username: 'Ma ria', name: 'M', password: '12345678' })).status).toBe(400)
    expect((await handleAdminUsers(r, admin, { action: 'create', username: 'maria', name: 'M', password: '12345' })).status).toBe(400)
    expect((await handleAdminUsers(r, admin, { action: 'create', username: 'maria', name: '', password: '12345678' })).status).toBe(400)
    const minPassword = await handleAdminUsers(r, admin, { action: 'create', username: 'maria', name: 'Maria', password: '123456' })
    expect(minPassword.status).toBe(201)
    expect(r.createAuthUser).toHaveBeenCalledWith('maria@vcm.internal', '123456', { username: 'maria', name: 'Maria' })
    const ok = await handleAdminUsers(r, admin, { action: 'create', username: ' Maria ', name: 'Maria Souza', password: 'senha-forte-1', role: 'user' })
    expect(ok.status).toBe(201)
    expect(r.createAuthUser).toHaveBeenCalledWith('maria@vcm.internal', 'senha-forte-1', { username: 'maria', name: 'Maria Souza' })
    expect(r.insertProfile).toHaveBeenCalledWith(expect.objectContaining({ id: 'new-1', username: 'maria', email: 'maria@vcm.internal', role: 'user', is_primary: false }))
    expect(JSON.stringify(audit)).not.toContain('senha-forte-1'); expect(JSON.stringify(ok.body)).not.toContain('senha-forte-1')
    expect((await handleAdminUsers(repo([], { taken: true }).r, admin, { action: 'create', username: 'maria', name: 'M', password: '12345678' })).status).toBe(409)
  })
  it('falha ao criar o perfil desfaz a conta de login (nada pela metade)', async () => {
    const { r } = repo([], { profileFails: true })
    expect((await handleAdminUsers(r, admin, { action: 'create', username: 'maria', name: 'M', password: '12345678' })).status).toBe(500)
    expect(r.deleteAuthUser).toHaveBeenCalledWith('new-1')
  })
  it('proteções: principal intocável; ninguém bloqueia/rebaixa a si mesmo; sempre sobra um administrador', async () => {
    const primary = P({ id: 'a1', username: 'admin', role: 'admin', is_primary: true }), other = P({ id: 'a2', role: 'admin' }), user = P({})
    const { r } = repo([primary, other, user])
    expect((await handleAdminUsers(r, { ...admin, id: 'a2' }, { action: 'update', id: 'a1', status: 'blocked' })).status).toBe(403)
    expect((await handleAdminUsers(r, { ...admin, id: 'a2' }, { action: 'delete', id: 'a1' })).status).toBe(403)
    expect((await handleAdminUsers(r, { ...admin, id: 'a2' }, { action: 'set_password', id: 'a1', password: '12345678' })).status).toBe(403)
    expect((await handleAdminUsers(r, { ...admin, id: 'a2' }, { action: 'update', id: 'a2', role: 'user' })).status).toBe(400)
    expect((await handleAdminUsers(r, admin, { action: 'delete', id: 'a1' })).status).toBe(400) // a si mesmo
    expect((await handleAdminUsers(repo([primary, other], { adminsLeft: 0 }).r, admin, { action: 'update', id: 'a2', status: 'blocked' })).status).toBe(400)
    expect((await handleAdminUsers(repo([primary, other], { adminsLeft: 0 }).r, admin, { action: 'delete', id: 'a2' })).status).toBe(400)
    expect((await handleAdminUsers(r, admin, { action: 'update', id: 'zzz', name: 'x' })).status).toBe(404)
  })
  it('bloquear também bane o login; desbloquear libera; excluir remove a conta; senha tem regras', async () => {
    const { r, audit } = repo([P({})])
    expect((await handleAdminUsers(r, admin, { action: 'update', id: 'u1', status: 'blocked' })).status).toBe(200)
    expect(r.updateProfile).toHaveBeenCalledWith('u1', { status: 'blocked' }); expect(r.setBanned).toHaveBeenCalledWith('u1', true)
    await handleAdminUsers(r, admin, { action: 'update', id: 'u1', status: 'active' }); expect(r.setBanned).toHaveBeenLastCalledWith('u1', false)
    expect((await handleAdminUsers(r, admin, { action: 'update', id: 'u1', role: 'admin', name: 'Maria S.' })).status).toBe(200)
    expect((await handleAdminUsers(r, admin, { action: 'set_password', id: 'u1', password: '12345' })).status).toBe(400)
    expect((await handleAdminUsers(r, admin, { action: 'set_password', id: 'u1', password: '123456' })).status).toBe(200)
    expect(r.setPassword).toHaveBeenCalledWith('u1', '123456')
    expect((await handleAdminUsers(r, admin, { action: 'set_password', id: 'u1', password: 'nova-senha-123' })).status).toBe(200)
    expect(JSON.stringify(audit)).not.toContain('nova-senha-123')
    expect((await handleAdminUsers(r, admin, { action: 'delete', id: 'u1' })).status).toBe(200); expect(r.deleteAuthUser).toHaveBeenCalledWith('u1')
    expect(audit.map((a) => a.action)).toEqual(['admin_update_user', 'admin_update_user', 'admin_update_user', 'admin_reset_password', 'admin_reset_password', 'admin_delete_user'])
    expect((await handleAdminUsers(r, admin, { action: 'xyz', id: 'u1' })).status).toBe(400)
  })
})

describe('função maintenance (cron no servidor)', () => {
  function repo(o: { removeFails?: boolean; expired?: number; chat?: number } = {}) {
    const r = {
      expiredAttachments: vi.fn(async () => Array.from({ length: o.expired ?? 0 }, (_, i) => ({ id: `a${i}`, storage_path: `u/f${i}.pdf` }))),
      removeStorage: vi.fn(async (p: string[]) => { if (o.removeFails) throw new Error('storage'); return p }),
      deleteAttachments: vi.fn(async () => undefined), strayStorageObjects: vi.fn(async () => []), purgeChat: vi.fn(async () => o.chat ?? 0)
    }
    return r as unknown as MaintenanceRepo & typeof r
  }
  it('apaga anexos vencidos e mensagens antigas; não toca em imagens', async () => {
    const r = repo({ expired: 2, chat: 5 })
    expect(await runMaintenance(r)).toEqual({ attachments: 2, strayFiles: 0, chat: 5, errors: [] })
    expect(r.removeStorage).toHaveBeenCalledWith(['u/f0.pdf', 'u/f1.pdf']); expect(r.deleteAttachments).toHaveBeenCalledWith(['a0', 'a1'])
  })
  it('se o arquivo não pôde ser removido, o registro fica (tenta de novo) — e as outras etapas seguem', async () => {
    const r = repo({ removeFails: true, expired: 1, chat: 3 })
    const out = await runMaintenance(r)
    expect(r.deleteAttachments).not.toHaveBeenCalled(); expect(out.errors).toEqual(['attachments']); expect(out.chat).toBe(3)
  })
  it('sem nada a fazer não remove arquivos', async () => {
    const r = repo(); await runMaintenance(r)
    expect(r.removeStorage).not.toHaveBeenCalled()
  })
})

describe('arquivos soltos no Storage', () => {
  const now = Date.parse('2026-12-22T12:00:00Z'), old = '2026-12-22T01:00:00Z'
  it('só arquivos antigos, com data e sem registro', async () => {
    const objects = [{ path: 'u/a.pdf', createdAt: old }, { path: 'u/b.pdf', createdAt: old }, { path: 'u/novo.pdf', createdAt: '2026-12-22T11:59:00Z' }, { path: 'u/semdata.pdf', createdAt: null }]
    expect(await findStray(objects, async () => ['u/a.pdf'], 7_200_000, now)).toEqual(['u/b.pdf'])
  })
  it('se a consulta falhar, nenhum arquivo é considerado solto', async () => {
    await expect(findStray([{ path: 'u/a.pdf', createdAt: old }], async () => { throw new Error('db') }, 0, now)).rejects.toThrow('db')
  })
})

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import type http from 'node:http'
// @ts-expect-error módulo .mjs sem tipos
import { createApp, detectFormat, parseCloudinaryUrl, sign } from './app.mjs'

const SECRET = 'segredo-de-teste-123'
const ENV = { CLOUDINARY_URL: `cloudinary://12345:${SECRET}@dhinax1hg`, APP_TOKENS: 'token-do-app-bem-longo-1234' }
const AUTH = { Authorization: `Bearer ${ENV.APP_TOKENS}` }
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 '), Buffer.alloc(64, 7)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)])

let server: http.Server, base: string, calls: { path: string; fields: Record<string, string> }[], existing: Set<string>, fail: boolean
beforeEach(async () => {
  calls = []; existing = new Set(); fail = false
  const fetchImpl = async (url: string, init: { body: FormData }) => {
    const fields: Record<string, string> = {}
    for (const [k, v] of init.body.entries()) fields[k] = String(v)
    calls.push({ path: new URL(url).pathname, fields })
    if (fail) return new Response(JSON.stringify({ error: { message: `falha interna com ${SECRET}` } }), { status: 500 })
    if (url.endsWith('/upload')) {
      const dup = existing.has(fields.public_id); existing.add(fields.public_id)
      return new Response(JSON.stringify({ public_id: fields.public_id, secure_url: `https://res.cloudinary.com/dhinax1hg/image/upload/v1/${fields.public_id}.webp`, format: 'webp', bytes: 123, width: 10, height: 10, created_at: '2026-12-20T10:00:00Z', existing: dup }))
    }
    return new Response(JSON.stringify({ result: existing.delete(fields.public_id) ? 'ok' : 'not found' }))
  }
  server = createApp({ env: ENV, fetchImpl: fetchImpl as never })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterEach(() => { server.close() })
const upload = (body: Buffer, q = 'folder=pessoas&owner=client-1', headers: Record<string, string> = AUTH) => fetch(`${base}/v1/images?${q}`, { method: 'POST', headers: { 'Content-Type': 'image/webp', ...headers }, body })
const del = (publicId: unknown, headers: Record<string, string> = AUTH) => fetch(`${base}/v1/images/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ publicId }) })

describe('configuração', () => {
  it('lê CLOUDINARY_URL e recusa o modelo do .env', () => {
    expect(parseCloudinaryUrl(ENV.CLOUDINARY_URL)).toEqual({ apiKey: '12345', apiSecret: SECRET, cloudName: 'dhinax1hg' })
    expect(parseCloudinaryUrl('cloudinary://API_KEY:API_SECRET@dhinax1hg')).toBeNull()
    expect(() => createApp({ env: { CLOUDINARY_URL: 'cloudinary://API_KEY:API_SECRET@dhinax1hg', APP_TOKENS: 'x'.repeat(20) } })).toThrow(/CLOUDINARY_URL/)
    expect(() => createApp({ env: { CLOUDINARY_URL: ENV.CLOUDINARY_URL } })).toThrow(/APP_TOKENS/)
  })
  it('assina como o Cloudinary (SHA-1 dos parâmetros ordenados + secret)', () => {
    const expected = crypto.createHash('sha1').update(`public_id=a&timestamp=1${SECRET}`).digest('hex')
    expect(sign({ timestamp: 1, public_id: 'a', file: 'x', api_key: 'k' }, SECRET)).toBe(expected)
  })
})

describe('envio', () => {
  it('aceita WEBP/PNG/JPG, organiza em pastas e devolve só metadados públicos', async () => {
    for (const [buf, folder] of [[WEBP, 'pessoas'], [PNG, 'clientes'], [JPG, 'outros']] as const) {
      const r = await upload(buf, `folder=${folder}&owner=client-1`)
      expect(r.status).toBe(201)
      const j = await r.json()
      expect(j.publicId).toMatch(new RegExp(`^visual-connection-manager/${folder}/client-1_[a-f0-9]{16}$`))
      expect(j.url).toMatch(/^https:\/\/res\.cloudinary\.com\/dhinax1hg\//)
      expect(JSON.stringify(j)).not.toContain(SECRET)
    }
  })
  it('a assinatura enviada ao Cloudinary confere e a secret nunca viaja', async () => {
    await upload(WEBP)
    const { fields, path } = calls[0]
    expect(path).toBe('/v1_1/dhinax1hg/image/upload')
    const { signature, api_key, file, ...signed } = fields
    expect(api_key).toBe('12345'); expect(file.startsWith('data:image/webp;base64,')).toBe(true)
    expect(signature).toBe(sign({ ...signed }, SECRET))
    expect(Object.values(fields).join('|')).not.toContain(SECRET)
    expect(fields).toMatchObject({ overwrite: 'false', allowed_formats: 'jpg,png,webp' })
  })
  it('recusa formato real não permitido, mesmo com Content-Type de imagem', async () => {
    for (const bad of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), Buffer.from('MZ\x90\x00 executável'), Buffer.from('GIF89a....'), Buffer.from('%PDF-1.4 ...')]) {
      expect((await upload(bad)).status).toBe(415)
    }
    expect(calls).toHaveLength(0)
  })
  it('recusa vazio, grande demais, pasta e dono inválidos', async () => {
    expect((await upload(Buffer.alloc(0))).status).toBe(400)
    expect((await upload(Buffer.concat([WEBP, Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(413)
    expect((await upload(WEBP, 'folder=../..&owner=a')).status).toBe(400)
    expect((await upload(WEBP, 'folder=pessoas&owner=../x')).status).toBe(400)
    expect(calls).toHaveLength(0)
  })
  it('reenviar o mesmo conteúdo do mesmo dono não duplica (mesmo public_id)', async () => {
    const a = await (await upload(WEBP)).json(), b = await (await upload(WEBP)).json()
    expect(a.publicId).toBe(b.publicId); expect(b.existing).toBe(true)
    const c = await (await upload(WEBP, 'folder=pessoas&owner=client-2')).json()
    expect(c.publicId).not.toBe(a.publicId) // outro dono, outro registro
  })
  it('falha do Cloudinary vira erro genérico, sem vazar detalhes nem a secret', async () => {
    fail = true
    const r = await upload(WEBP); expect(r.status).toBe(502)
    expect(JSON.stringify(await r.json())).not.toContain(SECRET)
  })
})

describe('segurança e exclusão', () => {
  it('exige token válido', async () => {
    expect((await upload(WEBP, undefined, {})).status).toBe(401)
    expect((await upload(WEBP, undefined, { Authorization: 'Bearer errado-errado-errado' })).status).toBe(401)
    expect(calls).toHaveLength(0)
  })
  it('legacy image deletion endpoint stays unavailable', async () => {
    const { publicId } = await (await upload(WEBP)).json()
    const callCountAfterUpload = calls.length
    const response = await del(publicId)
    expect(response.status).toBe(404)
    expect(calls).toHaveLength(callCountAfterUpload)
  })
  it('/health é público e não revela nada sensível; rotas desconhecidas dão 404', async () => {
    const h = await fetch(`${base}/health`); expect(await h.json()).toEqual({ ok: true })
    expect((await fetch(`${base}/qualquer`)).status).toBe(404)
  })
  it('detecta o formato pelo conteúdo', () => {
    expect(detectFormat(WEBP)?.format).toBe('webp'); expect(detectFormat(PNG)?.format).toBe('png'); expect(detectFormat(JPG)?.format).toBe('jpg'); expect(detectFormat(Buffer.from('abc'))).toBeNull()
  })
})
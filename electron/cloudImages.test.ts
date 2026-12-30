// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { CloudImageClient, CloudRegistry, loadCloudConfig, parseServerUrl } from './cloudImages'
import { authorized, handleImageUpload } from '../supabase/functions/_shared/images'

const TOKEN = 'a'.repeat(64)
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 '), Buffer.alloc(200_000, 9)])
const cloud = { cloudName: 'c', apiKey: '1', apiSecret: 's', apiBase: 'https://api.cloudinary.test' }
let server: http.Server, url: string, root: string, failures: number

// Edge Function simulada com a lógica REAL; só o Cloudinary é falso
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vcm-cloud-')); failures = 0
  const fetchImpl = (async (_u: string, init: { body: FormData }) => {
    if (failures > 0) { failures--; return new Response('{}', { status: 500 }) }
    const id = String(init.body.get('public_id'))
    return new Response(JSON.stringify({ public_id: id, secure_url: `https://res.cloudinary.com/c/image/upload/${id}.webp`, format: 'webp', width: 640, height: 480 }))
  }) as unknown as typeof fetch
  server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    const r = req.url !== '/functions/v1/images' ? { status: 404, body: {} }
      : !(await authorized(TOKEN, String(req.headers['x-app-token'] ?? ''))) ? { status: 401, body: {} }
        : await handleImageUpload({ cfg: cloud, fetchImpl, bytes: new Uint8Array(Buffer.concat(chunks)), folder: String(req.headers['x-folder']), owner: String(req.headers['x-owner-id']) })
    res.writeHead(r.status); res.end(JSON.stringify(r.body))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterEach(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }) })
const client = (o = {}, token = TOKEN) => new CloudImageClient({ url, token }, { retryDelayMs: 1, ...o })

describe('configuração embutida no build', () => {
  it('sem arquivo, URL insegura ou chave curta = não configurado', () => {
    const file = path.join(root, 'image-server.config.json')
    const write = (u: string, token: string) => { fs.writeFileSync(file, JSON.stringify({ url: u, token })); return loadCloudConfig(file) }
    expect(loadCloudConfig(file)).toBeNull()
    expect(write('https://p.supabase.co/', TOKEN)).toEqual({ url: 'https://p.supabase.co', token: TOKEN })
    expect(write('http://p.supabase.co', TOKEN)).toBeNull(); expect(write('https://p.supabase.co', 'curta')).toBeNull()
    expect(parseServerUrl('http://localhost:1')).not.toBeNull()
  })
})

describe('envio', () => {
  it('envia sem login, informa progresso e devolve os dados do cadastro', async () => {
    const pcts: number[] = []
    const img = await client().upload(WEBP, 'pessoas', 'client-9', (p) => pcts.push(p))
    expect(img.publicId).toMatch(/^visual-connection-manager\/pessoas\/client-9_[a-f0-9]{16}$/)
    expect(img).toMatchObject({ ownerId: 'client-9', ownerType: 'pessoa', width: 640 }); expect(pcts.at(-1)).toBe(100)
  })
  it('falha temporária é repetida; persistente vira mensagem', async () => {
    failures = 2; await expect(client().upload(WEBP, 'pessoas', 'c1')).resolves.toBeTruthy()
    failures = 99; await expect(client({ retries: 1 }).upload(WEBP, 'pessoas', 'c1')).rejects.toThrow(/Cloudinary|indisponível/)
  })
  it('chave errada, formato inválido e servidor fora do ar', async () => {
    await expect(client({}, 'b'.repeat(64)).upload(WEBP, 'pessoas', 'c1')).rejects.toThrow(/autenticação no servidor de imagens/)
    await expect(client().upload(Buffer.from('%PDF-1.4'), 'pessoas', 'c1')).rejects.toThrow(/Formato/)
    server.close()
    await expect(client({ retries: 0 }).upload(WEBP, 'pessoas', 'c1')).rejects.toThrow(/Sem conexão/)
  })
})

describe('registro do que foi enviado (sem limpeza automática)', () => {
  const img = { publicId: 'visual-connection-manager/pessoas/c1_0123456789abcdef', ownerId: 'c1', uploadedAt: 1 }
  it('registra uma vez só e não oferece exclusão em massa', () => {
    const reg = new CloudRegistry(path.join(root, 'reg.json'))
    reg.add(img); reg.add(img)
    expect(reg.list()).toHaveLength(1)
    expect('collect' in reg).toBe(false)
  })
  it('registro ilegível não é sobrescrito', () => {
    const file = path.join(root, 'reg.json'); fs.writeFileSync(file, '{quebrado')
    new CloudRegistry(file).add(img)
    expect(fs.readFileSync(file, 'utf8')).toBe('{quebrado')
  })
})

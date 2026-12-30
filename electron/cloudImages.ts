import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Imagens na nuvem (Cloudinary) pela Edge Function `images` do Supabase. O app nunca conhece a API Secret:
 * leva só o endereço do projeto e a chave do aplicativo, embutidos no build.
 * Node puro (sem Electron) para ser testável.
 */
export type CloudKind = 'clientes' | 'pessoas' | 'outros'
export const CLOUD_KINDS: readonly CloudKind[] = ['clientes', 'pessoas', 'outros']
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const OWNER_TYPE = { clientes: 'cliente', pessoas: 'pessoa', outros: 'outro' } as const
const PUBLIC_ID_RE = /^visual-connection-manager\/(clientes|pessoas|outros)\/[A-Za-z0-9_-]{1,64}_[a-f0-9]{16}$/
export const isPublicId = (v: unknown): v is string => typeof v === 'string' && PUBLIC_ID_RE.test(v)
export const OWNER_RE = /^[A-Za-z0-9_-]{1,64}$/

/** Metadados guardados no cadastro (o banco atual): a imagem em si fica só no Cloudinary. */
export interface CloudImage {
  id: string            // ID do registro
  publicId: string      // Public ID do Cloudinary
  url: string           // secure_url (HTTPS)
  format: string        // tipo de arquivo
  bytes: number
  width?: number
  height?: number
  uploadedAt: number    // data de envio (ms)
  ownerId: string       // cliente/pessoa relacionado
  ownerType: 'cliente' | 'pessoa' | 'outro'
}
export interface CloudConfig { url: string; token: string }

export class CloudError extends Error {
  constructor(message: string, readonly retryable = false) { super(message) }
}

/** HTTPS obrigatório (http só para localhost, em desenvolvimento). */
export function parseServerUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? u : null
  } catch { return null }
}

/** Lê o arquivo gerado no build (scripts/build-config.mjs). Nada é configurado em cada computador. */
export function loadCloudConfig(file: string): CloudConfig | null {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'))
    const url = String(c.url ?? '').trim(), token = String(c.token ?? '').trim()
    return parseServerUrl(url) && token.length >= 32 ? { url: url.replace(/\/$/, ''), token } : null
  } catch { return null }
}

interface Reply { status: number; body: Record<string, unknown> }

export class CloudImageClient {
  private base: URL
  constructor(private cfg: CloudConfig, private opts: { retries?: number; retryDelayMs?: number; timeoutMs?: number } = {}) {
    const u = parseServerUrl(cfg.url)
    if (!u) throw new CloudError('Endereço do servidor de imagens inválido (use https).')
    this.base = u
  }

  private request(method: string, pathAndQuery: string, headers: Record<string, string>, body?: Buffer, onProgress?: (pct: number) => void): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const lib = this.base.protocol === 'https:' ? https : http
      const req = lib.request({
        hostname: this.base.hostname, port: this.base.port || undefined, method, timeout: this.opts.timeoutMs ?? 30_000,
        path: `${this.base.pathname.replace(/\/$/, '')}${pathAndQuery}`,
        headers: { 'x-app-token': this.cfg.token, ...headers, ...(body ? { 'Content-Length': String(body.length) } : {}) }
      }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          let parsed: Record<string, unknown> = {}
          try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { /* sem JSON */ }
          onProgress?.(100)
          resolve({ status: res.statusCode ?? 0, body: parsed })
        })
      })
      req.on('timeout', () => req.destroy(new Error('timeout')))
      req.on('error', () => reject(new CloudError('Sem conexão com o servidor de imagens. Verifique a internet e tente novamente.', true)))
      if (!body) return req.end()
      // envia em blocos para informar o progresso real (até 99%; 100% só quando o servidor confirma)
      const STEP = 16 * 1024; let sent = 0
      const next = () => {
        if (sent >= body.length) return req.end()
        const chunk = body.subarray(sent, sent + STEP); sent += chunk.length
        req.write(chunk, () => { onProgress?.(Math.min(99, Math.floor((sent / body.length) * 100))); next() })
      }
      next()
    })
  }

  private fail(r: Reply): never {
    const msg = typeof r.body.error === 'string' ? r.body.error : ''
    if (r.status === 401) throw new CloudError(msg || 'Falha de autenticação no servidor de imagens.')
    if (r.status === 404) throw new CloudError('A função de imagens ainda não está publicada no servidor.')
    if (r.status === 413) throw new CloudError('A imagem é grande demais.')
    if (r.status === 415) throw new CloudError('Formato de imagem não permitido. Use JPG, PNG ou WEBP.')
    if (r.status === 400) throw new CloudError(msg || 'Requisição de imagem inválida.')
    throw new CloudError('O servidor de imagens está indisponível no momento. Tente novamente.', r.status === 429 || r.status >= 500)
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    const retries = this.opts.retries ?? 2
    for (let i = 0; ; i++) {
      try { return await fn() } catch (e) {
        if (!(e instanceof CloudError) || !e.retryable || i >= retries) throw e
        await new Promise((r) => setTimeout(r, (this.opts.retryDelayMs ?? 600) * (i + 1)))
      }
    }
  }

  /** Reenviar é seguro: o servidor usa public_id por conteúdo+dono (não cria duplicata). */
  upload(bytes: Buffer, kind: CloudKind, ownerId: string, onProgress?: (pct: number) => void, accessToken?: string): Promise<CloudImage> {
    return this.withRetry(async () => {
      onProgress?.(0)
      const r = await this.request('POST', '/functions/v1/images', { 'Content-Type': 'application/octet-stream', 'x-folder': kind, 'x-owner-id': ownerId, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) }, bytes, onProgress)
      if (r.status !== 200) this.fail(r)
      const b = r.body
      if (!isPublicId(b.publicId) || typeof b.url !== 'string' || !b.url.startsWith('http')) throw new CloudError('Resposta inválida do servidor de imagens.')
      return {
        id: typeof b.id === 'string' ? b.id : '', publicId: b.publicId, url: b.url, format: String(b.format ?? ''), bytes: Number(b.bytes ?? bytes.length),
        width: typeof b.width === 'number' ? b.width : undefined, height: typeof b.height === 'number' ? b.height : undefined,
        uploadedAt: Date.now(), ownerId, ownerType: OWNER_TYPE[kind]
      }
    })
  }
}

/** O que ESTE computador enviou (apenas registro: o app não apaga nada na nuvem automaticamente). */
export class CloudRegistry {
  constructor(private file: string) {}
  list(): { publicId: string; ownerId: string; uploadedAt: number }[] {
    try { const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); return Array.isArray(raw?.items) ? raw.items.filter((i: { publicId: unknown }) => isPublicId(i.publicId)) : [] } catch { return [] }
  }
  private save(items: unknown[]) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, items })); fs.renameSync(tmp, this.file)
  }
  /** Registro ilegível não é sobrescrito (o envio em si continua válido). */
  add(img: Pick<CloudImage, 'publicId' | 'ownerId' | 'uploadedAt'>) {
    if (fs.existsSync(this.file)) {
      try { if (!Array.isArray(JSON.parse(fs.readFileSync(this.file, 'utf8'))?.items)) return } catch { return }
    }
    const items = this.list()
    if (!items.some((i) => i.publicId === img.publicId)) this.save([...items, { publicId: img.publicId, ownerId: img.ownerId, uploadedAt: img.uploadedAt }])
  }
}

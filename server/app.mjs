/**
 * Servidor de imagens do Visual Connection Manager.
 * É o ÚNICO lugar que conhece a API Secret do Cloudinary. O app envia os bytes para cá (com um token do app);
 * o servidor valida o arquivo (tipo real e tamanho), assina e envia ao Cloudinary, e devolve só os metadados públicos.
 * Zero dependências (Node >= 20). Publique atrás de HTTPS (Render, Railway, Fly, VPS com proxy TLS etc.).
 */
import http from 'node:http'
import crypto from 'node:crypto'

export const ROOT_FOLDER = 'visual-connection-manager'
export const FOLDERS = ['clientes', 'pessoas', 'outros']
export const MAX_BYTES = 5 * 1024 * 1024
const OWNER_RE = /^[A-Za-z0-9_-]{1,64}$/
const PUBLIC_ID_RE = new RegExp(`^${ROOT_FOLDER}/(clientes|pessoas|outros)/[A-Za-z0-9_-]{1,64}_[a-f0-9]{16}$`)

/** cloudinary://API_KEY:API_SECRET@CLOUD_NAME */
export function parseCloudinaryUrl(raw) {
  const m = /^cloudinary:\/\/([^:\s]+):([^@\s]+)@([A-Za-z0-9_-]+)$/.exec((raw ?? '').trim())
  if (!m) return null
  const [, apiKey, apiSecret, cloudName] = m
  if (apiKey === 'API_KEY' || apiSecret === 'API_SECRET') return null // ainda é o modelo do .env
  return { apiKey, apiSecret, cloudName }
}

/** Formato REAL pelo conteúdo (não pela extensão nem pelo Content-Type informado). */
export function detectFormat(b) {
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { format: 'webp', mime: 'image/webp' }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { format: 'jpg', mime: 'image/jpeg' }
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { format: 'png', mime: 'image/png' }
  return null
}

/** Assinatura do Cloudinary: SHA-1 de "k=v&k=v" (ordem alfabética, sem file/api_key/resource_type) + secret. */
export function sign(params, apiSecret) {
  const base = Object.keys(params).filter((k) => !['file', 'api_key', 'resource_type', 'cloud_name'].includes(k) && params[k] !== '' && params[k] != null)
    .sort().map((k) => `${k}=${params[k]}`).join('&')
  return crypto.createHash('sha1').update(base + apiSecret).digest('hex')
}

const same = (a, b) => { // comparação em tempo constante
  const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(x, y)
}

/**
 * env: CLOUDINARY_URL, APP_TOKENS (um ou mais, separados por vírgula), CLOUDINARY_API_BASE (opcional; testes).
 * fetchImpl: injetável para testes.
 */
export function createApp({ env, fetchImpl = fetch, log = () => {} }) {
  const cfg = parseCloudinaryUrl(env.CLOUDINARY_URL)
  const tokens = (env.APP_TOKENS ?? env.APP_TOKEN ?? '').split(',').map((t) => t.trim()).filter((t) => t.length >= 16)
  if (!cfg) throw new Error('CLOUDINARY_URL ausente ou ainda com o valor de exemplo (cloudinary://API_KEY:API_SECRET@cloud).')
  if (!tokens.length) throw new Error('Defina APP_TOKENS com pelo menos um token de 16+ caracteres.')
  const apiBase = (env.CLOUDINARY_API_BASE || 'https://api.cloudinary.com').replace(/\/$/, '')
  const hits = new Map()

  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)) }
  const limited = (ip) => { const now = Date.now(); const l = (hits.get(ip) ?? []).filter((t) => now - t < 60_000); l.push(now); hits.set(ip, l); return l.length > 120 }
  const authorized = (req) => { const h = String(req.headers.authorization ?? ''); return h.startsWith('Bearer ') && tokens.some((t) => same(h.slice(7), t)) }

  async function readBody(req, max) {
    const len = Number(req.headers['content-length'] ?? 0)
    if (len > max) return { tooBig: true }
    const chunks = []; let size = 0
    for await (const c of req) { size += c.length; if (size > max) return { tooBig: true }; chunks.push(c) }
    return { body: Buffer.concat(chunks) }
  }

  async function cloudinary(path, params) {
    const timestamp = Math.floor(Date.now() / 1000)
    const all = { ...params, timestamp }
    const form = new FormData()
    for (const [k, v] of Object.entries(all)) form.append(k, String(v))
    form.append('api_key', cfg.apiKey)
    form.append('signature', sign(all, cfg.apiSecret))
    const r = await fetchImpl(`${apiBase}/v1_1/${cfg.cloudName}/image/${path}`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) })
    let data = {}
    try { data = await r.json() } catch { /* resposta sem JSON */ }
    if (!r.ok) throw Object.assign(new Error(data?.error?.message ?? `HTTP ${r.status}`), { upstream: true })
    return data
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://x')
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true })
    if (!url.pathname.startsWith('/v1/')) return json(res, 404, { error: 'Não encontrado.' })
    if (limited(req.socket.remoteAddress ?? '?')) return json(res, 429, { error: 'Muitas requisições. Tente novamente em instantes.' })
    if (!authorized(req)) return json(res, 401, { error: 'Não autorizado.' })

    // ---- envio: corpo = bytes da imagem
    if (req.method === 'POST' && url.pathname === '/v1/images') {
      const folder = url.searchParams.get('folder') ?? ''
      const owner = url.searchParams.get('owner') ?? ''
      if (!FOLDERS.includes(folder)) return json(res, 400, { error: 'Pasta inválida.' })
      if (!OWNER_RE.test(owner)) return json(res, 400, { error: 'Identificador inválido.' })
      const { body, tooBig } = await readBody(req, MAX_BYTES)
      if (tooBig) return json(res, 413, { error: `A imagem excede ${MAX_BYTES / 1024 / 1024} MB.` })
      if (!body.length) return json(res, 400, { error: 'Arquivo vazio.' })
      const kind = detectFormat(body)
      if (!kind) return json(res, 415, { error: 'Formato não permitido. Use JPG, PNG ou WEBP.' })
      const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16)
      // mesmo dono + mesmo conteúdo = mesmo public_id: reenviar não cria registro duplicado
      const publicId = `${ROOT_FOLDER}/${folder}/${owner}_${hash}`
      try {
        const d = await cloudinary('upload', {
          file: `data:${kind.mime};base64,${body.toString('base64')}`,
          public_id: publicId, overwrite: 'false', allowed_formats: 'jpg,png,webp', tags: `vcm,${folder}`, context: `owner=${owner}`
        })
        if (typeof d.public_id !== 'string' || typeof d.secure_url !== 'string' || (!d.secure_url.startsWith('https://') && !env.CLOUDINARY_API_BASE))
          return json(res, 502, { error: 'Resposta inesperada do Cloudinary.' })
        log('upload', d.public_id)
        return json(res, 201, { publicId: d.public_id, url: d.secure_url, format: d.format ?? kind.format, bytes: d.bytes ?? body.length, width: d.width, height: d.height, createdAt: d.created_at, existing: !!d.existing })
      } catch (e) {
        log('upload falhou', e.message)
        return json(res, 502, { error: 'Falha ao enviar a imagem para o Cloudinary.' }) // detalhes só no log do servidor
      }
    }

    return json(res, 404, { error: 'Não encontrado.' })
  }

  return http.createServer((req, res) => { handle(req, res).catch((e) => { log('erro', e.message); if (!res.headersSent) json(res, 500, { error: 'Erro interno.' }) }) })
}

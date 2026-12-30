// Cloudinary: assinatura e envio (não há exclusão). A API Secret só existe nas variáveis de ambiente da Edge Function.
export interface CloudinaryConfig { apiKey: string; apiSecret: string; cloudName: string; apiBase: string }

export function cloudinaryConfig(env: (k: string) => string | undefined): CloudinaryConfig | null {
  const apiBase = (env('CLOUDINARY_API_BASE') || 'https://api.cloudinary.com').replace(/\/$/, '')
  const m = /^cloudinary:\/\/([^:\s]+):([^@\s]+)@([A-Za-z0-9_-]+)$/.exec((env('CLOUDINARY_URL') ?? '').trim())
  const apiKey = m?.[1] ?? env('CLOUDINARY_API_KEY'), apiSecret = m?.[2] ?? env('CLOUDINARY_API_SECRET'), cloudName = m?.[3] ?? env('CLOUDINARY_CLOUD_NAME')
  if (!apiKey || !apiSecret || !cloudName || apiKey === 'API_KEY' || apiSecret === 'API_SECRET') return null
  return { apiKey, apiSecret, cloudName, apiBase }
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
export const sha256Hex = async (b: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', b.slice()))

/** SHA-1 de "k=v&k=v" (ordem alfabética, sem file/api_key/resource_type/cloud_name) + secret. */
export async function sign(params: Record<string, string | number>, apiSecret: string): Promise<string> {
  const base = Object.keys(params).filter((k) => !['file', 'api_key', 'resource_type', 'cloud_name'].includes(k) && params[k] !== '' && params[k] != null)
    .sort().map((k) => `${k}=${params[k]}`).join('&')
  return hex(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(base + apiSecret)))
}

async function call(cfg: CloudinaryConfig, path: 'upload', params: Record<string, string>, fetchImpl: typeof fetch) {
  const all: Record<string, string | number> = { ...params, timestamp: Math.floor(Date.now() / 1000) }
  const form = new FormData()
  for (const [k, v] of Object.entries(all)) form.append(k, String(v))
  form.append('api_key', cfg.apiKey)
  form.append('signature', await sign(all, cfg.apiSecret))
  const r = await fetchImpl(`${cfg.apiBase}/v1_1/${cfg.cloudName}/image/${path}`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) })
  let data: Record<string, unknown> = {}
  try { data = await r.json() } catch { /* sem JSON */ }
  if (!r.ok) throw new Error(`Cloudinary HTTP ${r.status}`)
  return data
}

export interface Uploaded { public_id: string; secure_url: string; format?: string; bytes?: number; width?: number; height?: number; existing?: boolean }
export const cloudinaryUpload = (cfg: CloudinaryConfig, p: { dataUri: string; publicId: string; folder: string; owner: string }, f: typeof fetch = fetch) =>
  call(cfg, 'upload', { file: p.dataUri, public_id: p.publicId, overwrite: 'false', allowed_formats: 'jpg,png,webp', tags: `vcm,${p.folder}`, context: `owner=${p.owner}` }, f) as Promise<unknown> as Promise<Uploaded>

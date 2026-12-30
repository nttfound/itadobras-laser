// Envio de imagem ao Cloudinary. Sem banco de dados e sem exclusão: nenhum arquivo é apagado por aqui.
// Proteção: chave do aplicativo (secret VCM_APP_TOKEN), tipo real, tamanho e destino restrito.
import { type CloudinaryConfig, cloudinaryUpload, sha256Hex } from './cloudinary.ts'
import { reply, safeEqual, type Reply } from './http.ts'

export const ROOT_FOLDER = 'visual-connection-manager'
export const FOLDERS = ['clientes', 'pessoas', 'outros'] as const
export const MAX_BYTES = 5 * 1024 * 1024
const OWNER_RE = /^[A-Za-z0-9_-]{1,64}$/

/** Formato REAL pelo conteúdo (não pela extensão nem pelo Content-Type). */
export function detectFormat(b: Uint8Array): { format: string; mime: string } | null {
  const ascii = (a: number, z: number) => String.fromCharCode(...b.slice(a, z))
  if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { format: 'webp', mime: 'image/webp' }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { format: 'jpg', mime: 'image/jpeg' }
  if (b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return { format: 'png', mime: 'image/png' }
  return null
}

/** Confere a chave antes de qualquer leitura do corpo. */
export const authorized = async (expected: string, given: string) => expected.length >= 32 && (await safeEqual(expected, given))

export async function handleImageUpload(d: { cfg: CloudinaryConfig | null; bytes: Uint8Array; folder: string; owner: string; fetchImpl?: typeof fetch }): Promise<Reply> {
  if (!d.cfg) return reply(500, { error: 'Cloudinary não configurado no servidor.' })
  if (!(FOLDERS as readonly string[]).includes(d.folder) || !OWNER_RE.test(d.owner)) return reply(400, { error: 'Destino inválido.' })
  if (!d.bytes.length) return reply(400, { error: 'Arquivo vazio.' })
  if (d.bytes.length > MAX_BYTES) return reply(413, { error: 'A imagem é grande demais.' })
  const kind = detectFormat(d.bytes)
  if (!kind) return reply(415, { error: 'Formato não permitido. Use JPG, PNG ou WEBP.' })
  // mesmo dono + mesmo conteúdo = mesmo arquivo (overwrite desligado: nada é substituído)
  const publicId = `${ROOT_FOLDER}/${d.folder}/${d.owner}_${(await sha256Hex(d.bytes)).slice(0, 16)}`
  let bin = ''
  for (let i = 0; i < d.bytes.length; i += 0x8000) bin += String.fromCharCode(...d.bytes.subarray(i, i + 0x8000))
  let up
  try { up = await cloudinaryUpload(d.cfg, { dataUri: `data:${kind.mime};base64,${btoa(bin)}`, publicId, folder: d.folder, owner: d.owner }, d.fetchImpl) }
  catch { return reply(502, { error: 'Falha ao enviar a imagem para o Cloudinary.' }) }
  if (up.public_id !== publicId || !String(up.secure_url).startsWith('https://')) return reply(502, { error: 'Resposta inesperada do Cloudinary.' })
  return reply(200, { publicId, url: up.secure_url, format: up.format ?? kind.format, bytes: up.bytes ?? d.bytes.length, width: up.width, height: up.height })
}

import type { CloudImage, Person } from '../types'
import { requireSupabase } from './supabase'

export interface ProcessedImage { full: Blob }
export class ImageError extends Error {}

const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const FILE_EXT = /\.(jpe?g|png|webp)$/i
const MAX_INPUT_BYTES = 15 * 1024 * 1024
const FULL_MAX = 1024 // lado maior da imagem enviada (miniaturas e tamanhos finais saem do Cloudinary)

/** URL local (protocolo servido pelo Main Process): só para imagens ANTIGAS ainda não migradas para a nuvem. */
export const imageUrl = (id: string, kind: 'full' | 'thumb') => `vcm-image://img/${id}${kind === 'thumb' ? '.thumb' : ''}.webp`

/**
 * URL otimizada do Cloudinary: tamanho certo, formato automático (WebP/AVIF quando o navegador suporta)
 * e qualidade automática. Qualquer outra URL é devolvida como está.
 */
export function cloudUrl(url: string, kind: 'full' | 'thumb'): string {
  try {
    const u = new URL(url)
    const marker = '/image/upload/'
    const i = u.pathname.indexOf(marker)
    if (u.hostname !== 'res.cloudinary.com' || i < 0) return url
    const t = kind === 'thumb' ? 'c_fill,g_auto,w_96,h_96,f_auto,q_auto' : 'c_limit,w_1600,f_auto,q_auto'
    u.pathname = `${u.pathname.slice(0, i + marker.length)}${t}/${u.pathname.slice(i + marker.length)}`
    return u.toString()
  } catch { return url }
}

/** Fontes da miniatura (card) e da imagem ampliada: nuvem, ou local para o legado; null = sem imagem (usa o ícone padrão). */
export function imageSources(p: Pick<Person, 'image' | 'imageId'>): { thumb: string; full: string } | null {
  if (p.image) return { thumb: cloudUrl(p.image.url, 'thumb'), full: cloudUrl(p.image.url, 'full') }
  if (p.imageId) return { thumb: imageUrl(p.imageId, 'thumb'), full: imageUrl(p.imageId, 'full') }
  return null
}

async function render(bitmap: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new ImageError('Não foi possível processar a imagem.')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality))
  if (!blob || blob.type !== 'image/webp') throw new ImageError('Não foi possível processar a imagem.')
  return blob
}

/**
 * Valida e reduz a imagem (WebP, máx. 1024px) antes de enviar,
 * para não pesar no canvas. Arquivos do computador aceitam JPG/JPEG/PNG/WEBP;
 * imagens coladas aceitam qualquer imagem que o sistema entregue.
 */
export async function processImage(blob: Blob, source: 'file' | 'clipboard'): Promise<ProcessedImage> {
  const name = (blob as File).name ?? ''
  const okType = source === 'clipboard' ? blob.type.startsWith('image/') || blob.type === '' : FILE_TYPES.includes(blob.type) || (!blob.type && FILE_EXT.test(name))
  if (!okType) throw new ImageError('Formato não suportado. Use JPG, JPEG, PNG ou WEBP.')
  if (blob.size > MAX_INPUT_BYTES) throw new ImageError('A imagem é grande demais (máximo de 15 MB).')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch {
    throw new ImageError('Arquivo de imagem inválido ou corrompido.')
  }
  try {
    return { full: await render(bitmap, FULL_MAX, 0.85) }
  } finally {
    bitmap.close()
  }
}

/**
 * Envia a imagem ao Cloudinary (pelo servidor próprio, via Main Process) e devolve os metadados que ficam no cadastro.
 * onProgress recebe 0–100. Erros chegam como ImageError com mensagem para o usuário.
 */
export async function uploadImage(img: ProcessedImage, ownerId: string, onProgress?: (pct: number) => void): Promise<CloudImage> {
  const api = window.vcm?.cloud
  if (!api) throw new ImageError('Armazenamento de imagens indisponível.')
  const off = onProgress ? api.onProgress(onProgress) : undefined
  try {
    const { data: { session } } = await requireSupabase().auth.getSession()
    if (!session) throw new ImageError('Sua sessão expirou. Entre novamente para enviar a imagem.')
    const res = await api.upload(new Uint8Array(await img.full.arrayBuffer()), { kind: 'pessoas', ownerId, accessToken: session.access_token })
    if (!res.ok) throw new ImageError(res.error)
    return res.image
  } finally { off?.() }
}

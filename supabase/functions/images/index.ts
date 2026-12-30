// POST /functions/v1/images. Arquivo no Cloudinary; referência autenticada em item_images.
import { authenticate, serviceClient } from '../_shared/context.ts'
import { reply, toResponse } from '../_shared/http.ts'
import { cloudinaryConfig } from '../_shared/cloudinary.ts'
import { authorized, handleImageUpload, MAX_BYTES } from '../_shared/images.ts'

const env = (k: string) => Deno.env.get(k)
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-owner-id, x-folder, x-app-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } })
  if (req.method !== 'POST') return toResponse(reply(405, { error: 'Método não permitido.' }))
  if (!(await authorized(env('VCM_APP_TOKEN') ?? '', req.headers.get('x-app-token') ?? ''))) return toResponse(reply(401, { error: 'Aplicativo não autorizado.' }))
  const actor = await authenticate(req)
  if (actor instanceof Response) return actor
  if (actor.role !== 'admin') {
    const { data, error } = await actor.service.from('user_permissions').select('permission_id').eq('user_id', actor.userId).eq('permission_id', 'addPerson').maybeSingle()
    if (error || !data) return toResponse(reply(403, { error: 'Sem permissão para enviar imagens.' }))
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return toResponse(reply(413, { error: 'A imagem é grande demais.' }))
  const bytes = new Uint8Array(await req.arrayBuffer())
  const uploaded = await handleImageUpload({ cfg: cloudinaryConfig(env), bytes, folder: req.headers.get('x-folder') ?? '', owner: req.headers.get('x-owner-id') ?? '' })
  if (uploaded.status !== 200) return toResponse(uploaded)
  const data = uploaded.body as { publicId: string; url: string; format: string; bytes: number; width?: number; height?: number }
  const ownerType = req.headers.get('x-folder') === 'clientes' ? 'cliente' : req.headers.get('x-folder') === 'outros' ? 'outro' : 'pessoa'
  const service = serviceClient()
  const fields = {
    secure_url: data.url, format: data.format, bytes: data.bytes,
    width: data.width ?? null, height: data.height ?? null, owner_type: ownerType,
    owner_id: req.headers.get('x-owner-id'), uploaded_at: new Date().toISOString(),
    orphaned_at: null, deleting_at: null
  }
  const { data: existing, error: lookupError } = await service.from('item_images').select('id').eq('public_id', data.publicId).maybeSingle()
  let imageId: string | null = null
  let error = lookupError
  if (error) return toResponse(reply(500, { error: 'Não foi possível conferir a referência da imagem no banco.' }))
  if (existing) {
    // Usuários autorizados podem compartilhar o mesmo ativo deduplicado; a autoria original é preservada.
    const updated = await service.from('item_images').update(fields).eq('id', existing.id).select('id').single()
    imageId = updated.data?.id ?? null
    error = updated.error
  } else {
    const inserted = await service.from('item_images').insert({
      ...fields, public_id: data.publicId, uploaded_by: actor.userId
    }).select('id').single()
    imageId = inserted.data?.id ?? null
    error = inserted.error
    // Se outro computador inseriu a mesma referência ao mesmo tempo, reutilize-a
    // sem transferir a autoria e sem deixar uma reserva antiga ativa.
    if (error?.code === '23505') {
      const raced = await service.from('item_images').select('id').eq('public_id', data.publicId).maybeSingle()
      if (raced.error) return toResponse(reply(500, { error: 'Não foi possível conferir a referência da imagem no banco.' }))
      if (!raced.data) return toResponse(reply(500, { error: 'A referência da imagem não está disponível.' }))
      const updated = await service.from('item_images').update(fields).eq('id', raced.data.id).select('id').single()
      imageId = updated.data?.id ?? null
      error = updated.error
    }
  }
  if (error || !imageId) return toResponse(reply(500, { error: 'A imagem foi enviada, mas não foi possível salvar sua referência no banco.' }))
  return toResponse(reply(200, { ...data, id: imageId, ownerType }))
})

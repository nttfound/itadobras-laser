// POST /functions/v1/maintenance   (chamada pelo pg_cron a cada minuto, com Authorization: Bearer CRON_SECRET)
import { env, serviceClient } from '../_shared/context.ts'
import { bearer, reply, safeEqual, toResponse } from '../_shared/http.ts'
import { findStray, runMaintenance, type MaintenanceRepo, type StoredObject } from '../_shared/maintenance.ts'

const BUCKET = 'attachments'
Deno.serve(async (req) => {
  const secret = env('CRON_SECRET') ?? ''
  if (!secret || !(await safeEqual(bearer(req), secret))) return toResponse(reply(401, { error: 'Não autorizado.' }))
  const s = serviceClient()
  const must = <T extends { error: { message: string } | null }>(r: T): T => { if (r.error) throw new Error(r.error.message); return r }
  const repo: MaintenanceRepo = {
    expiredAttachments: async () => must(await s.from('attachments').select('id,storage_path').lte('expires_at', new Date().toISOString()).limit(200)).data ?? [],
    removeStorage: async (paths) => { must(await s.storage.from(BUCKET).remove(paths)); return paths },
    deleteAttachments: async (ids) => { must(await s.from('attachments').delete().in('id', ids)) },
    strayStorageObjects: async (olderThanMs) => {
      const objects: StoredObject[] = []
      for (const f of must(await s.storage.from(BUCKET).list('', { limit: 1000 })).data ?? []) {
        for (const file of must(await s.storage.from(BUCKET).list(f.name, { limit: 1000 })).data ?? []) objects.push({ path: `${f.name}/${file.name}`, createdAt: file.created_at })
      }
      return findStray(objects, async (paths) => (must(await s.from('attachments').select('storage_path').in('storage_path', paths)).data ?? []).map((r) => r.storage_path as string), olderThanMs)
    },
    purgeChat: async () => (must(await s.rpc('purge_chat')).data as number | null) ?? 0
  }
  return toResponse(reply(200, await runMaintenance(repo)))
})


export interface MaintenanceRepo {
  expiredAttachments(): Promise<{ id: string; storage_path: string }[]>
  removeStorage(paths: string[]): Promise<string[]>            // devolve os removidos (ou já inexistentes)
  deleteAttachments(ids: string[]): Promise<void>
  strayStorageObjects(olderThanMs: number): Promise<string[]>   // arquivos enviados que nunca ganharam registro
  purgeChat(): Promise<number>
}
// Imagens do Cloudinary NÃO são apagadas por nenhuma rotina.
export interface StoredObject { path: string; createdAt: string | null }
/** Arquivos antigos sem registro. Sem data conhecida, não são tocados; erro na consulta interrompe tudo. */
export async function findStray(objects: StoredObject[], registered: (paths: string[]) => Promise<string[]>, olderThanMs: number, now = Date.now()): Promise<string[]> {
  const old = objects.filter((o) => o.createdAt && now - new Date(o.createdAt).getTime() > olderThanMs).map((o) => o.path)
  const stray: string[] = []
  for (let i = 0; i < old.length; i += 100) { // em lotes: a API limita o número de linhas por resposta
    const chunk = old.slice(i, i + 100)
    const known = new Set(await registered(chunk))
    stray.push(...chunk.filter((p) => !known.has(p)))
  }
  return stray
}

export interface MaintenanceResult { attachments: number; strayFiles: number; chat: number; errors: string[] }

/**
 * Rotina agendada (pg_cron, a cada minuto): roda no servidor, sem depender de nenhum computador aberto.
 * Cada etapa é independente: uma falha não impede as demais e é repetida na próxima execução.
 */
export async function runMaintenance(repo: MaintenanceRepo): Promise<MaintenanceResult> {
  const out: MaintenanceResult = { attachments: 0, strayFiles: 0, chat: 0, errors: [] }
  const step = async (name: string, fn: () => Promise<void>) => { try { await fn() } catch (e) { console.error('maintenance', name, e); out.errors.push(name) } }

  await step('attachments', async () => {   // 1) anexos vencidos: apaga o arquivo e depois o registro (a UI de todos atualiza pelo Realtime)
    const expired = await repo.expiredAttachments()
    if (!expired.length) return
    const removed = new Set(await repo.removeStorage(expired.map((a) => a.storage_path)))
    const ids = expired.filter((a) => removed.has(a.storage_path)).map((a) => a.id)
    if (ids.length) await repo.deleteAttachments(ids)
    out.attachments = ids.length
  })
  await step('stray', async () => {          // 2) arquivos enviados sem registro (falha no meio do envio)
    const stray = await repo.strayStorageObjects(2 * 60 * 60 * 1000)
    if (stray.length) out.strayFiles = (await repo.removeStorage(stray)).length
  })
  await step('chat', async () => { out.chat = await repo.purgeChat() })   // 3) rede de segurança do chat (o pg_cron já apaga às 00:00)
  return out
}

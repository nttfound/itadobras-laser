import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/**
 * Anexos GLOBAIS (não pertencem a cliente, cidade nem pedido).
 * Node puro (sem Electron) para poder ser usado pelo app, pelo "reaper" em segundo plano e pelos testes.
 *
 * Pasta:  <userData>/attachments/
 *   index.json  metadados (nome, extensão, tamanho, horário de anexação, nome gravado)
 *   <uuid>.<ext> arquivos copiados (o renderer nunca informa caminhos; só ids)
 */
export const ATTACHMENT_TTL_MS = 60 * 60 * 1000 // exatamente 60 minutos, contados por arquivo
export const ALLOWED_EXTENSIONS = ['.dxf', '.dwg', '.pdf', '.zip'] as const
export const REAPER_PID_FILE = 'reaper.pid'
export const REAPER_MAX_LIFETIME_MS = ATTACHMENT_TTL_MS + 5 * 60 * 1000

const INDEX_FILE = 'index.json'
const LOCK_FILE = 'index.lock'
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const ID_RE = new RegExp(`^${UUID}$`)
const ORPHAN_RE = new RegExp(`^${UUID}\\.(dxf|dwg|pdf|zip)(\\.part)?$`) // só arquivos que este módulo cria

export interface AttachmentRecord {
  id: string
  /** Nome original (com extensão), como exibido. */
  name: string
  /** Extensão em minúsculas, com ponto (.pdf). */
  ext: string
  size: number
  /** Instante (ms) em que ESTE arquivo foi anexado: a contagem dos 60 min parte daqui. */
  createdAt: number
  /** Nome do arquivo dentro da pasta de anexos (<id><ext>). O caminho completo é sempre derivado dela. */
  storedName: string
}
export interface AttachmentInfo extends AttachmentRecord { expiresAt: number }
export interface AddResult { added: AttachmentInfo[]; rejected: string[] }

const isEnoent = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const isAllowedExt = (ext: string) => (ALLOWED_EXTENSIONS as readonly string[]).includes(ext)

function isRecord(r: unknown): r is AttachmentRecord {
  const x = r as AttachmentRecord
  return !!x && typeof x.id === 'string' && ID_RE.test(x.id) && typeof x.name === 'string' && isAllowedExt(x.ext)
    && Number.isFinite(x.size) && Number.isFinite(x.createdAt) && x.storedName === `${x.id}${x.ext}`
}

/** Garante que o destino escolhido termine com a extensão original do anexo. */
export function ensureExtension(dest: string, ext: string): string {
  return path.extname(dest).toLowerCase() === ext.toLowerCase() ? dest : `${dest}${ext}`
}

export class AttachmentStore {
  private queue: Promise<unknown> = Promise.resolve()

  /** now: relógio injetável (testes). */
  constructor(readonly dir: string, private now: () => number = Date.now) {}

  private get indexPath() { return path.join(this.dir, INDEX_FILE) }
  private fileOf(r: AttachmentRecord) { return path.join(this.dir, path.basename(r.storedName)) }
  private info = (r: AttachmentRecord): AttachmentInfo => ({ ...r, expiresAt: r.createdAt + ATTACHMENT_TTL_MS })
  private expired = (r: AttachmentRecord) => this.now() >= r.createdAt + ATTACHMENT_TTL_MS

  /** Serializa dentro do processo e, via arquivo de lock, entre processos (app x reaper). */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(async () => {
      await fs.promises.mkdir(this.dir, { recursive: true })
      return this.withFileLock(fn)
    })
    this.queue = p.catch(() => undefined)
    return p
  }

  private async withFileLock<T>(fn: () => Promise<T>): Promise<T> {
    const lock = path.join(this.dir, LOCK_FILE)
    const deadline = Date.now() + 8000
    for (;;) {
      try { const h = await fs.promises.open(lock, 'wx'); await h.close(); break } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
        try { // lock esquecido por um processo que morreu
          if (Date.now() - (await fs.promises.stat(lock)).mtimeMs > 30_000) { await fs.promises.unlink(lock).catch(() => undefined); continue }
        } catch { /* sumiu entre o open e o stat */ }
        if (Date.now() > deadline) throw new Error('Não foi possível acessar a lista de anexos (em uso).')
        await sleep(40)
      }
    }
    try { return await fn() } finally { await fs.promises.unlink(lock).catch(() => undefined) }
  }

  /** null = índice ilegível (nunca apagar nada nesse caso); [] = ainda não existe. */
  private async readIndex(): Promise<AttachmentRecord[] | null> {
    let text: string
    try { text = await fs.promises.readFile(this.indexPath, 'utf8') } catch (e) { return isEnoent(e) ? [] : null }
    try {
      const raw = JSON.parse(text)
      // Um registro inválido torna o índice ilegível: descartá-lo faria o arquivo dele ser apagado como "solto".
      return Array.isArray(raw?.items) && raw.items.every(isRecord) ? raw.items : null
    } catch { return null }
  }

  /** Para operações que dependem do índice: se estiver ilegível, falha sem tocar em nada. */
  private async readIndexOrFail(): Promise<AttachmentRecord[]> {
    const records = await this.readIndex()
    if (records === null) throw new Error('A lista de anexos está ilegível. Nenhum arquivo foi alterado.')
    return records
  }

  private async writeIndex(items: AttachmentRecord[]): Promise<void> {
    const tmp = `${this.indexPath}.${process.pid}.tmp`
    await fs.promises.writeFile(tmp, JSON.stringify({ version: 1, items }, null, 2))
    await fs.promises.rename(tmp, this.indexPath)
  }

  /** true = arquivo apagado (ou já não existia). false = não deu (ex.: aberto em outro programa no Windows). */
  private async unlinkQuiet(file: string): Promise<boolean> {
    try { await fs.promises.unlink(file); return true } catch (e) { return isEnoent(e) }
  }

  /** Exclui anexos vencidos (e cópias soltas deste módulo). Só toca em arquivos da pasta de anexos. */
  private async sweepLocked(): Promise<number> {
    const records = await this.readIndex()
    if (records === null) return 0
    const keep: AttachmentRecord[] = []
    let removed = 0
    for (const r of records) {
      if (this.expired(r) && (await this.unlinkQuiet(this.fileOf(r)))) removed++
      else keep.push(r) // dentro do prazo, ou vencido mas travado: tenta de novo na próxima verificação
    }
    try {
      const known = new Set(keep.map((r) => r.storedName))
      for (const n of await fs.promises.readdir(this.dir)) if (ORPHAN_RE.test(n) && !known.has(n)) await this.unlinkQuiet(path.join(this.dir, n))
    } catch { /* pasta indisponível */ }
    if (keep.length !== records.length) await this.writeIndex(keep)
    return removed
  }

  sweep(): Promise<number> { return this.run(() => this.sweepLocked()) }

  /** Lista os anexos válidos (mais recentes primeiro), apagando antes os vencidos. */
  list(): Promise<AttachmentInfo[]> {
    return this.run(async () => {
      await this.sweepLocked()
      return (await this.readIndexOrFail()).filter((r) => !this.expired(r)).map(this.info).sort((a, b) => b.createdAt - a.createdAt)
    })
  }

  /** Copia os arquivos escolhidos para a pasta de anexos. Extensões fora da lista são recusadas. */
  add(sourcePaths: string[]): Promise<AddResult> {
    return this.run(async () => {
      const current = await this.readIndexOrFail() // antes de copiar: índice ilegível nunca é sobrescrito
      const added: AttachmentRecord[] = []
      const rejected: string[] = []
      for (const src of sourcePaths) {
        const name = path.basename(src)
        const ext = path.extname(name).toLowerCase()
        if (!isAllowedExt(ext)) { rejected.push(name); continue }
        const id = crypto.randomUUID()
        const storedName = `${id}${ext}`
        const target = path.join(this.dir, storedName)
        try {
          const st = await fs.promises.stat(src)
          if (!st.isFile()) throw new Error('not a file')
          await fs.promises.copyFile(src, `${target}.part`)
          await fs.promises.rename(`${target}.part`, target)
          added.push({ id, name, ext, size: st.size, createdAt: this.now(), storedName }) // horário individual de cada arquivo
        } catch {
          await this.unlinkQuiet(`${target}.part`); await this.unlinkQuiet(target)
          rejected.push(name)
        }
      }
      if (added.length) await this.writeIndex([...current, ...added])
      return { added: added.map(this.info), rejected }
    })
  }

  /** Remoção manual. false = id desconhecido ou arquivo travado. */
  remove(id: string): Promise<boolean> {
    return this.run(async () => {
      if (!ID_RE.test(id)) return false
      const records = (await this.readIndex()) ?? []
      const rec = records.find((r) => r.id === id)
      if (!rec) return false
      if (!(await this.unlinkQuiet(this.fileOf(rec)))) return false
      await this.writeIndex(records.filter((r) => r.id !== id))
      return true
    })
  }

  /** Caminho completo para abrir no programa padrão; null se o id não existe, venceu ou o arquivo sumiu. */
  resolve(id: string): Promise<string | null> {
    return this.run(async () => {
      if (!ID_RE.test(id)) return null
      const rec = ((await this.readIndex()) ?? []).find((r) => r.id === id)
      if (!rec || this.expired(rec)) return null
      const file = this.fileOf(rec)
      return fs.existsSync(file) ? file : null
    })
  }

  /**
   * Baixar: COPIA o anexo para `destination`. O arquivo guardado nunca é alterado nem movido,
   * então continua disponível até vencer. Recusa destino dentro da própria pasta de anexos.
   */
  async exportTo(id: string, destination: string): Promise<'ok' | 'unavailable' | 'failed'> {
    const norm = (x: string) => (process.platform === 'win32' ? path.resolve(x).toLowerCase() : path.resolve(x))
    if (norm(path.dirname(destination)) === norm(this.dir)) return 'failed'
    const file = await this.resolve(id)
    if (!file) return 'unavailable'
    try { await fs.promises.copyFile(file, destination); return 'ok' } catch {
      return fs.existsSync(file) ? 'failed' : 'unavailable'
    }
  }

  /** Quantos registros ainda existem (síncrono: usado ao fechar o app, sem lock; só leitura). */
  pendingCountSync(): number {
    try { const raw = JSON.parse(fs.readFileSync(this.indexPath, 'utf8')); return Array.isArray(raw?.items) ? raw.items.length : 0 } catch { return 0 }
  }
  pending(): Promise<number> { return this.run(async () => ((await this.readIndex()) ?? []).length) }
}

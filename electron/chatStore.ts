import fs from 'node:fs'
import crypto from 'node:crypto'

/**
 * Histórico do chat do DIA. Node puro (testável). Sem banco: um JSON simples no computador-servidor.
 * REGRA: todo o histórico é apagado quando vira o dia (00:00, horário local do computador). Isso vale
 * (1) na abertura do app, (2) por um temporizador na meia-noite, (3) a cada operação e (4) numa verificação periódica.
 */
export const CHAT_PORT = 47821
export const CHAT_MAX_TEXT = 2000
const MAX_MESSAGES = 5000

export interface ChatMessage { id: string; userId: string; userName: string; deviceId: string; text: string; ts: number }
export interface ChatInput { userId: string; userName: string; deviceId: string; text: string }
export type ChatEvent = { type: 'message'; message: ChatMessage } | { type: 'snapshot'; messages: ChatMessage[] }

const pad = (n: number) => String(n).padStart(2, '0')
/** AAAA-MM-DD no horário local do computador. */
export const dayKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const msUntilNextMidnight = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - ms }

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim() : '').slice(0, max)
/** Mensagens anônimas ou vazias são recusadas. */
export function validateInput(x: unknown): { ok: true; value: ChatInput } | { ok: false; error: string } {
  const o = (x ?? {}) as Record<string, unknown>
  const userId = str(o.userId, 64), userName = str(o.userName, 80), deviceId = str(o.deviceId, 64)
  const text = typeof o.text === 'string' ? o.text.trim() : ''
  if (!userId || !userName || !deviceId) return { ok: false, error: 'Mensagem sem identificação do usuário.' }
  if (!text) return { ok: false, error: 'Digite uma mensagem.' }
  if (text.length > CHAT_MAX_TEXT) return { ok: false, error: `A mensagem deve ter até ${CHAT_MAX_TEXT} caracteres.` }
  return { ok: true, value: { userId, userName, deviceId, text } }
}
export function isMessage(m: unknown): m is ChatMessage {
  const x = m as ChatMessage
  return !!x && typeof x.id === 'string' && typeof x.userId === 'string' && !!x.userId && typeof x.userName === 'string' && !!x.userName
    && typeof x.deviceId === 'string' && typeof x.text === 'string' && Number.isFinite(x.ts)
}

export class ChatStore {
  private day: string
  private messages: ChatMessage[] = []
  private listeners = new Set<(e: ChatEvent) => void>()
  private now: () => number
  private unreadable = false // arquivo ilegível: não sobrescrever (até a limpeza normal da meia-noite)

  /** file ausente = só memória (espelho do cliente). */
  constructor(private opts: { file?: string; now?: () => number } = {}) {
    this.now = opts.now ?? Date.now
    this.day = dayKey(this.now())
  }

  subscribe(fn: (e: ChatEvent) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  private emit(e: ChatEvent) { for (const l of this.listeners) { try { l(e) } catch { /* ouvinte com erro não afeta os demais */ } } }

  /** Na abertura: lê o arquivo e descarta qualquer coisa que não seja de HOJE (apagando-a do disco). */
  load(): void {
    const today = dayKey(this.now())
    this.day = today
    this.messages = []
    if (this.opts.file) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.opts.file, 'utf8'))
        if (raw?.day === today && Array.isArray(raw.messages)) this.messages = raw.messages.filter(isMessage).filter((m: ChatMessage) => dayKey(m.ts) === today)
      } catch (e) { this.unreadable = (e as NodeJS.ErrnoException).code !== 'ENOENT' } // começa vazio em memória
      this.persist()
    }
  }

  /** Virou o dia? Apaga tudo e avisa. Retorna true se limpou. */
  rollover(): boolean {
    const today = dayKey(this.now())
    if (today === this.day) return false
    this.day = today
    this.messages = []
    this.unreadable = false
    this.persist()
    this.emit({ type: 'snapshot', messages: [] })
    return true
  }

  list(): ChatMessage[] { this.rollover(); return [...this.messages] }

  /** Servidor: grava e distribui. A hora oficial é a do servidor (ordem igual para todos). */
  append(input: ChatInput): ChatMessage {
    this.rollover()
    const last = this.messages[this.messages.length - 1]
    const message: ChatMessage = { id: crypto.randomUUID(), ...input, ts: Math.max(this.now(), last?.ts ?? 0) }
    this.push(message)
    return message
  }
  /** Cliente: recebe mensagem do servidor (ignora repetidas e de outro dia). */
  addRemote(m: ChatMessage): void {
    this.rollover()
    if (!isMessage(m) || dayKey(m.ts) !== this.day || this.messages.some((x) => x.id === m.id)) return
    this.push(m)
  }
  /** Cliente: substitui tudo pelo retrato enviado pelo servidor (ao conectar e na limpeza). */
  replace(list: ChatMessage[]): void {
    this.rollover()
    this.messages = list.filter(isMessage).filter((m) => dayKey(m.ts) === this.day).slice(-MAX_MESSAGES)
    this.persist()
    this.emit({ type: 'snapshot', messages: [...this.messages] })
  }

  private push(m: ChatMessage) {
    this.messages.push(m)
    if (this.messages.length > MAX_MESSAGES) this.messages.splice(0, this.messages.length - MAX_MESSAGES)
    this.persist()
    this.emit({ type: 'message', message: m })
  }
  private persist() {
    if (!this.opts.file || this.unreadable) return
    try {
      const tmp = `${this.opts.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, day: this.day, messages: this.messages }))
      fs.renameSync(tmp, this.opts.file)
    } catch { /* disco indisponível: segue em memória */ }
  }
}

/** Dispara a limpeza exatamente na meia-noite e, por garantia, confere a cada 30 s (suspensão do PC, mudança de relógio). */
export class MidnightWatcher {
  private timer?: ReturnType<typeof setTimeout>
  private poll?: ReturnType<typeof setInterval>
  constructor(private store: ChatStore, private now: () => number = Date.now) {}
  start(): void {
    this.stop()
    const arm = () => {
      this.timer = setTimeout(() => { this.store.rollover(); arm() }, msUntilNextMidnight(this.now()) + 50)
    }
    arm()
    this.poll = setInterval(() => this.store.rollover(), 30_000)
  }
  stop(): void { if (this.timer) clearTimeout(this.timer); if (this.poll) clearInterval(this.poll) }
}

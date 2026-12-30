import fs from 'node:fs'
import path from 'node:path'
import { ChatClient, type ClientStatus } from './chatClient'
import { ChatServer } from './chatServer'
import { CHAT_PORT, ChatStore, MidnightWatcher, validateInput, type ChatMessage } from './chatStore'

export type ChatMode = 'host' | 'client'
export type ChatStatus = 'online' | 'connecting' | 'offline' | 'error'
export interface ChatState { mode: ChatMode; host: string; port: number; status: ChatStatus; error?: string; addresses: string[]; messages: ChatMessage[] }
export type ChatPush = { type: 'snapshot'; messages: ChatMessage[] } | { type: 'message'; message: ChatMessage } | { type: 'status'; status: ChatStatus; error?: string }

const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/

export interface ChatServiceOptions {
  dir: string
  deviceId: string
  emit: (e: ChatPush) => void
  addresses?: () => string[]
  port?: number
  now?: () => number
}

/**
 * Um computador faz o papel de SERVIDOR (guarda o histórico do dia e distribui); os demais são CLIENTES e
 * conectam pelo endereço dele. O servidor também usa o chat normalmente. Tudo roda no Main Process;
 * o renderer só conversa por IPC (sem acesso à rede).
 */
export class ChatService {
  private mode: ChatMode = 'host'
  private host = ''
  private status: ChatStatus = 'connecting'
  private error?: string
  private store!: ChatStore
  private server?: ChatServer
  private client?: ChatClient
  private watcher?: MidnightWatcher
  private unsub?: () => void
  private port: number
  private now: () => number

  get deviceId() { return this.o.deviceId }
  constructor(private o: ChatServiceOptions) { this.port = o.port ?? CHAT_PORT; this.now = o.now ?? Date.now }
  private get configFile() { return path.join(this.o.dir, 'chat-config.json') }

  async start(): Promise<void> {
    try {
      const c = JSON.parse(fs.readFileSync(this.configFile, 'utf8'))
      if ((c.mode === 'host' || c.mode === 'client') && typeof c.host === 'string') { this.mode = c.mode; this.host = c.mode === 'client' && !HOST_RE.test(c.host) ? '' : c.host }
    } catch { /* primeira execução: servidor local */ }
    if (this.mode === 'client' && !this.host) this.mode = 'host'
    await this.run()
  }

  private setStatus(status: ChatStatus, error?: string) {
    this.status = status; this.error = error
    this.o.emit({ type: 'status', status, error })
  }

  private async run(): Promise<void> {
    fs.mkdirSync(this.o.dir, { recursive: true })
    const host = this.mode === 'host'
    this.store = new ChatStore({ file: host ? path.join(this.o.dir, 'chat-today.json') : undefined, now: this.now })
    this.store.load() // abertura: apaga mensagens de dias anteriores
    this.unsub = this.store.subscribe((e) => this.o.emit(e))
    this.watcher = new MidnightWatcher(this.store, this.now); this.watcher.start()
    this.o.emit({ type: 'snapshot', messages: this.store.list() })
    if (host) {
      this.server = new ChatServer(this.store, this.port)
      try { await this.server.start(); this.setStatus('online') } catch (e) {
        this.server = undefined
        const busy = (e as NodeJS.ErrnoException).code === 'EADDRINUSE'
        this.setStatus('error', busy ? `A porta ${this.port} já está em uso. Feche outra instância do aplicativo.` : 'Não foi possível iniciar o servidor do chat.')
      }
    } else {
      this.setStatus('connecting')
      this.client = new ChatClient(this.host, this.port, {
        onStatus: (s: ClientStatus, err) => this.setStatus(s, err),
        onSnapshot: (m) => this.store.replace(m),
        onMessage: (m) => this.store.addRemote(m)
      })
      this.client.start()
    }
  }

  private halt(): void {
    this.watcher?.stop(); this.unsub?.(); this.server?.stop(); this.client?.stop()
    this.server = undefined; this.client = undefined
  }
  stop(): void { this.halt() }

  getState(): ChatState {
    return { mode: this.mode, host: this.host, port: this.port, status: this.status, error: this.error, addresses: this.o.addresses?.() ?? [], messages: this.store ? this.store.list() : [] }
  }

  async send(input: { userId: unknown; userName: unknown; text: unknown }): Promise<{ ok: true } | { ok: false; error: string }> {
    const v = validateInput({ ...input, deviceId: this.o.deviceId })
    if (!v.ok) return v
    if (this.mode === 'host') { this.store.append(v.value); return { ok: true } } // chega a todos pelo servidor
    return this.client!.send(v.value)
  }

  async setConfig(cfg: { mode: unknown; host: unknown }): Promise<{ ok: true; state: ChatState } | { ok: false; error: string }> {
    const mode: ChatMode = cfg.mode === 'client' ? 'client' : 'host'
    const host = typeof cfg.host === 'string' ? cfg.host.trim() : ''
    if (mode === 'client' && !HOST_RE.test(host)) return { ok: false, error: 'Informe um endereço válido (ex.: 192.168.0.10).' }
    this.halt()
    this.mode = mode; this.host = mode === 'client' ? host : ''
    try { fs.writeFileSync(this.configFile, JSON.stringify({ mode: this.mode, host: this.host })) } catch { /* segue sem salvar */ }
    await this.run()
    return { ok: true, state: this.getState() }
  }
}

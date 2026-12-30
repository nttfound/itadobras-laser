import http from 'node:http'
import type { ChatInput, ChatMessage } from './chatStore'

export type ClientStatus = 'connecting' | 'online' | 'offline'
export interface ClientHandlers {
  onStatus(status: ClientStatus, error?: string): void
  onSnapshot(messages: ChatMessage[]): void
  onMessage(message: ChatMessage): void
}

/** Cliente do chat: acompanha o servidor em tempo real (SSE), reconecta sozinho e envia mensagens por POST. */
export class ChatClient {
  private req?: http.ClientRequest
  private retry?: ReturnType<typeof setTimeout>
  private idle?: ReturnType<typeof setTimeout>
  private delay = 1000
  private stopped = true

  constructor(private host: string, private port: number, private h: ClientHandlers) {}

  start(): void { this.stopped = false; this.connect() }
  stop(): void {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry); if (this.idle) clearTimeout(this.idle)
    this.req?.destroy()
  }

  private connect() {
    if (this.stopped) return
    this.h.onStatus('connecting')
    let buffer = ''
    const req = http.get({ host: this.host, port: this.port, path: '/chat/stream', headers: { Accept: 'text/event-stream' }, timeout: 5000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return this.lost('Servidor do chat inesperado.') }
      this.delay = 1000; this.h.onStatus('online')
      res.setEncoding('utf8')
      const watchdog = () => { if (this.idle) clearTimeout(this.idle); this.idle = setTimeout(() => req.destroy(), 45_000) } // servidor avisa a cada 15 s
      watchdog()
      res.on('data', (chunk: string) => {
        watchdog(); buffer += chunk.replace(/\r\n/g, '\n')
        let i: number
        while ((i = buffer.indexOf('\n\n')) >= 0) { this.dispatch(buffer.slice(0, i)); buffer = buffer.slice(i + 2) }
      })
      res.on('end', () => this.lost()); res.on('error', () => this.lost())
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => this.lost(`Não foi possível conectar a ${this.host}.`))
    this.req = req
  }

  private dispatch(block: string) {
    let event = '', data = ''
    for (const line of block.split('\n')) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) data += line.slice(5).trim() }
    if (!event || !data) return
    try {
      const v = JSON.parse(data)
      if (event === 'snapshot' && Array.isArray(v.messages)) this.h.onSnapshot(v.messages)
      else if (event === 'message') this.h.onMessage(v)
    } catch { /* evento malformado: ignora */ }
  }

  private lost(error?: string) {
    if (this.stopped || this.retry) return
    if (this.idle) clearTimeout(this.idle)
    this.h.onStatus('offline', error)
    this.retry = setTimeout(() => { this.retry = undefined; this.connect() }, this.delay)
    this.delay = Math.min(this.delay * 2, 10_000)
  }

  send(input: ChatInput): Promise<{ ok: true } | { ok: false; error: string }> {
    return new Promise((resolve) => {
      const body = JSON.stringify(input)
      const req = http.request({ host: this.host, port: this.port, path: '/chat/messages', method: 'POST', timeout: 5000,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
        let out = ''; res.on('data', (c) => (out += c))
        res.on('end', () => {
          if (res.statusCode === 201) return resolve({ ok: true })
          let error = 'Não foi possível enviar a mensagem.'
          try { error = JSON.parse(out).error ?? error } catch { /* mantém o padrão */ }
          resolve({ ok: false, error })
        })
      })
      req.on('timeout', () => req.destroy())
      req.on('error', () => resolve({ ok: false, error: 'Sem conexão com o servidor do chat.' }))
      req.end(body)
    })
  }
}

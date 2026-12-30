import http from 'node:http'
import { CHAT_PORT, ChatStore, validateInput, type ChatEvent } from './chatStore'

/** Servidor do chat na rede local: GET /chat/stream (SSE em tempo real), POST /chat/messages, GET /chat/ping. */
export class ChatServer {
  private server?: http.Server
  private clients = new Set<http.ServerResponse>()
  private keepAlive?: ReturnType<typeof setInterval>
  private unsub?: () => void
  private hits = new Map<string, number[]>()

  constructor(private store: ChatStore, private port = CHAT_PORT) {}

  private write(res: http.ServerResponse, event: string, data: unknown) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
  private broadcast = (e: ChatEvent) => { for (const c of this.clients) this.write(c, e.type, e.type === 'message' ? e.message : { messages: e.messages }) }
  private limited(ip: string): boolean { // no máx. 30 mensagens por minuto por computador
    const now = Date.now(); const list = (this.hits.get(ip) ?? []).filter((t) => now - t < 60_000)
    list.push(now); this.hits.set(ip, list); return list.length > 30
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.handle(req, res))
      server.once('error', reject)
      server.listen(this.port, '0.0.0.0', () => {
        server.off('error', reject); server.on('error', () => undefined)
        this.server = server
        this.unsub = this.store.subscribe(this.broadcast)
        this.keepAlive = setInterval(() => { for (const c of this.clients) c.write(': ping\n\n') }, 15_000)
        resolve()
      })
    })
  }

  stop(): void {
    this.unsub?.(); if (this.keepAlive) clearInterval(this.keepAlive)
    for (const c of this.clients) c.end()
    this.clients.clear(); this.server?.close(); this.server = undefined
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = (req.url ?? '').split('?')[0]
    if (req.method === 'GET' && url === '/chat/ping') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"app":"vcm-chat"}'); return }
    if (req.method === 'GET' && url === '/chat/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
      this.write(res, 'snapshot', { messages: this.store.list() })
      this.clients.add(res); req.on('close', () => this.clients.delete(res)); return
    }
    if (req.method === 'POST' && url === '/chat/messages') {
      // exige JSON: navegadores não conseguem enviar isso de outra página sem permissão (CORS)
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) { res.writeHead(415).end(); return }
      if (this.limited(req.socket.remoteAddress ?? '?')) { res.writeHead(429, { 'Content-Type': 'application/json' }); res.end('{"error":"Muitas mensagens em pouco tempo."}'); return }
      let body = ''; let tooBig = false
      req.on('data', (c) => { body += c; if (body.length > 8192) { tooBig = true; req.destroy() } })
      req.on('end', () => {
        if (tooBig) return
        let v: ReturnType<typeof validateInput>
        try { v = validateInput(JSON.parse(body)) } catch { v = { ok: false, error: 'Requisição inválida.' } }
        if (!v.ok) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: v.error })); return }
        const m = this.store.append(v.value)
        res.writeHead(201, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id: m.id }))
      })
      return
    }
    res.writeHead(404).end()
  }
}

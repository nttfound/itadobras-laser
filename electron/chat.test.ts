// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatStore, MidnightWatcher, dayKey, msUntilNextMidnight, validateInput, type ChatEvent } from './chatStore'
import { ChatService, type ChatPush } from './chatService'

const at = (d: number, h: number, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).getTime() // horário local
const who = (name: string, text: string) => ({ userId: `u-${name}`, userName: name, deviceId: `dev-${name}`, text })
let root: string
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'vcm-chat-')) })
afterEach(() => { vi.useRealTimers(); fs.rmSync(root, { recursive: true, force: true }) })

describe('validação (sem mensagens anônimas)', () => {
  it('exige usuário, nome e texto', () => {
    expect(validateInput(who('Ana', ' oi ')).ok).toBe(true)
    for (const bad of [{ ...who('Ana', 'x'), userId: '' }, { ...who('Ana', 'x'), userName: ' ' }, { ...who('Ana', 'x'), deviceId: '' }, who('Ana', '   '), who('Ana', 'a'.repeat(2001)), null, { text: 'oi' }])
      expect(validateInput(bad).ok, JSON.stringify(bad)).toBe(false)
  })
  it('guarda usuário, nome, texto e horário', () => {
    const t = at(19, 10); const s = new ChatStore({ now: () => t })
    const m = s.append(validateInput(who('Ana', ' olá ')).ok ? (validateInput(who('Ana', ' olá ')) as any).value : null)
    expect(m).toMatchObject({ userId: 'u-Ana', userName: 'Ana', text: 'olá', ts: t })
  })
})

describe('limpeza diária às 00:00', () => {
  it('as mensagens ficam o dia todo e somem na virada, para todos', () => {
    let t = at(19, 8); const events: ChatEvent[] = []
    const s = new ChatStore({ file: path.join(root, 'c.json'), now: () => t }); s.load(); s.subscribe((e) => events.push(e))
    s.append(who('Ana', 'bom dia')); t = at(19, 15); s.append(who('Beto', 'oi'))
    t = at(19, 23, 59, 59); expect(s.list()).toHaveLength(2) // 23:59:59 ainda existe: nada é apagado durante o dia
    t = at(20, 0, 0, 0)
    expect(s.list()).toEqual([]) // 00:00:00 começa vazio
    expect(events.at(-1)).toEqual({ type: 'snapshot', messages: [] })
    s.append(who('Ana', 'dia novo')); expect(s.list().map((m) => m.text)).toEqual(['dia novo'])
  })
  it('ao abrir o app, mensagens de dias anteriores são removidas (memória e disco)', () => {
    const file = path.join(root, 'c.json'); let t = at(19, 10)
    const a = new ChatStore({ file, now: () => t }); a.load(); a.append(who('Ana', 'ontem'))
    t = at(19, 23, 0); const mesmoDia = new ChatStore({ file, now: () => t }); mesmoDia.load()
    expect(mesmoDia.list().map((m) => m.text)).toEqual(['ontem']) // reinício no mesmo dia mantém
    t = at(21, 9) // app ficou fechado na meia-noite (dias depois)
    const b = new ChatStore({ file, now: () => t }); b.load()
    expect(b.list()).toEqual([]); expect(JSON.parse(fs.readFileSync(file, 'utf8')).messages).toEqual([])
  })
  it('mensagem de outro dia dentro do arquivo do dia é descartada; arquivo corrompido começa vazio', () => {
    const file = path.join(root, 'c.json'); const t = at(19, 10)
    fs.writeFileSync(file, JSON.stringify({ day: dayKey(t), messages: [{ id: 'a', userId: 'u', userName: 'n', deviceId: 'd', text: 'velha', ts: at(18, 12) }, { id: 'b', userId: 'u', userName: 'n', deviceId: 'd', text: 'hoje', ts: at(19, 9) }] }))
    const s = new ChatStore({ file, now: () => t }); s.load(); expect(s.list().map((m) => m.text)).toEqual(['hoje'])
    fs.writeFileSync(file, '{quebrado'); const c = new ChatStore({ file, now: () => t }); c.load(); expect(c.list()).toEqual([])
  })
  it('temporizador limpa exatamente na meia-noite, com o app aberto', () => {
    vi.useFakeTimers(); vi.setSystemTime(at(19, 23, 59, 50))
    const s = new ChatStore(); const events: ChatEvent[] = []; s.subscribe((e) => events.push(e))
    s.append(who('Ana', 'tarde')); events.length = 0
    expect(msUntilNextMidnight(Date.now())).toBe(10_000)
    const w = new MidnightWatcher(s); w.start()
    vi.advanceTimersByTime(9_000); expect(events).toEqual([]) // antes da meia-noite nada acontece
    vi.advanceTimersByTime(1_100)
    expect(events).toEqual([{ type: 'snapshot', messages: [] }])
    expect(s.list()).toEqual([]); w.stop()
  })
  it('PC suspenso/relógio mudou: a verificação periódica também limpa', () => {
    vi.useFakeTimers(); vi.setSystemTime(at(19, 20)); const s = new ChatStore(); s.append(who('Ana', 'x'))
    const w = new MidnightWatcher(s); w.start()
    vi.setSystemTime(at(20, 7)); vi.advanceTimersByTime(30_000)
    expect(s.list()).toEqual([]); w.stop()
  })
})

describe('chat entre dois computadores (servidor + cliente por socket)', () => {
  const PORT = 47931
  const mk = (name: string, deviceId: string) => {
    const events: ChatPush[] = []
    const svc = new ChatService({ dir: path.join(root, name), deviceId, port: PORT, emit: (e) => events.push(e), addresses: () => ['192.168.0.5'] })
    return { svc, events }
  }
  const until = async (fn: () => boolean, ms = 4000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 25)) } }

  it('mensagens aparecem para todos, com identificação, e sobrevivem ao reinício do servidor', async () => {
    const A = mk('A', 'dev-A'); await A.svc.start()
    const B = mk('B', 'dev-B'); await B.svc.start(); expect((await B.svc.setConfig({ mode: 'client', host: '127.0.0.1' })).ok).toBe(true)
    await until(() => B.svc.getState().status === 'online')

    expect(await A.svc.send({ userId: 'user-maria', userName: 'Maria', text: 'oi, Paulo' })).toEqual({ ok: true })
    expect(await B.svc.send({ userId: 'user-paulo', userName: 'Paulo', text: 'oi, Maria!' })).toEqual({ ok: true })
    await until(() => A.svc.getState().messages.length === 2 && B.svc.getState().messages.length === 2)

    for (const st of [A.svc.getState(), B.svc.getState()]) {
      expect(st.messages.map((m) => [m.userName, m.userId, m.deviceId, m.text])).toEqual([
        ['Maria', 'user-maria', 'dev-A', 'oi, Paulo'], ['Paulo', 'user-paulo', 'dev-B', 'oi, Maria!']])
    }
    expect(B.events.some((e) => e.type === 'message')).toBe(true) // chegou em tempo real
    expect((await B.svc.send({ userId: '', userName: 'X', text: 'anônimo' })).ok).toBe(false)

    // reinício do servidor no mesmo dia: histórico volta; cliente reconecta sozinho
    A.svc.stop(); await until(() => B.svc.getState().status === 'offline')
    const A2 = mk('A', 'dev-A'); await A2.svc.start()
    expect(A2.svc.getState().messages).toHaveLength(2)
    await until(() => B.svc.getState().status === 'online', 8000)
    await B.svc.send({ userId: 'user-paulo', userName: 'Paulo', text: 'voltei' })
    await until(() => A2.svc.getState().messages.length === 3)
    A2.svc.stop(); B.svc.stop()
  })

  it('cliente sem servidor informa offline e recusa o envio; endereço inválido é recusado', async () => {
    const B = mk('B', 'dev-B'); await B.svc.start()
    expect((await B.svc.setConfig({ mode: 'client', host: 'http://x y' })).ok).toBe(false)
    await B.svc.setConfig({ mode: 'client', host: '127.0.0.1' })
    await until(() => B.svc.getState().status === 'offline')
    expect(await B.svc.send({ userId: 'u', userName: 'n', text: 'oi' })).toEqual({ ok: false, error: 'Sem conexão com o servidor do chat.' })
    B.svc.stop()
  })
})

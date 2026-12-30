import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessageCircle, Minus, Send } from 'lucide-react'
import type { AppUser } from '../../types'
import { useChat } from '../../hooks/useChat'
import { STATUS_TEXT, chatTime, isMine } from '../../utils/chat'
import { inputCls, primaryBtn } from '../modals/Modal'

const DOT = { online: 'bg-emerald-500', connecting: 'bg-amber-400', offline: 'bg-slate-300', error: 'bg-red-500' } as const

/** Botão flutuante (canto inferior direito) + janela do chat. Visível em todas as abas. */
export default function ChatWidget({ user, unreadCount, onRead }: { user: AppUser; unreadCount: number; onRead: () => void }) {
  const chat = useChat(user)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const messages = chat.state?.messages ?? []
  useEffect(() => {
    if (!open) return
    const received = messages.filter((message) => message.userId !== user.id).map((message) => message.id)
    if (received.length) void chat.markRead(received).then((saved) => { if (saved) onRead() })
  }, [chat.markRead, messages, onRead, open, user.id])
  const lastId = messages[messages.length - 1]?.id ?? null
  useLayoutEffect(() => { if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [open, lastId])
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])

  if (!chat.available) return null
  const st = chat.state
  const status = st?.status ?? 'connecting'

  const submit = async () => {
    const t = text.trim()
    if (!t || sending) return
    setSending(true)
    if (await chat.send(t)) setText('')
    setSending(false)
    inputRef.current?.focus()
  }

  return (
    <div className="absolute bottom-9 right-3 z-30">
      {open && (
        <div className="pop absolute bottom-12 right-0 flex h-[460px] max-h-[calc(100vh-8rem)] w-[340px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-panel" role="dialog" aria-label="Chat">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-slate-800">Chat</h2>
              <p className="flex items-center gap-1.5 text-[11px] text-slate-400"><span className={`h-1.5 w-1.5 rounded-full ${DOT[status]}`} />{STATUS_TEXT[status]}</p>
            </div>
            <div className="flex items-center">
              <button onClick={() => setOpen(false)} aria-label="Minimizar chat" title="Minimizar" className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><Minus size={16} /></button>
            </div>
          </div>

          <>
              {st?.error && status !== 'online' && <p className="border-b border-amber-100 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-700">{st.error}</p>}
              <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-3" data-testid="chat-list">
                <p className="pb-1 text-center text-[10px] text-slate-400">Hoje · as mensagens são apagadas à meia-noite</p>
                {messages.length === 0 && <p className="py-10 text-center text-xs text-slate-400">Nenhuma mensagem hoje.</p>}
                {messages.map((m) => {
                  const mine = isMine(m, user.id, chat.deviceId)
                  return (
                    <div key={m.id} data-testid="chat-msg" data-mine={mine} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      <span className="mb-0.5 px-1 text-[10px] text-slate-400"><b className="font-semibold text-slate-500">{mine ? `${m.userName} (você)` : m.userName}</b> · {chatTime(m.ts)}</span>
                      <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-[13px] leading-snug ${mine ? 'rounded-br-md bg-[#0c0e13] text-white' : 'rounded-bl-md bg-slate-100 text-slate-800'}`}>{m.text}</div>
                    </div>
                  )
                })}
              </div>
              {chat.error && <p role="alert" className="px-4 pb-1 text-[11px] text-red-600">{chat.error}</p>}
              <form className="flex items-center gap-2 border-t border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
                <input ref={inputRef} value={text} onChange={(e) => { setText(e.target.value); if (chat.error) chat.clearError() }} maxLength={2000}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() } }}
                  placeholder="Escreva uma mensagem…" aria-label="Mensagem" className={inputCls} />
                <button type="submit" disabled={!text.trim() || sending} aria-label="Enviar" title="Enviar" className={`${primaryBtn} !px-3`}><Send size={15} /></button>
              </form>
          </>
        </div>
      )}

      <button onClick={() => setOpen((o) => !o)} aria-label={open ? 'Minimizar chat' : 'Abrir chat'} aria-expanded={open} title="Chat"
        className={`relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white shadow-node transition hover:bg-slate-50 ${open ? 'text-slate-800' : 'text-slate-500'}`}>
        <MessageCircle size={18} />
        {unreadCount > 0 && <span data-testid="chat-unread" className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#ff6d5a] px-1 text-[10px] font-semibold tabular-nums text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>}
      </button>
    </div>
  )
}

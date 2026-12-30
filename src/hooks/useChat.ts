import { useCallback, useEffect, useState } from 'react'
import type { AppUser, ChatState } from '../types'
import { supabase } from '../services/supabase'

export function useChat(user: AppUser) {
  const [messages, setMessages] = useState<ChatState['messages']>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!supabase) return
    const db = supabase
    let alive = true
    let loadSequence = 0
    const load = async () => {
      const sequence = ++loadSequence
      const { data, error: e } = await db.from('messages').select('id,user_id,user_name,content,created_at').order('created_at', { ascending: true })
      if (!alive || sequence !== loadSequence) return
      if (e) { setError(e.message); return }
      setMessages((data ?? []).map((m) => ({ id: m.id, userId: m.user_id, userName: m.user_name, deviceId: 'cloud', text: m.content, ts: new Date(m.created_at).getTime() })))
    }
    void load()
    const channel = db.channel(`chat-messages:${crypto.randomUUID()}`).on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => { void load() }).subscribe((status) => {
      if (status === 'SUBSCRIBED') void load() // snapshot after initial join and every Realtime reconnection
    })
    return () => { alive = false; loadSequence++; void db.removeChannel(channel) }
  }, [])
  const send = useCallback(async (text: string): Promise<boolean> => {
    if (!supabase) { setError('Supabase não está configurado.'); return false }
    setError(null)
    const { error: e } = await supabase.from('messages').insert({ user_id: user.id, user_name: user.name, content: text.trim() })
    if (e) { setError(`Não foi possível enviar: ${e.message}`); return false }
    return true
  }, [user.id, user.name])
  const markRead = useCallback(async (ids: string[]): Promise<boolean> => {
    if (!supabase || ids.length === 0) return false
    for (let offset = 0; offset < ids.length; offset += 500) {
      const { error: e } = await supabase.rpc('mark_messages_read', { p_message_ids: ids.slice(offset, offset + 500) })
      if (e) { setError(`Não foi possível sincronizar a leitura: ${e.message}`); return false }
    }
    return true
  }, [])
  const state: ChatState = { mode: 'client', host: '', port: 0, status: error ? 'error' : 'online', messages, addresses: [], error: error ?? undefined }
  const setConfig = useCallback(async (): Promise<string | null> => 'O chat agora usa Supabase Realtime; não há servidor local para configurar.', [])
  return { available: !!supabase, state, deviceId: 'cloud', error, send, markRead, setConfig, clearError: () => setError(null) }
}

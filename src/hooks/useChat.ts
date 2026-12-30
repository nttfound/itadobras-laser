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
    const load = async () => {
      const { data, error: e } = await db.from('messages').select('id,user_id,user_name,content,created_at').order('created_at', { ascending: true })
      if (e) { if (alive) setError(e.message); return }
      if (alive) setMessages((data ?? []).map((m) => ({ id: m.id, userId: m.user_id, userName: m.user_name, deviceId: 'cloud', text: m.content, ts: new Date(m.created_at).getTime() })))
    }
    void load()
    const channel = db.channel('chat-messages').on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => { void load() }).subscribe()
    return () => { alive = false; void db.removeChannel(channel) }
  }, [])
  const send = useCallback(async (text: string): Promise<boolean> => {
    if (!supabase) { setError('Supabase não está configurado.'); return false }
    setError(null)
    const { error: e } = await supabase.from('messages').insert({ user_id: user.id, user_name: user.name, content: text.trim() })
    if (e) { setError(`Não foi possível enviar: ${e.message}`); return false }
    return true
  }, [user.id, user.name])
  const state: ChatState = { mode: 'client', host: '', port: 0, status: error ? 'error' : 'online', messages, addresses: [], error: error ?? undefined }
  const setConfig = useCallback(async (): Promise<string | null> => 'O chat agora usa Supabase Realtime; não há servidor local para configurar.', [])
  return { available: !!supabase, state, deviceId: 'cloud', error, send, setConfig, clearError: () => setError(null) }
}

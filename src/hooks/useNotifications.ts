import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../services/supabase'

export interface NotificationCounts {
  messages: number
  attachments: number
}

const EMPTY: NotificationCounts = { messages: 0, attachments: 0 }
type Snapshot = NotificationCounts & { userId: string | null }

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

/** Counts always come from the protected Supabase RPC; Realtime only invalidates that snapshot. */
export function useNotifications(userId: string | null) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ userId: null, ...EMPTY })
  const sequence = useRef(0)
  const counts = snapshot.userId === userId && userId ? { messages: snapshot.messages, attachments: snapshot.attachments } : EMPTY

  const refresh = useCallback(async () => {
    if (!supabase || !userId) return
    const request = ++sequence.current
    const { data, error } = await supabase.rpc('unread_notification_counts')
    if (error) {
      console.warn('[notifications] Não foi possível sincronizar as contagens:', error.message)
      return
    }
    if (request !== sequence.current) return
    const value = data && typeof data === 'object' ? data as Record<string, unknown> : {}
    setSnapshot({ userId, messages: toCount(value.messages), attachments: toCount(value.attachments) })
  }, [userId])

  useEffect(() => {
    if (!supabase || !userId) {
      sequence.current++
      setSnapshot({ userId, ...EMPTY })
      return
    }

    const db = supabase
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { if (alive) void refresh() }, 80)
    }

    scheduleRefresh()
    const channel = db.channel(`notification-counts:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attachments' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads', filter: `user_id=eq.${userId}` }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attachment_reads', filter: `user_id=eq.${userId}` }, scheduleRefresh)
      .subscribe((status) => { if (alive && status === 'SUBSCRIBED') scheduleRefresh() })

    return () => {
      alive = false
      sequence.current++
      if (timer) clearTimeout(timer)
      void db.removeChannel(channel)
    }
  }, [refresh, userId])

  return { ...counts, total: counts.messages + counts.attachments, refresh }
}

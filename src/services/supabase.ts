import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const volatile = new Map<string, string>()
const secureSessionStorage = {
  getItem: async (name: string) => window.vcm?.authSession ? await window.vcm.authSession.get() : volatile.get(name) ?? null,
  setItem: async (name: string, value: string) => {
    if (window.vcm?.authSession) {
      if (!(await window.vcm.authSession.set(value))) throw new Error('O Windows não disponibilizou armazenamento seguro da sessão.')
    } else volatile.set(name, value)
  },
  removeItem: async (name: string) => {
    if (window.vcm?.authSession) await window.vcm.authSession.set(null)
    else volatile.delete(name)
  }
}

export const supabase = url && key
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: secureSessionStorage },
      realtime: { params: { eventsPerSecond: 10 } }
    })
  : null

export function requireSupabase() {
  if (!supabase) throw new Error('Supabase não está configurado nesta versão. Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY e gere o instalador novamente.')
  return supabase
}

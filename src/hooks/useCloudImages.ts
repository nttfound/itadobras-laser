import { useEffect, useRef } from 'react'
import type { CloudImage, Person } from '../types'
import { requireSupabase } from '../services/supabase'

/**
 * Ao abrir o app (uma vez), com o servidor de imagens configurado, migra para a nuvem as imagens
 * antigas que estavam só neste computador. Nada é apagado automaticamente (nem no disco, nem na nuvem).
 */
export function useCloudImages(people: Person[], apply: (list: { personId: string; image: CloudImage }[]) => void) {
  const ran = useRef(false)
  useEffect(() => {
    const api = window.vcm?.cloud
    if (!api || ran.current) return
    ran.current = true
    void (async () => {
      try {
        if (!(await api.status()).configured) return
        const { data: { session } } = await requireSupabase().auth.getSession()
        if (!session) return
        const migrated: { personId: string; image: CloudImage }[] = []
        for (const p of people) {
          if (!p.imageId || p.image) continue
          const r = await api.migrate(p.imageId, p.clientId ?? p.id, session.access_token)
          if (r.ok) migrated.push({ personId: p.id, image: r.image }) // se falhar, continua local e tenta na próxima abertura
        }
        if (migrated.length) apply(migrated)
      } catch { /* sem rede: tenta na próxima abertura */ }
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}

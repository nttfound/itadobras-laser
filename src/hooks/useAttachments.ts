import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AttachmentInfo } from '../types'
import { ATTACHMENT_FORMATS_TEXT } from '../utils/attachments'
import { supabase } from '../services/supabase'

const allowed = new Set(['.dxf', '.dwg', '.pdf', '.zip'])
const toInfo = (a: any): AttachmentInfo => ({ id: a.id, name: a.name, ext: a.ext, size: Number(a.size), createdAt: new Date(a.uploaded_at).getTime(), expiresAt: new Date(a.expires_at).getTime(), storedName: a.storage_path })
export function useAttachments() {
  const [items, setItems] = useState<AttachmentInfo[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase.from('attachments').select('id,name,ext,size,storage_path,uploaded_at,expires_at').order('uploaded_at', { ascending: false })
    if (error) { setMessage(`Não foi possível carregar anexos: ${error.message}`); return }
    setItems((data ?? []).map(toInfo)); setNow(Date.now())
  }, [])
  useEffect(() => {
    if (!supabase) return
    const db = supabase
    void refresh()
    const channel = db.channel('attachments-list').on('postgres_changes', { event: '*', schema: 'public', table: 'attachments' }, () => { void refresh() }).subscribe()
    const tick = window.setInterval(() => setNow(Date.now()), 5000)
    return () => { window.clearInterval(tick); void db.removeChannel(channel) }
  }, [refresh])
  const visible = useMemo(() => items.filter((a) => a.expiresAt > now), [items, now])
  const add = useCallback(async () => {
    if (!supabase || busy) return
    const db = supabase
    const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = '.dxf,.dwg,.pdf,.zip'
    input.onchange = async () => {
      const files = [...(input.files ?? [])]
      if (!files.length) return
      setBusy(true); setMessage(null)
      try {
        const { data: { user }, error: authError } = await db.auth.getUser()
        if (authError || !user) throw new Error('Sessão expirada. Entre novamente.')
        for (const file of files) {
          const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`
          if (!allowed.has(ext)) { setMessage(`Formato inválido: ${file.name}. Use ${ATTACHMENT_FORMATS_TEXT}.`); continue }
          if (file.size > 100 * 1024 * 1024) { setMessage(`Arquivo grande demais: ${file.name} (limite de 100 MB).`); continue }
          const path = `${user.id}/${crypto.randomUUID()}${ext}`
          const { error: upError } = await db.storage.from('attachments').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
          if (upError) throw upError
          const { error: rowError } = await db.from('attachments').insert({ name: file.name, ext, size: file.size, storage_path: path, uploaded_by: user.id })
          if (rowError) throw rowError
        }
      } catch (e) { setMessage(`Não foi possível adicionar os anexos: ${e instanceof Error ? e.message : 'falha no servidor.'}`) }
      await refresh(); setBusy(false)
    }
    input.click()
  }, [busy, refresh])
  const download = useCallback(async (id: string) => {
    if (!supabase) return
    const db = supabase
    setMessage(null)
    const item = items.find((x) => x.id === id)
    if (!item || item.expiresAt <= Date.now()) { setMessage('Este arquivo expirou ou não está mais disponível.'); await refresh(); return }
    const { data, error } = await db.storage.from('attachments').createSignedUrl(item.storedName, 60)
    if (error || !data) { setMessage(`Não foi possível baixar o arquivo: ${error?.message ?? 'indisponível.'}`); return }
    const a = document.createElement('a'); a.href = data.signedUrl; a.download = item.name; a.rel = 'noreferrer'; a.click()
  }, [items, refresh])
  const remove = useCallback(async (id: string) => {
    if (!supabase) return
    const db = supabase
    setMessage(null)
    const item = items.find((x) => x.id === id)
    if (!item) return
    const { error } = await db.from('attachments').delete().eq('id', id)
    if (error) { setMessage(`Não foi possível remover: ${error.message}`); return }
    const { error: storageError } = await db.storage.from('attachments').remove([item.storedName])
    if (storageError) setMessage(`Registro removido; o arquivo será limpo pelo servidor. ${storageError.message}`)
    await refresh()
  }, [items, refresh])
  return { available: !!supabase, items: visible, now, busy, message, add, download, remove, refresh, clearMessage: () => setMessage(null) }
}

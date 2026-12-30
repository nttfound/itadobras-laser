import { useEffect, useRef, useState } from 'react'
import { Download, FileText, Paperclip, Plus, Trash2 } from 'lucide-react'
import { useAttachments } from '../../hooks/useAttachments'
import { useConfirmDelete } from '../modals/ConfirmDelete'
import { iconBtn, primaryBtn } from '../modals/Modal'
import { ATTACHMENT_FORMATS_TEXT, formatFileSize, remainingText, splitFileName } from '../../utils/attachments'

/** Botão fixo no topo esquerdo + painel com os anexos GLOBAIS (iguais para todos os usuários; expiram em 1 hora). */
export default function AttachmentsMenu({ userId, onRead }: { userId: string; onRead: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const confirming = useRef(false) // enquanto a confirmação de exclusão está aberta, o painel não fecha por baixo dela
  const confirmDelete = useConfirmDelete()
  const att = useAttachments(userId, onRead)

  useEffect(() => {
    if (!open) return
    void att.refresh()
    const close = (e: PointerEvent) => { if (!confirming.current && (!(e.target instanceof Node) || !ref.current?.contains(e.target))) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirming.current) setOpen(false) }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={ref} className="absolute left-3 top-3 z-30">
      <button
        onClick={() => setOpen((o) => !o)} aria-label="Anexos globais" aria-expanded={open} title="Anexos globais"
        className={`relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white shadow-node transition hover:bg-slate-50 ${open ? 'text-slate-800' : 'text-slate-500'}`}
      >
        <Paperclip size={18} />
        {att.items.length > 0 && (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#ff6d5a] px-1 text-[10px] font-semibold tabular-nums text-white">{att.items.length}</span>
        )}
      </button>

      {open && (
        <div className="pop absolute left-0 mt-2 w-[400px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-200 bg-white shadow-panel" role="dialog" aria-label="Anexos globais">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-slate-800">Anexos globais</h2>
              <p className="text-[11px] text-slate-400">Compartilhados com todos</p>
            </div>
            <button onClick={() => void att.add()} disabled={!att.available || att.busy} className={`${primaryBtn} shrink-0 whitespace-nowrap`}><Plus size={15} />Adicionar arquivos</button>
          </div>

          {!att.available && <p className="px-4 py-6 text-center text-xs text-slate-500">Os anexos só funcionam no aplicativo desktop.</p>}
          {att.available && att.items.length === 0 && (
            <p className="px-4 py-8 text-center text-xs text-slate-500">Nenhum arquivo anexado.<br />Adicione arquivos {ATTACHMENT_FORMATS_TEXT}.</p>
          )}

          {att.items.length > 0 && (
            <ul className="max-h-[320px] divide-y divide-slate-100 overflow-y-auto">
              {att.items.map((a) => {
                const { stem, ext } = splitFileName(a.name)
                return (
                  <li key={a.id} className="flex items-center gap-2.5 px-4 py-2.5" data-testid="attachment-item">
                    <FileText size={18} className="shrink-0 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-slate-700" title={a.name}>{stem}</span>
                        {ext && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px text-[10px] font-semibold text-slate-600">{ext}</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">{formatFileSize(a.size)} · expira em {remainingText(a.expiresAt, att.now)}</div>
                    </div>
                    <button className={iconBtn} title="Baixar arquivo" aria-label={`Baixar ${a.name}`} onClick={() => void att.download(a.id)}><Download size={16} /></button>
                    <button className={`${iconBtn} hover:!text-red-600`} title="Remover" aria-label={`Remover ${a.name}`}
                      onClick={async () => {
                        confirming.current = true
                        try {
                          if (await confirmDelete({ detail: `O arquivo "${a.name}" será removido para todos os usuários.` })) void att.remove(a.id)
                        } finally { confirming.current = false }
                      }}><Trash2 size={16} /></button>
                  </li>
                )
              })}
            </ul>
          )}

          {att.message && (
            <p role="alert" className="mx-4 mb-3 mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{att.message}</p>
          )}
          <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] leading-snug text-slate-400">
            Aceita {ATTACHMENT_FORMATS_TEXT}. Cada arquivo fica disponível por 1 hora e é excluído automaticamente.
          </p>
        </div>
      )}
    </div>
  )
}

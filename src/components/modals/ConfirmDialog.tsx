import { Trash2 } from 'lucide-react'
import Modal, { ghostBtn } from './Modal'

interface Props { title: string; message: string; detail?: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }

/** Visual do diálogo de confirmação. Não usar direto: use `useConfirmDelete()` (ConfirmDelete.tsx). */
export default function ConfirmDialog({ title, message, detail, confirmLabel, onConfirm, onCancel }: Props) {
  return (
    <Modal title={title} onClose={onCancel}>
      <div role="alertdialog" aria-label={title}>
        <p className="text-sm leading-relaxed text-slate-600" data-testid="confirm-message">{message}</p>
        {detail && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700" data-testid="confirm-detail">{detail}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button autoFocus type="button" onClick={onCancel} className={ghostBtn} data-testid="confirm-cancel">Cancelar</button>
          <button type="button" onClick={onConfirm} data-testid="confirm-ok"
            className="flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-[13px] font-semibold text-white transition hover:bg-red-700">
            <Trash2 size={14} />{confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Tag } from '../../types'
import { TAG_COLORS } from '../../utils/constants'
import Modal from './Modal'
import { useConfirmDelete } from './ConfirmDelete'

interface Props {
  tags: Tag[]
  usage: Record<string, number>
  onCreate: (name: string, color: string) => void
  onUpdate: (id: string, patch: Partial<Omit<Tag, 'id'>>) => void
  onDelete: (id: string) => void
  onClose: () => void
}

const input = 'h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 text-[13px] outline-none transition focus:border-slate-400'
const color = 'h-9 w-9 cursor-pointer rounded-lg border border-slate-200 bg-white p-1'

function TagRow({ tag, used, onUpdate, onDelete }: { tag: Tag; used: number; onUpdate: Props['onUpdate']; onDelete: () => void }) {
  const [name, setName] = useState(tag.name)
  const commit = () => (name.trim() && name.trim() !== tag.name ? onUpdate(tag.id, { name: name.trim() }) : setName(tag.name))
  return (
    <li className="flex items-center gap-2">
      <input type="color" className={color} value={tag.color} onChange={(e) => onUpdate(tag.id, { color: e.target.value })} aria-label="Cor da tag" />
      <input className={input} value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <span className="w-14 text-right text-[11px] text-slate-400">{used} {used === 1 ? 'uso' : 'usos'}</span>
      <button onClick={onDelete} title="Excluir tag" className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-500"><Trash2 size={15} /></button>
    </li>
  )
}

export default function TagModal({ tags, usage, onCreate, onUpdate, onDelete, onClose }: Props) {
  const confirmDelete = useConfirmDelete()
  const [name, setName] = useState('')
  const [c, setC] = useState(TAG_COLORS[tags.length % TAG_COLORS.length])
  const add = () => {
    if (!name.trim() || tags.some((t) => t.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) return
    onCreate(name.trim(), c)
    setName('')
    setC(TAG_COLORS[(tags.length + 1) % TAG_COLORS.length])
  }
  return (
    <Modal title="Gerenciar tags" onClose={onClose}>
      <ul className="space-y-2">
        {tags.map((t) => (
          <TagRow key={t.id} tag={t} used={usage[t.id] ?? 0} onUpdate={onUpdate}
            onDelete={async () => {
              const n = usage[t.id] ?? 0
              const detail = n > 0 ? `Esta tag está em uso por ${n} item(ns) e será removida deles.` : undefined
              if (await confirmDelete({ detail })) onDelete(t.id)
            }} />
        ))}
        {tags.length === 0 && <li className="text-xs text-slate-400">Nenhuma tag criada.</li>}
      </ul>
      <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-4">
        <input type="color" className={color} value={c} onChange={(e) => setC(e.target.value)} aria-label="Cor da nova tag" />
        <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova tag" onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add} className="flex h-9 items-center gap-1 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white transition hover:bg-slate-700"><Plus size={14} /> Criar</button>
      </div>
    </Modal>
  )
}

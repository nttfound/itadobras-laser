import { useState } from 'react'
import { CalendarDays, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { CityRecord, Weekday } from '../../types'
import { WEEKDAYS, weekdaysText } from '../../utils/constants'
import { normalizeWeekdays } from '../../utils/cargo'
import { useConfirmDelete } from './ConfirmDelete'
import Modal, { ghostBtn, iconBtn, inputCls, primaryBtn } from './Modal'

interface Props {
  cities: CityRecord[]
  usage: Record<string, number> // clientes por cidade
  onCreate: (name: string, weekdays: Weekday[]) => string | null
  onUpdate: (id: string, name: string, weekdays: Weekday[]) => string | null
  onDelete: (id: string) => string | null
  onClose: () => void
}

export default function CitiesModal({ cities, usage, onCreate, onUpdate, onDelete, onClose }: Props) {
  const confirmDelete = useConfirmDelete()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<CityRecord | 'new' | null>(null)
  const [name, setName] = useState('')
  const [days, setDays] = useState<Weekday[]>([])
  const [error, setError] = useState('')

  const open = (c: CityRecord | 'new') => {
    setEditing(c); setError('')
    setName(c === 'new' ? '' : c.name); setDays(c === 'new' ? [] : c.weekdays)
  }
  const save = () => {
    const err = editing === 'new' ? onCreate(name, days) : editing ? onUpdate(editing.id, name, days) : null
    if (err) return setError(err)
    setEditing(null)
  }
  const toggleDay = (d: Weekday) => setDays((cur) => normalizeWeekdays(cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))
  const nq = q.trim().toLocaleLowerCase('pt-BR')
  const list = cities.filter((c) => !nq || c.name.toLocaleLowerCase('pt-BR').includes(nq) || weekdaysText(c.weekdays).toLocaleLowerCase('pt-BR').includes(nq))
    .sort((a, b) => a.weekdays[0] - b.weekdays[0] || a.name.localeCompare(b.name, 'pt-BR'))

  return (
    <Modal title="Gerenciar cidades" onClose={onClose} wide>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-3 text-slate-400" />
          <input className={`${inputCls} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar cidades ou dias" />
        </div>
        <button className={primaryBtn} onClick={() => open('new')}><Plus size={15} /> Nova cidade</button>
      </div>

      {editing && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="grid grid-cols-[1fr_1.6fr] gap-2">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Nome da cidade *</span>
              <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
            <div><span className="mb-1 block text-xs font-medium text-slate-600">Dias de carga * (um ou mais)</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias de carga">
                {WEEKDAYS.map((w) => {
                  const on = days.includes(w.value)
                  return (
                    <button key={w.value} type="button" aria-pressed={on} data-day={w.value} onClick={() => toggleDay(w.value)}
                      className={`h-10 rounded-lg border px-2.5 text-[12px] font-medium transition ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'}`}>
                      {w.label.replace('-feira', '')}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button className={ghostBtn} onClick={() => setEditing(null)}>Cancelar</button>
            <button className={primaryBtn} onClick={save}>{editing === 'new' ? 'Criar cidade' : 'Salvar'}</button>
          </div>
        </div>
      )}

      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
        <div className="grid grid-cols-[1fr_200px_80px_80px] bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <span>Cidade</span><span>Dias de carga</span><span className="text-right">Clientes</span><span />
        </div>
        <ul className="divide-y divide-slate-100">
          {list.map((c) => {
            const n = usage[c.id] ?? 0
            return (
              <li key={c.id} className="grid grid-cols-[1fr_200px_80px_80px] items-center px-3 py-2">
                <span className="truncate text-sm font-medium text-slate-800">{c.name}</span>
                <span className="flex items-center gap-1.5 text-xs text-slate-600"><CalendarDays size={13} />{weekdaysText(c.weekdays)}</span>
                <span className="text-right text-xs text-slate-400">{n}</span>
                <span className="flex justify-end">
                  <button className={iconBtn} title="Editar" onClick={() => open(c)}><Pencil size={15} /></button>
                  <button className={`${iconBtn} hover:!bg-red-50 hover:!text-red-500`} title={n ? 'Há clientes vinculados' : 'Excluir'} disabled={n > 0}
                    onClick={async () => { if (!(await confirmDelete())) return; const err = onDelete(c.id); setError(err ?? '') }}><Trash2 size={15} /></button>
                </span>
              </li>
            )
          })}
          {list.length === 0 && <li className="px-3 py-6 text-center text-xs text-slate-400">Nenhuma cidade encontrada.</li>}
        </ul>
      </div>
    </Modal>
  )
}

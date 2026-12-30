import { useState } from 'react'
import { MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { CityRecord, Client } from '../../types'
import { useConfirmDelete } from './ConfirmDelete'
import Modal, { ghostBtn, iconBtn, inputCls, primaryBtn } from './Modal'

interface Props {
  clients: Client[]
  cities: CityRecord[]
  usage: Record<string, number>
  canDeleteOrders: boolean
  onCreate: (name: string, cityId: string) => string | null
  onUpdate: (id: string, name: string, cityId: string) => string | null
  onDelete: (id: string) => void
  onClose: () => void
}

export default function ClientsModal({ clients, cities, usage, canDeleteOrders, onCreate, onUpdate, onDelete, onClose }: Props) {
  const confirmDelete = useConfirmDelete()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Client | 'new' | null>(null)
  const [name, setName] = useState('')
  const [cityId, setCityId] = useState('')
  const [error, setError] = useState('')
  const cityName = (id: string) => cities.find((c) => c.id === id)?.name ?? '—'

  const open = (c: Client | 'new') => {
    setEditing(c); setError('')
    setName(c === 'new' ? '' : c.name); setCityId(c === 'new' ? '' : c.cityId)
  }
  const save = () => {
    const err = editing === 'new' ? onCreate(name, cityId) : editing ? onUpdate(editing.id, name, cityId) : null
    if (err) return setError(err)
    setEditing(null)
  }
  const remove = async (c: Client) => {
    const n = usage[c.id] ?? 0
    const detail = n > 0 ? `Este cliente possui ${n} item(ns) no canvas, que também serão removidos.` : undefined
    if (await confirmDelete({ detail })) onDelete(c.id)
  }
  const nq = q.trim().toLocaleLowerCase('pt-BR')
  const list = clients
    .filter((c) => !nq || c.name.toLocaleLowerCase('pt-BR').includes(nq) || cityName(c.cityId).toLocaleLowerCase('pt-BR').includes(nq))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

  return (
    <Modal title="Gerenciar clientes" onClose={onClose} wide>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-3 text-slate-400" />
          <input className={`${inputCls} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar clientes ou cidades" />
        </div>
        <button className={primaryBtn} onClick={() => open('new')}><Plus size={15} /> Novo cliente</button>
      </div>

      {editing && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Nome do cliente *</span>
              <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Cidade *</span>
              <select className={inputCls} value={cityId} onChange={(e) => setCityId(e.target.value)}>
                <option value="">Selecione…</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
          </div>
          {cities.length === 0 && <p className="mt-2 text-xs text-amber-600">Cadastre uma cidade primeiro (menu do usuário → Gerenciar Cidades).</p>}
          {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button className={ghostBtn} onClick={() => setEditing(null)}>Cancelar</button>
            <button className={primaryBtn} onClick={save}>{editing === 'new' ? 'Criar cliente' : 'Salvar'}</button>
          </div>
        </div>
      )}

      <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{c.name}</span>
            <span className="flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} />{cityName(c.cityId)}</span>
            <span className="w-16 text-right text-[11px] text-slate-400">{usage[c.id] ?? 0} no canvas</span>
            <button className={iconBtn} title="Editar" onClick={() => open(c)}><Pencil size={15} /></button>
            <button className={`${iconBtn} hover:!bg-red-50 hover:!text-red-500 disabled:opacity-40 disabled:hover:!bg-transparent`} title={(usage[c.id] ?? 0) > 0 && !canDeleteOrders ? 'Excluir este cliente também exclui pedidos' : 'Excluir'} disabled={(usage[c.id] ?? 0) > 0 && !canDeleteOrders} onClick={() => remove(c)}><Trash2 size={15} /></button>
          </li>
        ))}
        {list.length === 0 && <li className="px-3 py-6 text-center text-xs text-slate-400">Nenhum cliente encontrado.</li>}
      </ul>
    </Modal>
  )
}

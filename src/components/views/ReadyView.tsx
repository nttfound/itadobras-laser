import { useMemo, useState } from 'react'
import { Clock, Cog, MoreHorizontal, PackageCheck, Search } from 'lucide-react'
import type { Person, ProductionStatus, Tag } from '../../types'
import { cityColorOf, cityIdOf, normalizeName } from '../../services/relationshipService'
import { inputCls } from '../modals/Modal'
import ContextMenu from '../menus/ContextMenu'
import ItemBody from './ItemRow'

interface Props { people: Person[]; tags: Tag[]; canChangeStatus: boolean; onSetStatus: (id: string, s: ProductionStatus) => void }

/** Aba Pronto: itens finalizados (somente status "pronto"), com busca, filtro por cidade e reabertura. */
export default function ReadyView({ people, tags, canChangeStatus, onSetStatus }: Props) {
  const [q, setQ] = useState('')
  const [city, setCity] = useState('')
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const ready = useMemo(() => people.filter((p) => p.status === 'pronto'), [people])
  const cityNames = useMemo(() => [...new Set(ready.map((p) => p.city))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [ready])
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags])

  const nq = normalizeName(q)
  const list = ready
    .filter((p) => !city || normalizeName(p.city) === normalizeName(city))
    .filter((p) => {
      if (!nq) return true
      const hay = [p.name, p.city, p.notes ?? '', ...p.tagIds.map((id) => tagMap.get(id)?.name ?? '')].map(normalizeName).join(' ')
      return hay.includes(nq)
    })
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))

  return (
    <div className="relative mx-auto flex h-full max-w-6xl flex-col px-6 pb-8 pt-20">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[15px] font-semibold text-slate-100"><PackageCheck size={18} className="text-emerald-500" />Itens prontos <span className="text-xs font-normal text-slate-500">({list.length}{list.length !== ready.length ? ` de ${ready.length}` : ''})</span></h2>
        <div className="relative ml-auto w-72 shrink-0">
          <Search size={15} className="absolute left-3 top-3 text-slate-400" />
          <input className={`${inputCls} bg-white pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar cliente, tag ou observação" />
        </div>
        <select className={`${inputCls} bg-white`} style={{ width: 190, flexShrink: 0 }} value={city} onChange={(e) => setCity(e.target.value)} aria-label="Filtrar por cidade">
          <option value="">Todas as cidades</option>
          {cityNames.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {list.length === 0 ? (
          <div className="grid h-60 place-items-center text-center text-sm text-slate-500">
            {ready.length === 0 ? 'Nenhum item pronto ainda. Use "Pronto" no menu do card (botão direito) para finalizar um item.' : 'Nenhum item encontrado com esse filtro.'}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3">
            {list.map((p) => {
              const color = cityColorOf(cityIdOf(p.city))
              return (
                <div key={p.id} data-testid="ready-card" className="relative rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-node"
                  onContextMenu={(e) => { e.preventDefault(); if (canChangeStatus) setMenu({ x: e.clientX, y: e.clientY, id: p.id }) }}>
                  <ItemBody person={p} tags={p.tagIds.map((id) => tagMap.get(id)).filter(Boolean) as Tag[]} color={color} showCity />
                  {canChangeStatus && (
                    <button aria-label="Reabrir item" title="Reabrir item" data-testid="reopen-menu"
                      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, id: p.id }) }}
                      className="absolute bottom-2 right-2 rounded-lg p-1 text-slate-300 transition hover:bg-slate-100 hover:text-slate-600"><MoreHorizontal size={16} /></button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
      {menu && canChangeStatus && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
          { label: 'Reabrir como Pendente', icon: <Clock size={15} />, onClick: () => onSetStatus(menu.id, 'pendente') },
          { label: 'Reabrir como Produzindo', icon: <Cog size={15} />, onClick: () => onSetStatus(menu.id, 'produzindo') }
        ]} />
      )}
    </div>
  )
}

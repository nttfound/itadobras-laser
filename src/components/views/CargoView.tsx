import { useMemo } from 'react'
import { Truck } from 'lucide-react'
import type { CityRecord, Person, Tag, Weekday } from '../../types'
import { cityColorOf, cityIdOf, normalizeName } from '../../services/relationshipService'
import { weekdayLabel, weekdaysText } from '../../utils/constants'
import { citiesOnCargo } from '../../utils/cargo'
import { isOpen } from '../../utils/status'
import ItemBody from './ItemRow'

interface Props { people: Person[]; tags: Tag[]; cities: CityRecord[]; weekday: Weekday }

/** Aba Carga: itens em aberto das cidades cuja carga é a vigente (dia vem do cadastro da cidade). */
export default function CargoView({ people, tags, cities, weekday }: Props) {
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags])
  const groups = useMemo(
    () => citiesOnCargo(cities, weekday).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map((c) => ({ city: c, items: people.filter((p) => isOpen(p) && normalizeName(p.city) === normalizeName(c.name)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) })),
    [people, cities, weekday]
  )

  return (
    <div className="relative mx-auto flex h-full max-w-6xl flex-col px-6 pb-8 pt-20">
      <div className="mb-4 flex items-center gap-3 rounded-2xl border border-[#ff6d5a]/40 bg-white px-4 py-3 shadow-node" data-testid="cargo-header">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#ff6d5a] text-white"><Truck size={20} /></div>
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold tracking-wider text-[#ff6d5a]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff6d5a]" />CARGA ATIVA</div>
          <div className="text-[15px] font-semibold text-slate-800">{weekdayLabel(weekday)}{groups.length > 0 && <span className="font-normal text-slate-500"> · {groups.map((g) => g.city.name).join(', ')}</span>}</div>
        </div>
        <div className="ml-auto text-right text-[11px] text-slate-400">A carga muda todos os dias às 11:00<br />(horário de São Paulo) e atualiza sozinha.</div>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
        {groups.length === 0 && (
          <div className="grid h-52 place-items-center text-center text-sm text-slate-500">Nenhuma cidade está cadastrada para {weekdayLabel(weekday)}.<br />Defina o dia em Gerenciar Cidades.</div>
        )}
        {groups.map(({ city, items }) => {
          const color = cityColorOf(cityIdOf(city.name))
          return (
            <section key={city.id} data-testid="cargo-group">
              <div className="mb-2 flex items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ background: color }} />
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-100">{city.name}</h3>
                <span className="text-xs text-slate-500">Carga: {weekdaysText(city.weekdays)} · {items.length} {items.length === 1 ? 'item' : 'itens'}</span>
              </div>
              {items.length === 0 ? <p className="rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">Nenhum item em aberto nesta cidade.</p> : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3">
                  {items.map((p) => (
                    <div key={p.id} data-testid="cargo-item" className="rounded-xl border bg-white px-3.5 py-3 shadow-node" style={{ borderColor: p.status === 'produzindo' ? '#f59e0b' : '#e2e8f0' }}>
                      <ItemBody person={p} tags={p.tagIds.map((id) => tagMap.get(id)).filter(Boolean) as Tag[]} color={color} showCity={false} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}

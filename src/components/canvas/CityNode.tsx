import { memo } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { Building2 } from 'lucide-react'
import type { CityNodeData } from '../../types'
import NodeHandles from './NodeHandles'

function CityNode({ data, selected }: NodeProps<Node<CityNodeData, 'city'>>) {
  const { city, cargo } = data
  // O grafo do canvas só contém itens em aberto (Pendente/Produzindo); Prontos nunca entram nesta contagem.
  const n = city.personIds.length
  return (
    <div
      className="relative w-[210px] rounded-2xl border-2 px-4 py-3 shadow-node transition-[filter,box-shadow] duration-300"
      style={{
        borderColor: city.color,
        background: `linear-gradient(${city.color}14, ${city.color}14), #fff`,
        filter: cargo === 'dim' ? 'brightness(.68) saturate(.85)' : undefined, // opaco: não deixa o fundo escuro vazar
        boxShadow: cargo === 'active'
          ? `0 0 0 4px ${city.color}40, 0 0 26px ${city.color}80`
          : selected ? `0 0 0 4px ${city.color}33` : undefined
      }}
    >
      {cargo === 'active' && (
        <span className="absolute -top-3 left-3 flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white shadow-node">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: city.color }} />
          CARGA ATIVA
        </span>
      )}
      <NodeHandles />
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: city.color }}>
          <Building2 size={20} />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold uppercase tracking-wide text-slate-900">{city.name}</div>
          <div className="whitespace-nowrap text-[11px] text-slate-600">Número de Pedidos: <span className="font-semibold text-slate-800">{n}</span></div>
        </div>
      </div>
      <div className="mt-2.5 flex items-center gap-1">
        {Array.from({ length: Math.min(n, 8) }).map((_, i) => (
          <span key={i} className="h-1.5 flex-1 rounded-full" style={{ background: city.color, opacity: 0.35 + 0.65 * ((i + 1) / Math.min(n, 8)) }} />
        ))}
      </div>
    </div>
  )
}
export default memo(CityNode)

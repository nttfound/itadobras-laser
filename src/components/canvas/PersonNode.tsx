import { memo } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { CalendarDays, Cog, MapPin, User } from 'lucide-react'
import type { PersonNodeData } from '../../types'
import NodeHandles from './NodeHandles'
import TagChip from '../TagChip'
import CardImage from './CardImage'
import { imageSources } from '../../services/imageService'

const formatDate = (ms: number) => new Date(ms).toLocaleDateString('pt-BR') // DD/MM/AAAA

function PersonNode({ data, selected }: NodeProps<Node<PersonNodeData, 'person'>>) {
  const { person, tags, color } = data
  const img = imageSources(person)
  const shown = tags.slice(0, 3)
  const producing = person.status === 'produzindo'
  return (
    <div
      className="w-[220px] rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-node transition-shadow"
      style={
        selected ? { borderColor: color, boxShadow: `0 0 0 3px ${color}33, 0 6px 18px rgba(15,23,42,.10)` }
          : producing ? { borderColor: '#f59e0b', boxShadow: '0 0 0 3px #f59e0b26, 0 6px 18px rgba(245,158,11,.14)' } : undefined
      }
    >
      <NodeHandles />
      <div className="flex items-center gap-2.5">
        {img ? (
          <CardImage thumb={img.thumb} full={img.full} color={color} />
        ) : (
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `${color}1a`, color }}>
            <User size={16} />
          </div>
        )}
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold uppercase tracking-wide text-slate-800">{person.name}</div>
          <div className="flex items-center gap-1 text-xs text-slate-500"><MapPin size={11} /><span className="truncate">{person.city}</span></div>
        </div>
      </div>
      <div className="mt-2.5 flex min-h-[20px] flex-wrap gap-1">
        {producing && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold leading-4 tracking-wide text-white">
            <Cog size={10} />PRODUZINDO
          </span>
        )}
        {shown.map((t) => <TagChip key={t.id} tag={t} />)}
        {tags.length > shown.length && <span className="text-[11px] text-slate-400">+{tags.length - shown.length}</span>}
        {tags.length === 0 && !producing && <span className="text-[11px] text-slate-300">Sem tags</span>}
      </div>
      {person.notes && (
        <p className="mt-2 line-clamp-3 whitespace-pre-line break-words text-[11px] leading-snug text-slate-500" title={person.notes}>
          <span className="font-medium text-slate-600">Observação: </span>{person.notes}
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-400">
        <CalendarDays size={11} style={{ color }} />
        {person.createdAt ? `Criado em: ${formatDate(person.createdAt)}` : 'Criado em: —'}
      </div>
    </div>
  )
}
export default memo(PersonNode)

import { CalendarDays, CheckCircle2, MapPin, User } from 'lucide-react'
import type { Person, Tag } from '../../types'
import CardImage from '../canvas/CardImage'
import { imageSources } from '../../services/imageService'
import TagChip from '../TagChip'
import StatusBadge from './StatusBadge'
import { statusOf } from '../../utils/status'
import { formatDateTimeSP } from '../../utils/format'

export const formatDate = (ms: number) => new Date(ms).toLocaleDateString('pt-BR') // DD/MM/AAAA

/** Conteúdo comum dos itens nas abas Pronto e Carga (mesma linguagem visual dos cards do canvas). */
export default function ItemBody({ person, tags, color, showCity }: { person: Person; tags: Tag[]; color: string; showCity: boolean }) {
  const img = imageSources(person)
  return (
    <>
      <div className="flex items-center gap-2.5">
        {img ? <CardImage thumb={img.thumb} full={img.full} color={color} /> : (
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `${color}1a`, color }}><User size={16} /></div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold uppercase tracking-wide text-slate-800">{person.name}</div>
          {showCity && <div className="flex items-center gap-1 text-xs text-slate-500"><MapPin size={11} /><span className="truncate">{person.city}</span></div>}
        </div>
        <StatusBadge status={statusOf(person)} />
      </div>
      <div className="mt-2.5 flex min-h-[20px] flex-wrap gap-1">
        {tags.map((t) => <TagChip key={t.id} tag={t} />)}
        {tags.length === 0 && <span className="text-[11px] text-slate-300">Sem tags</span>}
      </div>
      {person.notes && (
        <p className="mt-2 break-words whitespace-pre-line text-[11px] leading-snug text-slate-500">
          <span className="font-medium text-slate-600">Observação: </span>{person.notes}
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-400">
        <CalendarDays size={11} style={{ color }} />
        {person.createdAt ? `Criado em: ${formatDate(person.createdAt)}` : 'Criado em: —'}
      </div>
      {statusOf(person) === 'pronto' && person.finishedAt && (
        <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-600" data-testid="finished-at">
          <CheckCircle2 size={11} />Finalizado em: {formatDateTimeSP(person.finishedAt)}
        </div>
      )}
    </>
  )
}

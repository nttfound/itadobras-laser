import { Check, Cog, Clock } from 'lucide-react'
import type { ProductionStatus } from '../../types'
import { STATUS_META } from '../../utils/status'

const ICON = { pendente: Clock, produzindo: Cog, pronto: Check } as const

export default function StatusBadge({ status }: { status: ProductionStatus }) {
  const { label, color } = STATUS_META[status]
  const Icon = ICON[status]
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${color}1f`, color, boxShadow: `inset 0 0 0 1px ${color}44` }}>
      <Icon size={11} />{label}
    </span>
  )
}

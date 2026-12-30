import type { Person, ProductionStatus } from '../types'

export const statusOf = (p: Person): ProductionStatus => p.status ?? 'pendente'
/** Itens "Pronto" saem do canvas/carga (continuam salvos e aparecem na aba Pronto). */
export const isOpen = (p: Person) => statusOf(p) !== 'pronto'

export const STATUS_META: Record<ProductionStatus, { label: string; color: string }> = {
  pendente: { label: 'Pendente', color: '#64748b' },
  produzindo: { label: 'Produzindo', color: '#f59e0b' },
  pronto: { label: 'Pronto', color: '#10b981' }
}

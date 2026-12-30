import type { Tag } from '../types'

export default function TagChip({ tag, onClick, active = true }: { tag: Tag; onClick?: () => void; active?: boolean }) {
  const Comp = onClick ? 'button' : 'span'
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 transition"
      style={{
        background: active ? `${tag.color}1f` : '#f1f5f9',
        color: active ? tag.color : '#64748b',
        boxShadow: `inset 0 0 0 1px ${active ? tag.color + '55' : '#e2e8f0'}`
      }}
    >
      {tag.name}
    </Comp>
  )
}

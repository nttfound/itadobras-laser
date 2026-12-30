import { useEffect, type ReactNode } from 'react'

export type MenuItem = { label: string; icon: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean } | { separator: true }

export default function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  useEffect(() => {
    const close = () => onClose()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    window.addEventListener('wheel', close, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
      window.removeEventListener('wheel', close)
    }
  }, [onClose])

  const left = Math.min(x, window.innerWidth - 240)
  const top = Math.min(y, window.innerHeight - items.length * 36 - 10)
  return (
    <div
      className="pop fixed z-50 w-56 rounded-xl border border-slate-200 bg-white p-1 shadow-panel"
      style={{ left, top }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) =>
        'separator' in it ? (
          <div key={`sep-${i}`} className="my-1 h-px bg-slate-100" />
        ) : (
          <button
            key={it.label}
            disabled={it.disabled}
            onClick={() => { it.onClick(); onClose() }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent ${it.danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700'}`}
          >
            <span className="opacity-70">{it.icon}</span>{it.label}
          </button>
        )
      )}
    </div>
  )
}

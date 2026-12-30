import { CheckCircle2, LayoutDashboard, Truck } from 'lucide-react'

export type TabId = 'principal' | 'pronto' | 'carga'

const TABS = [
  { id: 'principal', label: 'Principal', icon: LayoutDashboard },
  { id: 'pronto', label: 'Pronto', icon: CheckCircle2 },
  { id: 'carga', label: 'Carga', icon: Truck }
] as const

export default function TabBar({ tab, onChange, readyCount, cargoActive }: { tab: TabId; onChange: (t: TabId) => void; readyCount: number; cargoActive: boolean }) {
  return (
    <div role="tablist" className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-node backdrop-blur">
      {TABS.map(({ id, label, icon: Icon }) => {
        const on = tab === id
        return (
          <button
            key={id} role="tab" aria-selected={on} onClick={() => onChange(id)}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium transition ${on ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}
          >
            <Icon size={14} />
            {label}
            {id === 'pronto' && readyCount > 0 && (
              <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${on ? 'bg-white/20' : 'bg-emerald-100 text-emerald-700'}`}>{readyCount}</span>
            )}
            {id === 'carga' && cargoActive && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff6d5a]" />}
          </button>
        )
      })}
    </div>
  )
}

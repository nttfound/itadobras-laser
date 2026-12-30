import { useEffect, useRef, useState } from 'react'
import { ChevronDown, LogOut, MapPinned, ShieldCheck, UserCircle2, UserCog, Users } from 'lucide-react'

export type AdminAction = 'clients' | 'cities' | 'users' | 'permissions'

export default function UserMenu({ name, isAdmin, canManageClients, canManageCities, onAdmin, onLogout }: { name: string; isAdmin: boolean; canManageClients: boolean; canManageCities: boolean; onAdmin: (a: AdminAction) => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc) }
  }, [open])

  const items = [
    ...(canManageClients ? [{ label: 'Gerenciar Clientes', icon: <Users size={16} />, run: () => onAdmin('clients') }] : []),
    ...(canManageCities ? [{ label: 'Gerenciar Cidades', icon: <MapPinned size={16} />, run: () => onAdmin('cities') }] : []),
    // Só o administrador vê e abre o gerenciamento de usuários e de permissões.
    ...(isAdmin ? [{ label: 'Gerenciar Usuários', icon: <UserCog size={16} />, run: () => onAdmin('users') }, { label: 'Gerenciar Permissões', icon: <ShieldCheck size={16} />, run: () => onAdmin('permissions') }] : [])
  ]

  return (
    <div ref={ref} className="absolute right-3 top-3 z-30">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white pl-2 pr-3 text-[13px] font-medium text-slate-700 shadow-node transition hover:bg-slate-50"
      >
        <UserCircle2 size={22} className="text-slate-400" />
        <span className="max-w-[180px] truncate">{name}</span>
        <ChevronDown size={15} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="pop absolute right-0 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1 shadow-panel">
          {items.map((it) => (
            <button key={it.label} onClick={() => { setOpen(false); it.run() }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-slate-700 transition hover:bg-slate-100">
              <span className="text-slate-400">{it.icon}</span>{it.label}
            </button>
          ))}
          <div className="my-1 h-px bg-slate-100" />
          <button onClick={() => { setOpen(false); onLogout() }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-red-600 transition hover:bg-red-50">
            <LogOut size={16} />Sair
          </button>
        </div>
      )}
    </div>
  )
}

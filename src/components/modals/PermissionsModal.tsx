import { useState } from 'react'
import { ArrowLeft, Check, Lock, ShieldCheck, UserCircle2, X } from 'lucide-react'
import type { AppUser, Permission } from '../../types'
import { PERMISSIONS, roleLabel, userCan } from '../../utils/permissions'
import Modal, { ghostBtn } from './Modal'

interface Props {
  users: AppUser[]
  currentId: string
  onSetPermission: (userId: string, permission: Permission, value: boolean) => Promise<string | null>
  onClose: () => void
}

function Switch({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-emerald-500' : 'bg-slate-300'} ${disabled ? 'opacity-60' : ''}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  )
}

/** Indicador compacto de uma permissão (ativada/desativada) na lista de usuários. */
function Indicator({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${on ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
      {on ? <Check size={11} /> : <X size={11} />}{label}
    </span>
  )
}

export default function PermissionsModal({ users, currentId, onSetPermission, onClose }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const editing = users.find((u) => u.id === editingId) ?? null

  if (editing) {
    const locked = editing.role === 'admin'
    return (
      <Modal title="Permissões do usuário" onClose={onClose} wide>
        <button className={`${ghostBtn} -ml-2 mb-3`} onClick={() => { setEditingId(null); setError('') }}><ArrowLeft size={15} /> Voltar</button>
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <UserCircle2 size={28} className="text-slate-400" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-slate-800">Usuário: {editing.name}</div>
            <div className="text-xs text-slate-500">@{editing.username} · {roleLabel(editing)}</div>
          </div>
        </div>
        {locked && (
          <p className="mb-3 flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-500">
            <Lock size={13} /> Administrador principal: acesso total ao sistema, sem possibilidade de alteração.
          </p>
        )}
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {PERMISSIONS.map((perm) => {
            const on = userCan(editing, perm.id)
            return (
              <li key={perm.id} className="flex items-center gap-3 px-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-800">{perm.label}</div>
                  <div className="text-xs text-slate-500">{perm.description}</div>
                </div>
                <Switch on={on} disabled={locked} label={perm.label} onChange={(v) => { void onSetPermission(editing.id, perm.id, v).then((e) => setError(e ?? '')) }} />
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-[11px] text-slate-400">As alterações são aplicadas e salvas imediatamente.</p>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
      </Modal>
    )
  }

  return (
    <Modal title="Gerenciar permissões" onClose={onClose} wide>
      <p className="mb-3 text-xs text-slate-500">Escolha o que cada usuário pode ver e executar. Usuários novos começam sem permissões.</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {users.map((u) => (
          <li key={u.id} data-testid="perm-user" className="flex items-center gap-3 px-3 py-2.5">
            <UserCircle2 size={24} className="shrink-0 text-slate-400" />
            <div className="min-w-[11rem] flex-1">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-800"><span className="truncate">{u.name}</span>{u.id === currentId && <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-normal text-slate-500">você</span>}</div>
              <div className="truncate text-xs text-slate-500">@{u.username}</div>
            </div>
            <span className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${u.role === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {u.role === 'admin' && <ShieldCheck size={11} />}{roleLabel(u)}
            </span>
            <div className="flex flex-wrap justify-end gap-1.5">{PERMISSIONS.map((p) => <Indicator key={p.id} on={userCan(u, p.id)} label={p.label} />)}</div>
            <button onClick={() => setEditingId(u.id)} className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-[12px] text-slate-600 transition hover:bg-slate-50">
              {u.role === 'admin' ? 'Ver' : 'Editar permissões'}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

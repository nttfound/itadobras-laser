import { useState } from 'react'
import { Copy, Dices, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, UserCircle2 } from 'lucide-react'
import type { AppUser } from '../../types'
import type { UserInput } from '../../hooks/useAuth'
import { generatePassword } from '../../utils/password'
import { useConfirmDelete } from './ConfirmDelete'
import Modal, { ghostBtn, iconBtn, inputCls, primaryBtn } from './Modal'

interface Props {
  users: AppUser[]
  currentId: string | null
  onCreate: (i: UserInput) => Promise<string | null>
  onUpdate: (id: string, i: UserInput) => Promise<string | null>
  onDelete: (id: string) => Promise<string | null>
  onClose: () => void
}

const copy = (text: string) => void navigator.clipboard?.writeText(text)

export default function UsersModal({ users, currentId, onCreate, onUpdate, onDelete, onClose }: Props) {
  const confirmDelete = useConfirmDelete()
  const [editing, setEditing] = useState<AppUser | 'new' | null>(null)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [reset, setReset] = useState<{ name: string; password: string } | null>(null)

  const open = (u: AppUser | 'new') => {
    setEditing(u); setError(''); setReset(null); setShow(u === 'new')
    setName(u === 'new' ? '' : u.name); setUsername(u === 'new' ? '' : u.username); setPassword(u === 'new' ? generatePassword() : '')
  }
  const save = async () => {
    const input = { name, username, ...(password ? { password } : {}) }
    const err = editing === 'new' ? await onCreate(input) : editing ? await onUpdate(editing.id, input) : null
    if (err) return setError(err)
    setEditing(null)
  }
  const resetPassword = async (u: AppUser) => {
    const pw = generatePassword()
    const err = await onUpdate(u.id, { name: u.name, username: u.username, password: pw })
    if (err) return setError(err)
    setReset({ name: u.name, password: pw })
  }

  return (
    <Modal title="Gerenciar usuários" onClose={onClose} wide>
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">{users.length} usuário(s) cadastrado(s)</p>
        <button className={primaryBtn} onClick={() => open('new')}><Plus size={15} /> Novo usuário</button>
      </div>

      {reset && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
          <span className="flex-1 text-emerald-800">Nova senha de <b>{reset.name}</b>: <code className="rounded bg-white px-1.5 py-0.5 font-mono">{reset.password}</code></span>
          <button className={iconBtn} title="Copiar" onClick={() => copy(reset.password)}><Copy size={15} /></button>
        </div>
      )}

      {editing && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Nome *</span>
              <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Nome de usuário *</span>
              <input className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="off" /></label>
          </div>
          <label className="mt-2 block"><span className="mb-1 block text-xs font-medium text-slate-600">Senha {editing === 'new' ? '*' : '(deixe vazia para manter)'}</span>
            <div className="flex gap-2">
              <input className={`${inputCls} font-mono`} type={show ? 'text' : 'password'} value={password} placeholder={editing === 'new' ? '' : 'Senha atual protegida'} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className={`${ghostBtn} border border-slate-200 bg-white`} onClick={() => setShow((v) => !v)} title={show ? 'Ocultar' : 'Mostrar'}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
              <button type="button" className={`${ghostBtn} border border-slate-200 bg-white`} onClick={() => { setPassword(generatePassword()); setShow(true) }}><Dices size={15} /> Gerar senha</button>
              <button type="button" className={`${ghostBtn} border border-slate-200 bg-white`} onClick={() => copy(password)} title="Copiar senha"><Copy size={15} /></button>
            </div>
          </label>
          {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button className={ghostBtn} onClick={() => setEditing(null)}>Cancelar</button>
            <button className={primaryBtn} onClick={save}>{editing === 'new' ? 'Criar usuário' : 'Salvar'}</button>
          </div>
        </div>
      )}
      {!editing && error && <p className="mt-2 text-xs text-red-500">{error}</p>}

      <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
        {users.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-3 py-2">
            <UserCircle2 size={22} className="text-slate-400" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-slate-800">{u.name}{u.id === currentId && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-normal text-slate-500">você</span>}</div>
              <div className="truncate text-xs text-slate-500">@{u.username}</div>
            </div>
            <button className={iconBtn} title="Redefinir senha" onClick={() => resetPassword(u)}><KeyRound size={15} /></button>
            <button className={iconBtn} title="Editar" onClick={() => open(u)}><Pencil size={15} /></button>
            <button className={`${iconBtn} hover:!bg-red-50 hover:!text-red-500`} title="Excluir" disabled={u.id === currentId}
              onClick={async () => { if (await confirmDelete()) setError((await onDelete(u.id)) ?? '') }}><Trash2 size={15} /></button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

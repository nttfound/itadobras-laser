import { useState } from 'react'
import { LogIn } from 'lucide-react'
import { inputCls, primaryBtn } from './modals/Modal'

export default function LoginScreen({ onLogin, serviceError }: { onLogin: (username: string, password: string) => Promise<boolean>; serviceError?: string | null }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    if (!(await onLogin(username, password))) setError(serviceError || 'Usuário ou senha inválidos.')
    setBusy(false)
  }
  return <div className="grid h-full w-full place-items-center bg-[var(--vcm-bg)]"><form onSubmit={submit} className="pop w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-7 shadow-panel">
    <div className="flex items-center gap-2.5"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#ff6d5a] text-sm font-bold text-white">IL</div><div><div className="text-[15px] font-semibold text-slate-800">ITADOBRAS LASER</div><div className="text-xs text-slate-400">Entre para continuar</div></div></div>
    <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Usuário</span><input required autoFocus className={inputCls} value={username} onChange={(e) => { setUsername(e.target.value); setError('') }} autoCapitalize="off" /></label>
    <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Senha</span><input required className={inputCls} type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} /></label>
    {(error || serviceError) && <p role="alert" className="text-xs text-red-600">{error || serviceError}</p>}
    <button type="submit" disabled={busy} className={`${primaryBtn} w-full justify-center disabled:opacity-60`}><LogIn size={15} /> {busy ? 'Conectando…' : 'Entrar'}</button>
  </form></div>
}

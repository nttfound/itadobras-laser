import { useState, type ReactNode } from 'react'
import { storageService } from '../../services/storageService'
import { userService } from '../../services/userService'
import { withRegistry } from '../../services/registryService'
import { ensurePositions } from '../../utils/graphUtils'
import { primaryBtn } from '../modals/Modal'

/** Lê (sem gravar) tudo o que o app usa. Retorna a descrição do problema, se houver. */
export function checkLocalData(): string | null {
  try {
    userService.loadUsers()
    const data = storageService.loadData()
    if (data) ensurePositions(withRegistry(data))
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Dados locais ilegíveis.'
  }
}

/** Com dados ilegíveis o app não é montado: assim nada é salvo, limpo ou trocado por dados de exemplo. */
export default function DataGuard({ children }: { children: ReactNode }) {
  const [problem] = useState(checkLocalData)
  if (!problem) return <>{children}</>
  return (
    <div className="grid h-full w-full place-items-center bg-slate-50 p-6">
      <div role="alert" className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-7 shadow-panel">
        <h1 className="text-[15px] font-semibold text-slate-800">Não foi possível abrir os dados</h1>
        <p className="text-sm text-slate-600">Nada foi apagado nem substituído. Não limpe os dados do aplicativo; procure o suporte e informe a mensagem abaixo.</p>
        <p className="break-words rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">{problem}</p>
        <button className={primaryBtn} onClick={() => window.location.reload()}>Tentar novamente</button>
      </div>
    </div>
  )
}

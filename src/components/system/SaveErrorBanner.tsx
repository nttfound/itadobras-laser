import { useSyncExternalStore } from 'react'
import { hasSaveError, retryFailedSaves, subscribeSaveStatus } from '../../services/safeStorage'
import { primaryBtn } from '../modals/Modal'

/** Aviso fixo enquanto houver algo que não pôde ser gravado neste computador. */
export default function SaveErrorBanner() {
  const failing = useSyncExternalStore(subscribeSaveStatus, hasSaveError)
  if (!failing) return null
  return (
    <div role="alert" className="fixed left-1/2 top-16 z-50 flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-[13px] text-red-700 shadow-panel">
      <span>Não foi possível salvar as últimas alterações neste computador. Não feche o aplicativo.</span>
      <button className={`${primaryBtn} shrink-0`} onClick={retryFailedSaves}>Tentar novamente</button>
    </div>
  )
}

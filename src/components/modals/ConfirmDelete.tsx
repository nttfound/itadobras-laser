import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import ConfirmDialog from './ConfirmDialog'

export const CONFIRM_DELETE_TITLE = 'Confirmar exclusão?'
export const CONFIRM_DELETE_MESSAGE = 'Tem certeza de que deseja excluir este registro? Essa ação não poderá ser desfeita.'

type Options = { /** Aviso extra (ex.: efeitos em cascata). */ detail?: string }
type Confirm = (options?: Options) => Promise<boolean>

const Ctx = createContext<Confirm>(() => Promise.resolve(false)) // sem provider: nunca confirma

/**
 * ÚNICO ponto de confirmação de exclusão do app. Todo módulo faz:
 *   const confirmDelete = useConfirmDelete()
 *   if (await confirmDelete()) executarExclusao()
 * Se já houver uma confirmação aberta, novos pedidos são recusados (evita duas exclusões empilhadas).
 */
export function ConfirmDeleteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ detail?: string; resolve: (ok: boolean) => void } | null>(null)
  const openRef = useRef(false)

  const confirm = useCallback<Confirm>((options) => new Promise<boolean>((resolve) => {
    if (openRef.current) return resolve(false)
    openRef.current = true
    setState({ detail: options?.detail, resolve })
  }), [])

  const close = (ok: boolean) => {
    state?.resolve(ok)
    openRef.current = false
    setState(null)
  }

  return (
    <Ctx.Provider value={confirm}>
      {children}
      {state && (
        <ConfirmDialog title={CONFIRM_DELETE_TITLE} message={CONFIRM_DELETE_MESSAGE} detail={state.detail} confirmLabel="Excluir"
          onCancel={() => close(false)} onConfirm={() => close(true)} />
      )}
    </Ctx.Provider>
  )
}

export const useConfirmDelete = () => useContext(Ctx)

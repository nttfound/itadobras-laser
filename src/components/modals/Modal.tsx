import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export const inputCls = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-slate-400 disabled:bg-slate-50 disabled:text-slate-500'
export const primaryBtn = 'flex h-9 items-center gap-1.5 rounded-lg bg-[#ff6d5a] px-4 text-[13px] font-semibold text-white transition hover:brightness-95 disabled:opacity-40'
export const ghostBtn = 'flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] text-slate-600 transition hover:bg-slate-100'
export const iconBtn = 'rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent'

const modalStack: symbol[] = []

export default function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  // Pilha de modais: ESC fecha só o do topo (ex.: o diálogo de confirmação sobre uma tela administrativa).
  const id = useRef(Symbol('modal'))
  useEffect(() => {
    const me = id.current
    modalStack.push(me)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && modalStack[modalStack.length - 1] === me) onClose() }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); modalStack.splice(modalStack.indexOf(me), 1) }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-slate-900/30 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className={`pop w-full ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-2xl border border-slate-200 bg-white shadow-panel`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-slate-800">{title}</h2>
          <button onClick={onClose} aria-label="Fechar" className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  )
}

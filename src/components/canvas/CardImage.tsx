import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { User, X } from 'lucide-react'

const CLOSE_MS = 180
const DRAG_TOLERANCE = 5 // px: acima disso o gesto é arrasto do card, não clique

function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const [visible, setVisible] = useState(false)
  const closing = useRef(false)

  const close = useCallback(() => {
    if (closing.current) return
    closing.current = true
    setVisible(false)
    window.setTimeout(onClose, CLOSE_MS)
  }, [onClose])

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close() }
      // Com a imagem aberta, Delete/Backspace não podem excluir o card selecionado por baixo.
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey, true) }
  }, [close])

  // Eventos de React atravessam portais: bloqueia para não selecionar/arrastar o card por baixo.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return createPortal(
    <div
      role="dialog" aria-modal="true" aria-label="Imagem ampliada"
      className="fixed inset-0 z-[70] grid place-items-center bg-slate-900/70 p-6 backdrop-blur-[2px]"
      style={{ opacity: visible ? 1 : 0, transition: `opacity ${CLOSE_MS}ms ease` }}
      onClick={(e) => { stop(e); close() }}
      onPointerDown={stop} onMouseDown={stop} onContextMenu={stop} onDoubleClick={stop}
    >
      <button
        onClick={(e) => { stop(e); close() }}
        aria-label="Fechar"
        className="absolute right-5 top-5 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
      >
        <X size={20} />
      </button>
      <img
        src={src} alt=""
        onClick={stop} draggable={false}
        className="block max-h-[88vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
        style={{ transform: visible ? 'scale(1)' : 'scale(.96)', transition: `transform ${CLOSE_MS}ms ease` }}
      />
    </div>,
    document.body
  )
}

/** Miniatura quadrada no card. Só um clique (sem arrastar) abre a imagem ampliada num lightbox. */
export default function CardImage({ thumb, full, color }: { thumb: string; full: string; color: string }) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const down = useRef<{ x: number; y: number } | null>(null)

  if (failed) {
    return <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `${color}1a`, color }}><User size={16} /></div>
  }
  return (
    <>
      <div
        data-testid="card-image"
        role="button" aria-label="Ampliar imagem"
        onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY } }} // não bloqueia: o arrasto do card segue normal
        onClick={(e) => {
          const d = down.current
          down.current = null
          if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > DRAG_TOLERANCE) return // foi arrasto
          e.stopPropagation()
          setOpen(true)
        }}
        className="h-8 w-8 shrink-0 cursor-zoom-in overflow-hidden rounded-lg bg-slate-100"
      >
        <img src={thumb} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      </div>
      {open && <Lightbox src={full} onClose={() => setOpen(false)} />}
    </>
  )
}

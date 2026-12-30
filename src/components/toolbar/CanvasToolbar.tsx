import type { ReactNode } from 'react'
import { useReactFlow, getNodesBounds } from '@xyflow/react'
import { Crosshair, Hand, Maximize, MousePointer2, Plus, Redo2, Tags, Undo2, Workflow } from 'lucide-react'
import type { Mode } from '../../types'

interface Props {
  mode: Mode
  setMode: (m: Mode) => void
  onAdd: () => void
  onTags: () => void
  /** Permissões do usuário: sem elas os botões nem são exibidos. */
  canAddPerson: boolean
  canManageTags: boolean
  onAutoArrange: () => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}

function Btn({ title, onClick, active, disabled, children }: { title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`grid h-9 w-9 place-items-center rounded-lg transition disabled:opacity-35 ${active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
    >
      {children}
    </button>
  )
}
const Sep = () => <span className="mx-1 h-5 w-px bg-slate-200" />

export default function CanvasToolbar({ mode, setMode, onAdd, onTags, canAddPerson, canManageTags, onAutoArrange, undo, redo, canUndo, canRedo }: Props) {
  const { fitView, getNodes, setCenter, getZoom } = useReactFlow()

  const center = () => {
    const ns = getNodes()
    if (!ns.length) return
    const b = getNodesBounds(ns)
    void setCenter(b.x + b.width / 2, b.y + b.height / 2, { zoom: getZoom(), duration: 400 })
  }

  return (
    <div className="absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-panel backdrop-blur">
      {canAddPerson && (
        <button onClick={onAdd} className="mr-1 flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#ff6d5a] px-3 text-[13px] font-semibold text-white transition hover:brightness-95">
          <Plus size={16} /> Adicionar pessoa
        </button>
      )}
      {canManageTags && <Btn title="Gerenciar tags" onClick={onTags}><Tags size={17} /></Btn>}
      {(canAddPerson || canManageTags) && <Sep />}
      <Btn title="Mover canvas (arraste em área vazia)" active={mode === 'pan'} onClick={() => setMode('pan')}><Hand size={17} /></Btn>
      <Btn title="Selecionar elementos (arraste para caixa de seleção)" active={mode === 'select'} onClick={() => setMode('select')}><MousePointer2 size={17} /></Btn>
      <Sep />
      <Btn title="Ajustar visualização a todos os elementos" onClick={() => void fitView({ padding: '15%', duration: 400 })}><Maximize size={17} /></Btn>
      <Btn title="Centralizar canvas" onClick={center}><Crosshair size={17} /></Btn>
      <Sep />
      <Btn title="Organizar automaticamente" onClick={onAutoArrange}><Workflow size={17} /></Btn>
      <Btn title="Desfazer (Ctrl+Z)" onClick={undo} disabled={!canUndo}><Undo2 size={17} /></Btn>
      <Btn title="Refazer (Ctrl+Y)" onClick={redo} disabled={!canRedo}><Redo2 size={17} /></Btn>
    </div>
  )
}

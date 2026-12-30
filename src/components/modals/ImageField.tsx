import { useRef, useState } from 'react'
import { ImagePlus, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import type { CloudImage } from '../../types'
import type { ProcessedImage } from '../../services/imageService'

export type ImageState =
  | { kind: 'existing'; thumb: string; full: string; cloud?: CloudImage; legacyId?: string }
  | { kind: 'new'; processed: ProcessedImage; previewUrl: string }
  | null

interface Props {
  image: ImageState; busy: boolean; error: string; onFile: (f: File) => void; onRemove: () => void
  /** 0–100 durante o envio para a nuvem; null fora do envio. */
  progress?: number | null
  /** Sem permissão: só visualização. */
  readOnly?: boolean
}

export default function ImageField({ image, busy, error, onFile, onRemove, progress = null, readOnly = false }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [broken, setBroken] = useState(false)

  const src = image?.kind === 'existing' ? image.thumb : image?.kind === 'new' ? image.previewUrl : ''
  const pick = () => input.current?.click()

  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-slate-600">Imagem (opcional)</span>
      <input ref={input} type="file" hidden accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) { setBroken(false); onFile(f) } e.target.value = '' }} />
      <div
        onDragOver={(e) => { e.preventDefault(); if (!readOnly) setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (readOnly) return; const f = e.dataTransfer.files?.[0]; if (f) { setBroken(false); onFile(f) } }}
        className={`rounded-xl border border-dashed p-3 transition ${over ? 'border-[#ff6d5a] bg-[#ff6d5a]/5' : 'border-slate-300 bg-slate-50'}`}
        data-testid="image-zone"
      >
        {image ? (
          <div className="flex items-center gap-3">
            <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
              {broken ? <span className="px-1 text-center text-[10px] text-slate-400">Imagem indisponível</span>
                : <img src={src} alt="Prévia" className="h-full w-full object-cover" onError={() => setBroken(true)} />}
            </div>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {!readOnly && <><button type="button" onClick={pick} className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[12px] text-slate-600 transition hover:bg-slate-50"><RefreshCw size={13} /> Substituir</button>
              <button type="button" onClick={onRemove} className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[12px] text-slate-600 transition hover:bg-red-50 hover:text-red-500"><Trash2 size={13} /> Remover</button>
              <span className="w-full text-[11px] text-slate-400">Também é possível colar outra imagem com Ctrl+V.</span></>}
              {readOnly && <span className="w-full text-[11px] text-slate-400">Você não tem permissão para alterar a imagem.</span>}
            </div>
          </div>
        ) : (
          <button type="button" onClick={pick} disabled={readOnly} className="flex w-full flex-col items-center gap-1 py-2 text-slate-500 disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? <Loader2 size={20} className="animate-spin" /> : <ImagePlus size={20} />}
            <span className="text-[13px] font-medium">Adicionar imagem</span>
            <span className="text-[11px] text-slate-400">{readOnly ? 'Você não tem permissão para alterar a imagem.' : 'Clique, arraste ou cole com Ctrl+V · JPG, PNG, WEBP'}</span>
          </button>
        )}
        {image && busy && <p className="mt-2 text-[11px] text-slate-400">Processando imagem…</p>}
        {progress !== null && (
          <div className="mt-2" role="status" aria-live="polite">
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-[#ff6d5a] transition-[width] duration-150" style={{ width: `${progress}%` }} data-testid="upload-bar" /></div>
            <p className="mt-1 text-[11px] text-slate-500" data-testid="upload-text">Enviando imagem… {progress}%</p>
          </div>
        )}
      </div>
      {error && <span className="mt-1 block text-xs text-red-500">{error}</span>}
    </div>
  )
}

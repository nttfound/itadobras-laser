import { useEffect, useRef } from 'react'

/**
 * Captura Ctrl+V com imagem. Texto continua colando normalmente em campos de texto:
 * só intercepta quando há imagem (e, dentro de um campo de texto, quando não há texto na área de transferência).
 */
export function useImagePaste(onImage: (blob: Blob) => void, enabled = true) {
  const cb = useRef(onImage)
  cb.current = onImage

  useEffect(() => {
    if (!enabled) return
    const handler = (e: ClipboardEvent) => {
      const dt = e.clipboardData
      const inText = !!(e.target as HTMLElement | null)?.closest?.('input, textarea')
      const hasText = !!dt && Array.from(dt.types).includes('text/plain')
      const file =
        Array.from(dt?.files ?? []).find((f) => f.type.startsWith('image/')) ??
        Array.from(dt?.items ?? []).find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile()

      if (file) {
        if (inText && hasText) return // texto vence em campos de texto
        e.preventDefault()
        cb.current(file)
        return
      }
      if (hasText) return // colagem de texto normal: não mexe
      // Nada utilizável no evento: pergunta ao Electron (formatos como bitmap do Windows).
      void window.vcm?.readClipboardImage().then((bytes) => {
        if (bytes) cb.current(new Blob([bytes as BlobPart], { type: 'image/png' }))
      })
    }
    window.addEventListener('paste', handler)
    return () => window.removeEventListener('paste', handler)
  }, [enabled])
}

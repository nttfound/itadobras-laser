/** Helpers de exibição dos anexos globais (puros, testáveis). */
export const ATTACHMENT_FORMATS_TEXT = 'DXF, DWG, PDF e ZIP'

/** Separa "projeto.final.pdf" em { stem: 'projeto.final', ext: 'PDF' }. */
export function splitFileName(name: string): { stem: string; ext: string } {
  const i = name.lastIndexOf('.')
  return i > 0 ? { stem: name.slice(0, i), ext: name.slice(i + 1).toUpperCase() } : { stem: name, ext: '' }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toLocaleString('pt-BR', { maximumFractionDigits: kb < 10 ? 1 : 0 })} KB`
  const mb = kb / 1024
  return `${mb.toLocaleString('pt-BR', { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`
}

/** Tempo restante até a exclusão automática. */
export function remainingText(expiresAt: number, now: number): string {
  const ms = expiresAt - now
  if (ms <= 0) return 'expirando'
  if (ms < 60_000) return 'menos de 1 min'
  return `${Math.ceil(ms / 60_000)} min`
}

import { describe, expect, it } from 'vitest'
import { formatFileSize, remainingText, splitFileName } from './attachments'

describe('exibição de anexos', () => {
  it('separa nome e extensão', () => {
    expect(splitFileName('planta.final.dwg')).toEqual({ stem: 'planta.final', ext: 'DWG' })
    expect(splitFileName('lote.ZIP')).toEqual({ stem: 'lote', ext: 'ZIP' })
    expect(splitFileName('semext')).toEqual({ stem: 'semext', ext: '' })
  })
  it('tamanhos legíveis', () => {
    expect(formatFileSize(512)).toBe('512 B'); expect(formatFileSize(2048)).toBe('2 KB'); expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB')
  })
  it('tempo restante', () => {
    expect(remainingText(60 * 60_000, 0)).toBe('60 min'); expect(remainingText(90_000, 0)).toBe('2 min')
    expect(remainingText(30_000, 0)).toBe('menos de 1 min'); expect(remainingText(0, 0)).toBe('expirando')
  })
})

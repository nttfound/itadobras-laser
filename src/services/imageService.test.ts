// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { cloudUrl, imageSources } from './imageService'
import type { CloudImage } from '../types'

const URL1 = 'https://res.cloudinary.com/dhinax1hg/image/upload/v1766000000/visual-connection-manager/pessoas/c1_abc.webp'
const img = { url: URL1 } as CloudImage
describe('URLs do Cloudinary', () => {
  it('miniatura: recorte quadrado pequeno, formato e qualidade automáticos (WebP/AVIF)', () => {
    expect(cloudUrl(URL1, 'thumb')).toBe('https://res.cloudinary.com/dhinax1hg/image/upload/c_fill,g_auto,w_96,h_96,f_auto,q_auto/v1766000000/visual-connection-manager/pessoas/c1_abc.webp')
  })
  it('ampliada: limite de 1600px, formato e qualidade automáticos', () => {
    expect(cloudUrl(URL1, 'full')).toContain('/image/upload/c_limit,w_1600,f_auto,q_auto/v1766000000/')
  })
  it('URLs de outros domínios ou inválidas passam sem alteração', () => {
    expect(cloudUrl('http://127.0.0.1:9/mock/image/upload/v1/x.webp', 'thumb')).toBe('http://127.0.0.1:9/mock/image/upload/v1/x.webp')
    expect(cloudUrl('não é url', 'full')).toBe('não é url')
  })
  it('fontes: nuvem primeiro, legado local depois, nenhuma = ícone padrão', () => {
    expect(imageSources({ image: img })?.thumb).toContain('c_fill')
    expect(imageSources({ imageId: 'a'.repeat(64) })?.full).toBe(`vcm-image://img/${'a'.repeat(64)}.webp`)
    expect(imageSources({ image: img, imageId: 'a'.repeat(64) })?.full).toContain('res.cloudinary.com') // migrada: usa a nuvem
    expect(imageSources({})).toBeNull()
  })
})

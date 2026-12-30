import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/** O app distribuído (renderer + Main) não pode conter credenciais do Cloudinary: elas existem só em /server. */
const SECRET_SHAPES = /apiSecret|api_secret|CLOUDINARY_URL|cloudinary:\/\/[^\s'"`]+@|VCM_APP_TOKEN|x-app-token|sb_secret_[A-Za-z0-9_-]{16,}/
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? files(p) : /\.(ts|tsx|html|css|json)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
  })
}
describe('nenhuma credencial no código distribuído com o app', () => {
  it('src/, electron/ e index.html não têm API Secret nem CLOUDINARY_URL', () => {
    const offenders = [...files('src'), ...files('electron'), 'index.html'].filter((f) => SECRET_SHAPES.test(fs.readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
  it('o instalador não inclui a pasta server nem arquivos .env', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
    const list: string[] = pkg.build.files
    expect(list.some((f) => /server|supabase|scripts|\.env/.test(f) && !f.startsWith('!'))).toBe(false)
    const ignore = fs.readFileSync('.gitignore', 'utf8')
    expect(ignore).toMatch(/^\.env$/m); expect(ignore).toMatch(/supabase\/functions\/\.env/)
  })
  it('nenhum arquivo do projeto contém chaves secretas do Supabase', () => {
    const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (['node_modules', 'dist', 'dist-electron', 'release', '.git'].includes(e.name) ? [] : e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]))
    const hits = all('.').filter((f) => /\.(ts|tsx|mjs|cjs|js|json|md|sql|toml|html|example)$/.test(f) && /sb_secret_(?!x+\b)[A-Za-z0-9_-]{16,}|service_role['"]?\s*[:=]\s*['"]eyJ/.test(fs.readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
  it('a imagem ainda tem a validação de tipo e tamanho antes de enviar', () => {
    const svc = fs.readFileSync('src/services/imageService.ts', 'utf8')
    expect(svc).toMatch(/MAX_INPUT_BYTES/); expect(svc).toMatch(/Formato não suportado/)
  })
})

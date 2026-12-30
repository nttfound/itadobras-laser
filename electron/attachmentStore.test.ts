// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ATTACHMENT_TTL_MS, AttachmentStore, ensureExtension } from './attachmentStore'

const MIN = 60_000
let root: string, dir: string, srcDir: string, clock: number
const store = () => new AttachmentStore(dir, () => clock) // nova instância = "app reaberto" (mesma pasta, mesmo índice)
const src = (name: string, content = 'x') => { const p = path.join(srcDir, name); fs.writeFileSync(p, content); return p }
const filesInDir = () => fs.readdirSync(dir).filter((n) => !/^index\./.test(n))

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vcm-att-'))
  dir = path.join(root, 'attachments'); srcDir = path.join(root, 'origem')
  fs.mkdirSync(srcDir); clock = Date.UTC(2026, 11, 19, 12, 0, 0)
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('formatos permitidos', () => {
  it('aceita DXF, DWG, PDF e ZIP (qualquer caixa) e guarda nome e extensão', async () => {
    const r = await store().add([src('planta.DXF'), src('corte.dwg'), src('Ficha.Pdf'), src('lote.zip')])
    expect(r.rejected).toEqual([])
    expect(r.added.map((a) => [a.name, a.ext]).sort()).toEqual([['Ficha.Pdf', '.pdf'], ['corte.dwg', '.dwg'], ['lote.zip', '.zip'], ['planta.DXF', '.dxf']])
    expect(filesInDir()).toHaveLength(4)
  })
  it('recusa qualquer outro formato antes de copiar', async () => {
    const r = await store().add([src('foto.png'), src('run.exe'), src('semextensao'), src('doc.pdf.exe'), src('ok.pdf')])
    expect(r.rejected.sort()).toEqual(['doc.pdf.exe', 'foto.png', 'run.exe', 'semextensao'])
    expect(r.added.map((a) => a.name)).toEqual(['ok.pdf'])
    expect(filesInDir()).toHaveLength(1)
  })
  it('recusa caminho inexistente ou pasta', async () => {
    fs.mkdirSync(path.join(srcDir, 'pasta.pdf'))
    const r = await store().add([path.join(srcDir, 'nao-existe.pdf'), path.join(srcDir, 'pasta.pdf')])
    expect(r.added).toEqual([]); expect(r.rejected).toHaveLength(2); expect(filesInDir()).toEqual([])
  })
})

describe('expiração de 60 minutos por arquivo', () => {
  it('cada arquivo vence no seu próprio horário e só ele é apagado', async () => {
    const s = store()
    const [a] = (await s.add([src('a.pdf')])).added
    clock += 10 * MIN
    const [b] = (await s.add([src('b.zip')])).added
    expect(b.expiresAt - a.expiresAt).toBe(10 * MIN)
    expect(a.expiresAt - a.createdAt).toBe(ATTACHMENT_TTL_MS)

    clock = a.createdAt + 60 * MIN - 1
    expect((await s.list()).map((x) => x.name).sort()).toEqual(['a.pdf', 'b.zip']) // 59:59.999 ainda vale
    clock = a.createdAt + 60 * MIN
    expect((await s.list()).map((x) => x.name)).toEqual(['b.zip']) // exatamente 60 min: A sai, B fica
    expect(filesInDir()).toEqual([b.storedName])
    clock = b.createdAt + 60 * MIN
    expect(await s.list()).toEqual([]); expect(filesInDir()).toEqual([])
  })
  it('não toca em nenhum outro arquivo (nem na pasta ao lado)', async () => {
    const outra = path.join(root, 'images'); fs.mkdirSync(outra); fs.writeFileSync(path.join(outra, 'foto.webp'), 'img')
    fs.writeFileSync(path.join(root, 'dados.json'), '{}')
    await store().add([src('a.pdf')])
    clock += 61 * MIN
    expect(await store().sweep()).toBe(1)
    expect(fs.readFileSync(path.join(outra, 'foto.webp'), 'utf8')).toBe('img')
    expect(fs.existsSync(path.join(root, 'dados.json'))).toBe(true)
    expect(fs.existsSync(src('a.pdf'))).toBe(true) // o original escolhido pelo usuário nunca é apagado
  })
})

describe('persistência e reinício do app', () => {
  it('após reiniciar, arquivos dentro do prazo continuam disponíveis (e abríveis)', async () => {
    const [a] = (await store().add([src('a.dwg', 'dados')])).added
    clock += 30 * MIN
    const reaberto = store()
    const list = await reaberto.list()
    expect(list.map((x) => x.id)).toEqual([a.id])
    const file = await reaberto.resolve(a.id)
    expect(file && fs.readFileSync(file, 'utf8')).toBe('dados')
  })
  it('na abertura, o que venceu com o app fechado é excluído do disco e da lista', async () => {
    const [a] = (await store().add([src('a.pdf')])).added
    clock += 5 * 60 * MIN // app ficou fechado por 5 horas
    expect(await store().sweep()).toBe(1)
    expect(filesInDir()).toEqual([])
    expect(await store().resolve(a.id)).toBeNull()
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).items).toEqual([])
  })
  it('list() nunca mostra vencidos, mesmo antes da varredura', async () => {
    await store().add([src('a.pdf')])
    clock += 61 * MIN
    expect(await store().list()).toEqual([])
  })
})

describe('remoção manual e segurança', () => {
  it('remove só o arquivo escolhido', async () => {
    const [a, b] = (await store().add([src('a.pdf'), src('b.pdf')])).added
    expect(await store().remove(a.id)).toBe(true)
    expect((await store().list()).map((x) => x.id)).toEqual([b.id])
    expect(filesInDir()).toEqual([b.storedName])
  })
  it('ids inválidos ou com caminho nunca resolvem nem removem', async () => {
    const s = store(); await s.add([src('a.pdf')])
    for (const bad of ['../index.json', '..\\..\\x', '', 'abc', '/etc/passwd']) { expect(await s.resolve(bad)).toBeNull(); expect(await s.remove(bad)).toBe(false) }
    expect(await s.list()).toHaveLength(1)
  })
  it('anexo vencido não abre', async () => {
    const [a] = (await store().add([src('a.pdf')])).added
    clock += 60 * MIN
    expect(await store().resolve(a.id)).toBeNull()
  })
  it('índice ilegível: a limpeza não apaga nenhum arquivo', async () => {
    const [a] = (await store().add([src('a.pdf')])).added
    fs.writeFileSync(path.join(dir, 'index.json'), '{corrompido')
    clock += 120 * MIN
    expect(await store().sweep()).toBe(0)
    expect(fs.existsSync(path.join(dir, a.storedName))).toBe(true)
  })
  it('cópias soltas deste módulo (sem registro) são limpas; arquivos de outros nomes não', async () => {
    const s = store(); await s.add([src('a.pdf')])
    const solta = path.join(dir, '11111111-2222-3333-4444-555555555555.pdf'); fs.writeFileSync(solta, 'x')
    const alheio = path.join(dir, 'leia-me.txt'); fs.writeFileSync(alheio, 'x')
    await s.sweep()
    expect(fs.existsSync(solta)).toBe(false); expect(fs.existsSync(alheio)).toBe(true)
  })
  it('operações simultâneas não perdem registros (lock)', async () => {
    const a = store(), b = store() // dois "processos" na mesma pasta
    await Promise.all([a.add([src('1.pdf')]), b.add([src('2.pdf')]), a.add([src('3.zip')]), b.add([src('4.dxf')])])
    expect(await store().list()).toHaveLength(4); expect(filesInDir()).toHaveLength(4)
  })
})

describe('baixar (copiar para outro local)', () => {
  it('copia com o conteúdo idêntico e mantém o anexo original disponível e inalterado até vencer', async () => {
    const s = store(); const [a] = (await s.add([src('Planta final.dwg', 'conteudo-binario')])).added
    const dest = path.join(root, 'Downloads'); fs.mkdirSync(dest)
    const out = path.join(dest, 'Planta final.dwg')
    expect(await s.exportTo(a.id, out)).toBe('ok')
    expect(fs.readFileSync(out, 'utf8')).toBe('conteudo-binario')
    expect(fs.readFileSync(path.join(dir, a.storedName), 'utf8')).toBe('conteudo-binario') // original intacto
    expect((await s.list()).map((x) => x.id)).toEqual([a.id]) // continua na lista
    expect(await s.exportTo(a.id, path.join(dest, 'de-novo.dwg'))).toBe('ok') // pode baixar de novo
    clock = a.createdAt + 60 * MIN
    expect(await s.list()).toEqual([]) // e vence normalmente no prazo
  })
  it('vencido/inexistente não baixa; destino na pasta de anexos é recusado', async () => {
    const s = store(); const [a] = (await s.add([src('a.pdf')])).added
    expect(await s.exportTo(a.id, path.join(dir, 'copia.pdf'))).toBe('failed')
    expect(await s.exportTo('../x', path.join(root, 'x.pdf'))).toBe('unavailable')
    clock += 61 * MIN
    expect(await s.exportTo(a.id, path.join(root, 'x.pdf'))).toBe('unavailable')
    expect(fs.existsSync(path.join(root, 'x.pdf'))).toBe(false)
  })
  it('mantém a extensão original no destino', () => {
    expect(ensureExtension('C:\\x\\planta', '.dwg')).toBe('C:\\x\\planta.dwg')
    expect(ensureExtension('C:\\x\\planta.DWG', '.dwg')).toBe('C:\\x\\planta.DWG')
    expect(ensureExtension('/x/lote.v2', '.zip')).toBe('/x/lote.v2.zip')
  })
})

describe('índice ilegível: nenhum arquivo é perdido', () => {
  const uuid = '11111111-1111-4111-8111-111111111111'
  const good = { id: uuid, name: 'a.pdf', ext: '.pdf', size: 1, createdAt: Date.now(), storedName: `${uuid}.pdf` }
  for (const [label, content] of [['JSON quebrado', '{quebrado'], ['um registro inválido', JSON.stringify({ version: 1, items: [good, { id: 'x' }] })]]) {
    it(`${label}: não sobrescreve o índice nem apaga arquivos`, async () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vcm-idx-'))
      const dir = path.join(root, 'attachments'); fs.mkdirSync(dir)
      fs.writeFileSync(path.join(dir, 'index.json'), content)
      fs.writeFileSync(path.join(dir, `${uuid}.pdf`), 'x')
      const source = path.join(root, 'novo.pdf'); fs.writeFileSync(source, 'y')
      const store = new AttachmentStore(dir)
      await expect(store.add([source])).rejects.toThrow(/ilegível/)
      await expect(store.list()).rejects.toThrow(/ilegível/)
      expect(await store.remove(uuid)).toBe(false)
      expect(await store.sweep()).toBe(0)
      expect(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).toBe(content)
      expect(fs.readdirSync(dir).sort()).toEqual([`${uuid}.pdf`, 'index.json'].sort())
      fs.rmSync(root, { recursive: true, force: true })
    })
  }
})

/// <reference types="node" />
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p] })
const files = walk('src').filter((f: string) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
const read = (f: string) => readFileSync(f, 'utf8')

describe('toda exclusão passa pela confirmação central', () => {
  it('nenhum diálogo nativo (confirm/alert/prompt) no código', () => {
    for (const f of files) expect(read(f), f).not.toMatch(/\b(window\.)?(confirm|alert|prompt)\(/)
  })
  it('cada módulo com exclusão chama confirmDelete antes de executar', () => {
    for (const [file, call] of [
      ['src/App.tsx', 'wf.deletePeople('],
      ['src/components/modals/ClientsModal.tsx', 'onDelete(c.id)'],
      ['src/components/modals/CitiesModal.tsx', 'onDelete(c.id)'],
      ['src/components/modals/UsersModal.tsx', 'onDelete(u.id)'],
      ['src/components/modals/TagModal.tsx', 'onDelete(t.id)'],
      ['src/components/attachments/AttachmentsMenu.tsx', 'att.remove(a.id)']
    ]) {
      const src = read(file)
      const i = src.indexOf(call)
      expect(i, `${file}: chamada ${call}`).toBeGreaterThan(-1)
      expect(src.slice(Math.max(0, i - 260), i), `${file} deve confirmar antes`).toContain('confirmDelete(')
    }
  })
  it('nenhuma ação de exclusão do hook é chamada fora dos pontos confirmados', () => {
    const allowed = new Set(['src/App.tsx', 'src/components/modals/ClientsModal.tsx', 'src/components/modals/CitiesModal.tsx', 'src/components/modals/UsersModal.tsx', 'src/components/modals/TagModal.tsx'])
    for (const f of files) {
      const src = read(f)
      const path = f.replace(/\\/g, '/') // no Windows, join() usa "\"
      if (/\b(deletePeople|deleteClient|deleteCity|deleteUser|deleteTag)\b/.test(src) && !path.includes('hooks/') && !path.endsWith('testUtils.ts')) {
        expect(allowed.has(path), `${f} chama exclusão fora da lista confirmada`).toBe(true)
      }
    }
  })
})

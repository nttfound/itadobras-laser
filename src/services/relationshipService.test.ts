import { describe, expect, it } from 'vitest'
import { buildGraph, canonicalCityName } from './relationshipService'
import { createSeedData } from '../utils/seedData'
import { autoLayout, ensurePositions } from '../utils/graphUtils'

describe('relationshipService', () => {
  it('agrupa por cidade ignorando caixa e espaços, sem conexões duplicadas', () => {
    const { people } = createSeedData()
    const g = buildGraph([...people, { id: 'x', name: 'X', city: '  monte   sião ', tagIds: [] }])
    expect(g.cities).toHaveLength(3)
    expect(g.cities.find((c) => c.name === 'Monte Sião')!.personIds).toHaveLength(4)
    expect(new Set(g.relations.map((r) => r.id)).size).toBe(g.relations.length)
  })
  it('remove a cidade quando fica sem pessoas', () => {
    const { people } = createSeedData()
    const g = buildGraph(people.filter((p) => p.city !== 'Itapira'))
    expect(g.cities.map((c) => c.name)).not.toContain('Itapira')
  })
  it('reaproveita a grafia da cidade existente', () => {
    expect(canonicalCityName(createSeedData().people, 'itapira')).toBe('Itapira')
  })
})

describe('hierarquia por nome', () => {
  it('empilha nomes repetidos (ignorando caixa/espaços) e liga cada um ao anterior', () => {
    const people = [
      { id: 'a', name: 'Derick Xavier', city: 'Itapira', tagIds: [] },
      { id: 'b', name: 'Ricardo Brandão', city: 'Itapira', tagIds: [] },
      { id: 'c', name: '  DERICK   xavier ', city: 'Itapira', tagIds: [] },
      { id: 'd', name: 'derick xavier', city: 'Itapira', tagIds: [] }
    ]
    const g = buildGraph(people)
    expect(g.cities[0].columns).toEqual([['a', 'c', 'd'], ['b']])
    expect(g.relations.map((r) => `${r.source}>${r.target}`)).toEqual(['city:itapira>a', 'a>c', 'c>d', 'city:itapira>b'])
    const { positions } = ensurePositions({ people, tags: [], positions: {}, clients: [], cityRecords: [] })
    expect(positions.a.x).toBe(positions.c.x)
    expect(positions.c.x).toBe(positions.d.x)
    expect(positions.c.y).toBeGreaterThan(positions.a.y)
    expect(positions.d.y).toBeGreaterThan(positions.c.y)
    expect(positions.b.y).toBe(positions.a.y)
    expect(positions.b.x).toBeGreaterThan(positions.a.x)
    expect(positions['city:itapira'].y).toBeLessThan(positions.a.y)
  })
})

describe('graphUtils', () => {
  it('posiciona novos nós sem sobreposição', () => {
    const seed = createSeedData()
    const data = ensurePositions({ ...seed, people: [...seed.people, { id: 'n1', name: 'N', city: 'Nova Cidade', tagIds: [] }, { id: 'n2', name: 'M', city: 'Itapira', tagIds: [] }] })
    const ids = Object.keys(data.positions)
    expect(ids).toHaveLength(seed.people.length + 2 + 4)
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = data.positions[ids[i]], b = data.positions[ids[j]]
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(60)
    }
  })
  it('autoLayout posiciona todos', () => {
    const { people } = createSeedData()
    expect(Object.keys(autoLayout(people))).toHaveLength(people.length + 3)
  })
})

describe('distribuição simétrica por cidade', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Pessoa ${i + 1}`, city: 'Monte Sião', tagIds: [] }))
  const empty = { tags: [], positions: {}, clients: [], cityRecords: [] }
  const cx = (id: string, pos: Record<string, { x: number; y: number }>) => pos[id].x + (id.startsWith('city:') ? 105 : 110)
  const checkNoOverlap = (pos: Record<string, { x: number; y: number }>) => {
    const ids = Object.keys(pos)
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = pos[ids[i]], b = pos[ids[j]]
      expect(Math.abs(a.x - b.x) >= 215 || Math.abs(a.y - b.y) >= 105).toBe(true)
    }
  }

  for (const n of [2, 3, 4, 5, 6, 10]) {
    it(`${n} itens: cidade centralizada, simétrico, sem sobreposição`, () => {
      const { positions } = ensurePositions({ people: mk(n), ...empty })
      const city = cx('city:monte sião', positions)
      const xs = mk(n).map((p) => cx(p.id, positions))
      // centro do agrupamento == centro da cidade
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(city, 5)
      // equilíbrio esquerda/direita
      const left = xs.filter((x) => x < city - 1).length, right = xs.filter((x) => x > city + 1).length
      expect(left).toBe(right)
      if (n % 2 === 1 && n <= 5) expect(xs.filter((x) => Math.abs(x - city) < 1)).toHaveLength(1)
      // faixas: até 5 por linha
      const rows = new Set(mk(n).map((p) => positions[p.id].y)).size
      expect(rows).toBe(Math.ceil(n / 5))
      checkNoOverlap(positions)
    })
  }

  it('cadastro um a um continua simétrico e preserva movimentação manual das outras cidades', () => {
    const seed = createSeedData()
    let data = ensurePositions(seed)
    const moved = { ...data.positions['person-4'], x: 9999 } // Itapira movido à mão
    data = { ...data, positions: { ...data.positions, 'person-4': moved } }
    for (let i = 0; i < 6; i++) {
      data = ensurePositions({ ...data, people: [...data.people, { id: `n${i}`, name: `Novo ${i}`, city: 'Monte Sião', tagIds: [] }] })
      const city = cx('city:monte sião', data.positions)
      const xs = data.people.filter((p) => p.city === 'Monte Sião').map((p) => cx(p.id, data.positions))
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(city, 5)
      expect(data.positions['person-4'].x).toBe(9999)
      checkNoOverlap(data.positions)
    }
  })
})

describe('cidades fixas', () => {
  it('reorganizar (limpar posições das pessoas) não move as cidades', () => {
    const base = ensurePositions(createSeedData())
    const onlyCities = Object.fromEntries(Object.entries(base.positions).filter(([id]) => id.startsWith('city:')))
    const re = ensurePositions({ ...base, positions: onlyCities })
    for (const id of Object.keys(onlyCities)) expect(re.positions[id]).toEqual(base.positions[id])
    expect(Object.keys(re.positions)).toHaveLength(Object.keys(base.positions).length)
  })
})

describe('status Pronto', () => {
  it('itens prontos saem do layout (sem posição) mas a cidade mantém o lugar; ao reabrir voltam', () => {
    const base = ensurePositions(createSeedData())
    const cityPos = base.positions['city:monte sião']
    const done = { ...base, people: base.people.map((p) => (p.city === 'Monte Sião' ? { ...p, status: 'pronto' as const } : p)) }
    const hidden = ensurePositions(done)
    expect(hidden.positions['person-1']).toBeUndefined()
    expect(hidden.positions['city:monte sião']).toEqual(cityPos)
    expect(hidden.people).toHaveLength(base.people.length) // nada é apagado
    const reopened = ensurePositions({ ...hidden, people: hidden.people.map((p) => ({ ...p, status: 'pendente' as const })) })
    expect(reopened.positions['person-1']).toBeDefined()
    expect(reopened.positions['city:monte sião']).toEqual(cityPos)
  })
})

import { isOpen } from '../utils/status'
import type { Person } from '../types'

describe('Número de Pedidos (só Pendente + Produzindo)', () => {
  const mk = (city: string, status: Person['status'], n: number, prefix: string): Person[] =>
    Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, name: `${prefix}${i}`, city, tagIds: [], status }))
  // mesma derivação usada pelo canvas: grafo só com itens em aberto
  const pedidos = (people: Person[], city: string) => buildGraph(people.filter(isOpen)).cities.find((c) => c.name === city)?.personIds.length ?? 0

  it('exemplos do enunciado', () => {
    expect(pedidos([...mk('Itapira', 'pendente', 3, 'a'), ...mk('Itapira', 'produzindo', 2, 'b'), ...mk('Itapira', 'pronto', 4, 'c')], 'Itapira')).toBe(5)
    expect(pedidos([...mk('Itapira', 'pendente', 5, 'a'), ...mk('Itapira', 'produzindo', 3, 'b')], 'Itapira')).toBe(8)
    expect(pedidos(mk('Itapira', 'pronto', 6, 'c'), 'Itapira')).toBe(0)
  })
  it('status sem valor conta como Pendente; transições atualizam a contagem', () => {
    let people: Person[] = [{ id: 'x', name: 'X', city: 'Itapira', tagIds: [] }, ...mk('Itapira', 'produzindo', 1, 'p')]
    expect(pedidos(people, 'Itapira')).toBe(2)
    people = people.map((p) => (p.id === 'x' ? { ...p, status: 'produzindo' as const } : p)) // pendente -> produzindo
    expect(pedidos(people, 'Itapira')).toBe(2)
    people = people.map((p) => (p.id === 'x' ? { ...p, status: 'pronto' as const } : p)) // -> pronto
    expect(pedidos(people, 'Itapira')).toBe(1)
    people = people.map((p) => (p.id === 'x' ? { ...p, status: 'pendente' as const } : p)) // reaberto
    expect(pedidos(people, 'Itapira')).toBe(2)
    people = people.filter((p) => p.id !== 'x') // excluído
    expect(pedidos(people, 'Itapira')).toBe(1)
  })
  it('mudar a cidade atualiza as duas cidades, sem contar duas vezes', () => {
    let people = [...mk('Itapira', 'pendente', 2, 'a'), ...mk('Jacutinga', 'pendente', 1, 'j')]
    expect([pedidos(people, 'Itapira'), pedidos(people, 'Jacutinga')]).toEqual([2, 1])
    people = people.map((p) => (p.id === 'a0' ? { ...p, city: 'Jacutinga' } : p))
    expect([pedidos(people, 'Itapira'), pedidos(people, 'Jacutinga')]).toEqual([1, 2])
    expect(buildGraph(people.filter(isOpen)).cities.reduce((s, c) => s + c.personIds.length, 0)).toBe(people.length)
  })
})

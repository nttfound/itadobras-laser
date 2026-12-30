import type { Point, WorkflowData } from '../types'
import type { City, Person } from '../types'
import { isOpen } from './status'
import { bandsOf, buildGraph, cityIdOf } from '../services/relationshipService'

export const SIZES = { person: { w: 220, h: 118 }, city: { w: 210, h: 100 } }
export const isCityId = (id: string) => id.startsWith('city:')
const sizeOf = (id: string) => (isCityId(id) ? SIZES.city : SIZES.person)
export const centerOf = (id: string, p: Point): Point => ({ x: p.x + sizeOf(id).w / 2, y: p.y + sizeOf(id).h / 2 })
const topLeft = (id: string, c: Point): Point => ({ x: c.x - sizeOf(id).w / 2, y: c.y - sizeOf(id).h / 2 })
const COL_W = 260 // largura da coluna (nó 220 + espaço)
const ROW_H = 210 // altura da linha (nó 118 + até 3 linhas de observação + espaço)
const FIRST_ROW = 190 // distância do centro da cidade ao centro da primeira linha
const bandHeight = (band: string[][]) => Math.max(...band.map((c) => c.length)) * ROW_H

export function clusterSize(city: City): { w: number; h: number } {
  const bands = bandsOf(city.columns)
  return { w: Math.max(1, ...bands.map((b) => b.length)) * COL_W, h: FIRST_ROW + bands.reduce((s, b) => s + bandHeight(b), 0) }
}

/**
 * Posiciona um agrupamento simetricamente sob a cidade (centro = `center`).
 * Quantidade ímpar: uma coluna no centro; par: metade de cada lado. Repetidos empilham abaixo da coluna.
 */
export function layoutCluster(city: City, center: Point): Record<string, Point> {
  const pos: Record<string, Point> = {}
  let y = center.y + FIRST_ROW
  for (const band of bandsOf(city.columns)) {
    band.forEach((col, j) => {
      const x = center.x + (j - (band.length - 1) / 2) * COL_W
      col.forEach((pid, r) => (pos[pid] = topLeft(pid, { x, y: y + r * ROW_H })))
    })
    y += bandHeight(band)
  }
  return pos
}

/** Organização automática: grade de agrupamentos, cada um com a hierarquia cidade > nomes > repetidos. */
export function autoLayout(people: WorkflowData['people']): Record<string, Point> {
  const sorted = [...buildGraph(people).cities].sort((a, b) => b.personIds.length - a.personIds.length)
  const cols = Math.max(1, Math.ceil(Math.sqrt(sorted.length)))
  const sizes = sorted.map(clusterSize)
  const cellW = Math.max(0, ...sizes.map((z) => z.w)) + 120
  const cellH = Math.max(0, ...sizes.map((z) => z.h)) + 120
  const pos: Record<string, Point> = {}
  sorted.forEach((c, i) => {
    const center = { x: (i % cols) * cellW, y: Math.floor(i / cols) * cellH }
    pos[c.id] = topLeft(c.id, center)
    Object.assign(pos, layoutCluster(c, center))
  })
  return pos
}

/** Descarta as posições dos itens destas cidades: o agrupamento será recalculado (criação/exclusão/mudança). */
export function invalidateCities(positions: Record<string, Point>, people: Person[], cityNames: string[]): void {
  const keys = new Set(cityNames.map(cityIdOf))
  for (const p of people) if (keys.has(cityIdOf(p.city))) delete positions[p.id]
}

const rectsOverlap = (a: Point, aw: number, ah: number, b: Point, bw: number, bh: number, m = 10) =>
  Math.abs(a.x - b.x) < (aw + bw) / 2 + m && Math.abs(a.y - b.y) < (ah + bh) / 2 + m

/**
 * Garante posição para todo nó e remove órfãos. Um agrupamento só é recalculado quando algum item dele
 * ainda não tem posição (item novo ou invalidado); posições definidas à mão nunca são alteradas.
 */
export function ensurePositions(data: WorkflowData): WorkflowData {
  // Só itens em aberto (Pendente/Produzindo) têm nó. Itens Prontos saem do layout; a cidade mantém a posição
  // enquanto existir qualquer item dela, para voltar ao mesmo lugar quando algo for reaberto.
  const people = data.people.filter(isOpen)
  const { cities } = buildGraph(people)
  const keepIds = buildGraph(data.people).cities.map((c) => c.id)
  const valid = new Set<string>([...people.map((p) => p.id), ...keepIds])
  const positions: Record<string, Point> = {}
  for (const [id, p] of Object.entries(data.positions)) if (valid.has(id)) positions[id] = p
  let changed = Object.keys(positions).length !== Object.keys(data.positions).length
  let collision = false

  for (const city of cities) {
    const missing = city.personIds.some((id) => !positions[id])
    if (!positions[city.id]) {
      const size = clusterSize(city)
      const others = Object.entries(positions).map(([id, p]) => ({ id, c: centerOf(id, p) }))
      let c: Point
      if (!others.length) c = { x: 0, y: 0 }
      else {
        const right = Math.max(...others.map((o) => o.c.x + sizeOf(o.id).w / 2))
        c = { x: right + 120 + size.w / 2, y: Math.min(...others.map((o) => o.c.y)) }
      }
      positions[city.id] = topLeft(city.id, c)
      changed = true
    }
    if (!missing) continue
    const center = centerOf(city.id, positions[city.id])
    const cluster = layoutCluster(city, center)
    Object.assign(positions, cluster)
    changed = true

    // Se o agrupamento recalculado invadir outro, reorganiza tudo com a hierarquia.
    const size = clusterSize(city)
    const top = center.y - SIZES.city.h / 2
    const bottom = center.y + size.h - ROW_H + SIZES.person.h / 2
    const width = size.w - (COL_W - SIZES.person.w)
    const box = { x: center.x, y: (top + bottom) / 2 }
    const height = bottom - top
    const mine = new Set([city.id, ...city.personIds])
    for (const [id, p] of Object.entries(positions)) {
      if (mine.has(id)) continue
      const o = centerOf(id, p)
      if (rectsOverlap(box, width, height, o, sizeOf(id).w, sizeOf(id).h)) { collision = true; break }
    }
  }
  if (collision) return { ...data, positions: autoLayout(people) }
  return changed ? { ...data, positions } : data
}

import type { City, Graph, Person, Relation } from '../types'
import { CITY_COLORS } from '../utils/constants'

export const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ')
export const normalizeName = (s: string) => cleanName(s).toLocaleLowerCase('pt-BR')
export const cityIdOf = (name: string) => `city:${normalizeName(name)}`

export function cityColorOf(key: string): string { return colorFor(key) }
function colorFor(key: string): string {
  let h = 0
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return CITY_COLORS[h % CITY_COLORS.length]
}

/**
 * Regra de agrupamento. Hoje só existe a regra por cidade; para agrupar por tags
 * no futuro basta criar uma nova regra (ex.: tagRule) e incluí-la em buildGraph.
 */
export interface GroupRule {
  id: string
  groupOf(p: Person): { id: string; name: string } | null
}

export const cityRule: GroupRule = {
  id: 'city',
  groupOf: (p) => (cleanName(p.city) ? { id: cityIdOf(p.city), name: cleanName(p.city) } : null)
}

export function groupPeople(people: Person[], rule: GroupRule): City[] {
  const map = new Map<string, City>()
  for (const p of people) {
    const g = rule.groupOf(p)
    if (!g) continue
    const existing = map.get(g.id)
    if (existing) existing.personIds.push(p.id)
    else map.set(g.id, { id: g.id, name: g.name, personIds: [p.id], color: colorFor(g.id), columns: [] })
  }
  return [...map.values()]
}

const MAX_PER_ROW = 5 // acima disso o agrupamento quebra em várias faixas

/** Divide as colunas (um nome distinto por coluna) em faixas equilibradas: 6 -> 3+3, 10 -> 5+5. */
export function bandsOf(columns: string[][]): string[][][] {
  const k = columns.length
  if (!k) return []
  const per = Math.ceil(k / Math.ceil(k / MAX_PER_ROW))
  const bands: string[][][] = []
  for (let i = 0; i < k; i += per) bands.push(columns.slice(i, i + per))
  return bands
}

/**
 * Deriva a hierarquia: Cidade -> (um nó por nome distinto, lado a lado) -> repetidos empilhados.
 * O 1º item de cada nome liga na cidade; cada repetido liga ao item anterior da mesma sequência.
 * Nomes são comparados ignorando maiúsculas/minúsculas e espaços extras.
 */
export function buildGraph(people: Person[]): Graph {
  const cities = groupPeople(people, cityRule)
  const nameOf = new Map(people.map((p) => [p.id, normalizeName(p.name)]))
  const relations: Relation[] = []
  for (const c of cities) {
    const cols = new Map<string, string[]>()
    for (const pid of c.personIds) {
      const k = nameOf.get(pid)!
      if (!cols.has(k)) cols.set(k, [])
      cols.get(k)!.push(pid)
    }
    c.columns = [...cols.values()]
    // 1ª faixa liga na cidade; faixas seguintes ligam ao fim da coluna mais próxima da faixa acima
    // (evita linhas atravessando cards). Repetidos encadeiam no item anterior.
    bandsOf(c.columns).forEach((band, b, bands) => {
      band.forEach((col, j) => {
        let headSource = c.id
        if (b > 0) {
          const prev = bands[b - 1]
          const x = j - (band.length - 1) / 2
          let best = 0
          prev.forEach((_, i) => { if (Math.abs(i - (prev.length - 1) / 2 - x) < Math.abs(best - (prev.length - 1) / 2 - x)) best = i })
          const above = prev[best]
          headSource = above[above.length - 1]
        }
        col.forEach((pid, i) => {
          const source = i === 0 ? headSource : col[i - 1]
          relations.push({ id: `${source}->${pid}`, source, target: pid, cityId: c.id })
        })
      })
    })
  }
  return { cities, relations }
}

/** Reaproveita a grafia da cidade já cadastrada (ex.: "monte sião" -> "Monte Sião"). */
export function canonicalCityName(people: Person[], input: string): string {
  const key = normalizeName(input)
  return people.find((p) => normalizeName(p.city) === key)?.city ?? cleanName(input)
}

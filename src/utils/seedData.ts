import type { CityRecord, Client, Person, Tag, WorkflowData } from '../types'
import { autoLayout } from './graphUtils'
import { TAG_COLORS } from './constants'

export function createSeedData(): WorkflowData {
  const names = ['Dobra', 'Mão de obra', 'Pintura', 'Solda', 'Corte', 'Montagem']
  const tags: Tag[] = names.map((name, i) => ({ id: `tag-${i + 1}`, name, color: TAG_COLORS[i] }))
  const t = (n: string) => tags.find((x) => x.name === n)!.id
  const raw: [string, string, string[]][] = [
    ['Ricardo Brandão', 'Monte Sião', ['Dobra', 'Mão de obra']],
    ['João Silva', 'Monte Sião', ['Dobra']],
    ['Pedro Souza', 'Monte Sião', ['Pintura']],
    ['Carlos Henrique', 'Itapira', ['Mão de obra']],
    ['Marcos Oliveira', 'Itapira', ['Solda']],
    ['André Santos', 'Jacutinga', ['Corte']],
    ['Felipe Costa', 'Jacutinga', ['Montagem']]
  ]
  const cityRecords: CityRecord[] = [
    { id: 'cityrec-1', name: 'Itapira', weekdays: [1] },
    { id: 'cityrec-2', name: 'Monte Sião', weekdays: [2] },
    { id: 'cityrec-3', name: 'Jacutinga', weekdays: [3] }
  ]
  const clients: Client[] = raw.map(([name, city], i) => ({ id: `client-${i + 1}`, name, cityId: cityRecords.find((c) => c.name === city)!.id }))
  const people: Person[] = raw.map(([name, city, tg], i) => ({ id: `person-${i + 1}`, name, city, tagIds: tg.map(t), clientId: `client-${i + 1}`, createdAt: Date.now(), status: 'pendente' }))
  return { people, tags, clients, cityRecords, positions: autoLayout(people) }
}

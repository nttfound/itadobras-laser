import type { Client, CityRecord, WorkflowData } from '../types'
import type { StoredData } from './storageService'
import { cleanName, normalizeName } from './relationshipService'
import { normalizeWeekdays } from '../utils/cargo'

/** Migra dados antigos: cria cidades e clientes cadastrados a partir das pessoas já existentes. */
export function withRegistry(raw: StoredData): WorkflowData {
  // Dados antigos tinham um único `weekday`; converte para `weekdays` sem duplicar nem perder cidades.
  type Legacy = Omit<CityRecord, 'weekdays'> & { weekday?: number; weekdays?: number[] }
  let cityRecords: CityRecord[] = ((raw.cityRecords ?? []) as unknown as Legacy[]).map(({ weekday, weekdays, ...c }) => ({
    ...c, weekdays: normalizeWeekdays(Array.isArray(weekdays) && weekdays.length ? weekdays : [weekday ?? 1])
  }))
  let clients: Client[] = raw.clients ?? []
  let people = raw.people
  if (!raw.cityRecords) {
    const seen = new Map<string, CityRecord>()
    for (const p of people) {
      const k = normalizeName(p.city)
      if (k && !seen.has(k)) seen.set(k, { id: `cityrec-${seen.size + 1}`, name: cleanName(p.city), weekdays: [1] })
    }
    cityRecords = [...seen.values()]
  }
  if (!raw.clients) {
    const byKey = new Map<string, Client>()
    for (const p of people) {
      const city = cityRecords.find((c) => normalizeName(c.name) === normalizeName(p.city))
      if (!city) continue
      const k = `${normalizeName(p.name)}|${city.id}`
      if (!byKey.has(k)) byKey.set(k, { id: `client-${byKey.size + 1}`, name: cleanName(p.name), cityId: city.id })
    }
    clients = [...byKey.values()]
    people = people.map((p) => {
      const city = cityRecords.find((c) => normalizeName(c.name) === normalizeName(p.city))
      return { ...p, clientId: byKey.get(`${normalizeName(p.name)}|${city?.id}`)?.id }
    })
  }
  // Itens criados antes do campo existir recebem a data deste primeiro carregamento (e a mantêm daí em diante).
  const now = Date.now()
  people = people.map((p) => ({ ...p, createdAt: p.createdAt ?? now, status: p.status ?? 'pendente' }))
  return { ...raw, people, clients, cityRecords }
}

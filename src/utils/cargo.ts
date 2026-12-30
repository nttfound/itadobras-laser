import type { CityRecord, Weekday } from '../types'

/**
 * Regra única da carga vigente (usada por canvas, aba Carga e qualquer outro lugar).
 * A carga troca todo dia às 11:00 (horário de São Paulo): de 11:00 até 10:59 do dia seguinte vale a carga do dia seguinte.
 * Fim de semana não tem carga própria: de sexta 11:00 até segunda 10:59 vale a carga de SEGUNDA.
 */
export const CARGO_TIMEZONE = 'America/Sao_Paulo'
export const CARGO_CHANGE_HOUR = 11

const DAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** Dia da semana (0 = domingo) e hora no fuso informado, independentemente do fuso do computador. */
export function localParts(date: Date, timeZone: string = CARGO_TIMEZONE): { day: number; hour: number; minute: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(date).map((p) => [p.type, p.value])
  )
  return { day: DAY_INDEX[parts.weekday], hour: Number(parts.hour) % 24, minute: Number(parts.minute) }
}

export function cargoWeekday(date: Date = new Date()): Weekday {
  const { day, hour } = localParts(date)
  let effective = hour >= CARGO_CHANGE_HOUR ? (day + 1) % 7 : day
  if (effective === 0 || effective === 6) effective = 1 // sábado/domingo -> segunda
  return effective as Weekday
}

/**
 * Cidades que NÃO participam do sistema de carga (continuam normais em todo o resto do app e no cadastro).
 * Comparação por nome sem diferenciar maiúsculas, acentos nem espaços extras.
 */
export const CARGO_EXCLUDED_CITIES: readonly string[] = ['Itapira']
const cityKey = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase()
const EXCLUDED_KEYS = new Set(CARGO_EXCLUDED_CITIES.map(cityKey))
export const isCityExcludedFromCargo = (c: Pick<CityRecord, 'name'>) => EXCLUDED_KEYS.has(cityKey(c.name))

/** Cidades cuja lista de dias contém o dia da carga vigente (uma cidade pode participar de várias cargas). Cidades excluídas nunca entram, qualquer que seja a configuração de dias. */
export const isCityOnCargo = (c: Pick<CityRecord, 'name' | 'weekdays'>, day: Weekday) => !isCityExcludedFromCargo(c) && c.weekdays.includes(day)
export const citiesOnCargo = <T extends Pick<CityRecord, 'name' | 'weekdays'>>(cities: T[], day: Weekday): T[] => cities.filter((c) => isCityOnCargo(c, day))

/** Dias únicos e ordenados (segunda a sexta). */
export const normalizeWeekdays = (days: number[]): Weekday[] =>
  [...new Set(days)].filter((d) => d >= 1 && d <= 5).sort((a, b) => a - b) as Weekday[]

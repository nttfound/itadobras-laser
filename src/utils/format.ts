import { CARGO_TIMEZONE } from './cargo'

/** "16/12/2026 às 17:45" no fuso de São Paulo (o instante é guardado em ms, absoluto). */
export function formatDateTimeSP(ms: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', { timeZone: CARGO_TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms)).map((x) => [x.type, x.value])
  )
  return `${p.day}/${p.month}/${p.year} às ${p.hour}:${p.minute}`
}

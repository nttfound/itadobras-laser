import { useEffect, useState } from 'react'
import type { Weekday } from '../types'
import { cargoWeekday } from '../utils/cargo'

/** Dia da carga vigente; reavalia a cada 15 s e só re-renderiza quando o dia da carga muda (às 11:00). */
export function useCargoWeekday(): Weekday {
  const [day, setDay] = useState<Weekday>(() => cargoWeekday())
  useEffect(() => {
    const t = window.setInterval(() => setDay(cargoWeekday()), 15_000)
    return () => window.clearInterval(t)
  }, [])
  return day
}

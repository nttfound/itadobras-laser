export const TAG_COLORS = ['#6366f1', '#f59e0b', '#ec4899', '#ef4444', '#14b8a6', '#22c55e', '#0ea5e9', '#8b5cf6', '#f97316', '#64748b']
export const CITY_COLORS = ['#ff6d5a', '#6366f1', '#10b981', '#f59e0b', '#0ea5e9', '#d946ef', '#14b8a6', '#f43f5e']

import type { Weekday } from '../types'
export const WEEKDAYS: { value: Weekday; label: string }[] = [
  { value: 1, label: 'Segunda-feira' }, { value: 2, label: 'Terça-feira' }, { value: 3, label: 'Quarta-feira' },
  { value: 4, label: 'Quinta-feira' }, { value: 5, label: 'Sexta-feira' }
]
export const weekdayLabel = (v: number) => WEEKDAYS.find((w) => w.value === v)?.label ?? '—'
export const weekdayShort = (v: number) => weekdayLabel(v).replace('-feira', '')
export const weekdaysText = (days: number[]) => days.map(weekdayShort).join(' e ')

import { describe, expect, it } from 'vitest'
import { cargoWeekday } from './cargo'

// 14/12/2026 é segunda-feira. Horários em America/Sao_Paulo (UTC-3), independentes do fuso do computador.
const at = (day: number, hhmm: string) => cargoWeekday(new Date(`2026-12-${String(day).padStart(2, '0')}T${hhmm}:00-03:00`))
const SEG = 1, TER = 2, QUA = 3, QUI = 4, SEX = 5

describe('carga vigente (troca às 11:00)', () => {
  const cases: [string, number, string, number][] = [
    ['segunda 09:00', 14, '09:00', SEG], ['segunda 10:00', 14, '10:00', SEG], ['segunda 10:59', 14, '10:59', SEG],
    ['segunda 11:00', 14, '11:00', TER], ['segunda 12:00', 14, '12:00', TER], ['segunda 14:00', 14, '14:00', TER],
    ['terça 09:00', 15, '09:00', TER], ['terça 10:59', 15, '10:59', TER], ['terça 11:00', 15, '11:00', QUA], ['terça 15:00', 15, '15:00', QUA],
    ['quarta 10:59', 16, '10:59', QUA], ['quarta 11:00', 16, '11:00', QUI],
    ['quinta 10:59', 17, '10:59', QUI], ['quinta 11:00', 17, '11:00', SEX], ['quinta 16:00', 17, '16:00', SEX],
    ['sexta 10:00', 18, '10:00', SEX], ['sexta 10:59', 18, '10:59', SEX],
    ['sexta 11:00', 18, '11:00', SEG], ['sexta 12:00', 18, '12:00', SEG], ['sexta 23:59', 18, '23:59', SEG],
    ['sábado 00:00', 19, '00:00', SEG], ['sábado 10:59', 19, '10:59', SEG], ['sábado 14:00', 19, '14:00', SEG],
    ['domingo 00:00', 20, '00:00', SEG], ['domingo 20:00', 20, '20:00', SEG], ['domingo 23:59', 20, '23:59', SEG],
    ['segunda seguinte 09:00', 21, '09:00', SEG], ['segunda seguinte 10:59', 21, '10:59', SEG], ['segunda seguinte 11:00', 21, '11:00', TER]
  ]
  for (const [nome, d, h, esperado] of cases) it(`${nome} -> ${esperado}`, () => expect(at(d, h)).toBe(esperado))

  it('usa o horário de São Paulo, não o do computador (UTC 13:59 = 10:59 em SP)', () => {
    expect(cargoWeekday(new Date('2026-12-15T13:59:00Z'))).toBe(TER)
    expect(cargoWeekday(new Date('2026-12-15T14:00:00Z'))).toBe(QUA)
  })
})

import { citiesOnCargo, isCityExcludedFromCargo, isCityOnCargo, normalizeWeekdays } from './cargo'
import { withRegistry } from '../services/registryService'
import { formatDateTimeSP } from './format'

describe('cidades com vários dias de carga', () => {
  const cities = [
    { name: 'Itapira', weekdays: [1, 3] }, { name: 'Morungaba', weekdays: [2, 4] },
    { name: 'Jacutinga', weekdays: [5] }, { name: 'Monte Sião', weekdays: [1, 4] }, { name: 'Outra terça', weekdays: [2] }
  ] as { name: string; weekdays: (1 | 2 | 3 | 4 | 5)[] }[]
  const names = (d: 1 | 2 | 3 | 4 | 5) => citiesOnCargo(cities, d).map((c) => c.name)

  it('uma cidade fica ativa em cada um dos seus dias, sem duplicar cadastro', () => {
    expect(names(2)).toEqual(['Morungaba', 'Outra terça']) // duas cidades ativas no mesmo dia
    expect(names(4)).toEqual(['Morungaba', 'Monte Sião'])
    expect(names(3)).toEqual([]) // Itapira não participa da carga (ver testes abaixo)
    expect(names(1)).toEqual(['Monte Sião'])
    expect(names(5)).toEqual(['Jacutinga'])
  })
  it('Morungaba (terça e quinta) só ativa quando a carga vigente é terça ou quinta', () => {
    const ativa = (d: number, h: string) => citiesOnCargo(cities, at(d, h)).some((c) => c.name === 'Morungaba')
    expect(ativa(15, '09:00')).toBe(true) // terça de manhã -> carga de terça
    expect(ativa(14, '12:00')).toBe(true) // segunda à tarde -> terça
    expect(ativa(17, '09:00')).toBe(true) // quinta de manhã -> quinta
    expect(ativa(16, '12:00')).toBe(true) // quarta à tarde -> quinta
    expect(ativa(16, '09:00')).toBe(false) // quarta de manhã -> quarta
    expect(ativa(17, '12:00')).toBe(false) // quinta à tarde -> sexta
    expect(ativa(18, '12:00')).toBe(false) // sexta à tarde -> segunda
    expect(ativa(20, '20:00')).toBe(false) // domingo -> segunda
  })
  it('normaliza dias (únicos, ordenados, só segunda a sexta)', () => expect(normalizeWeekdays([4, 2, 4, 6, 0])).toEqual([2, 4]))
})

describe('Itapira não participa do sistema de carga', () => {
  const days = [1, 2, 3, 4, 5] as const
  it('nunca é carga ativa, em nenhum dia, mesmo cadastrada em todos', () => {
    const itapira = { name: 'Itapira', weekdays: [1, 2, 3, 4, 5] as (1 | 2 | 3 | 4 | 5)[] }
    for (const d of days) { expect(isCityOnCargo(itapira, d)).toBe(false); expect(citiesOnCargo([itapira], d)).toEqual([]) }
  })
  it('vale para variações de maiúsculas, espaços extras e acentos', () => {
    for (const name of ['Itapira', 'itapira', 'ITAPIRA', '  Itapira ', 'Itapira  ', 'ítapira']) expect(isCityExcludedFromCargo({ name }), name).toBe(true)
  })
  it('não afeta outras cidades (inclusive nomes parecidos)', () => {
    for (const name of ['Monte Sião', 'Jacutinga', 'Itapirapuã', 'Itapira do Sul']) expect(isCityExcludedFromCargo({ name }), name).toBe(false)
    const outras = [{ name: 'Monte Sião', weekdays: [2] }, { name: 'Itapira', weekdays: [2] }, { name: 'Jacutinga', weekdays: [2] }] as { name: string; weekdays: (1 | 2 | 3 | 4 | 5)[] }[]
    expect(citiesOnCargo(outras, 2).map((c) => c.name)).toEqual(['Monte Sião', 'Jacutinga'])
  })
  it('a carga vigente da segunda não inclui a Itapira, mas o cadastro dela continua com os dias salvos', () => {
    const cadastro = [{ id: 'k1', name: 'Itapira', weekdays: [1] as (1 | 2 | 3 | 4 | 5)[] }]
    expect(citiesOnCargo(cadastro, at(18, '12:00'))).toEqual([]) // sexta 12:00 -> carga de segunda
    expect(cadastro[0]).toEqual({ id: 'k1', name: 'Itapira', weekdays: [1] }) // nada foi alterado/excluído
  })
})

describe('migração de dia único -> vários dias', () => {
  it('converte weekday em weekdays sem perder nem duplicar cidades', () => {
    const legacy = {
      people: [{ id: 'p', name: 'A', city: 'Itapira', tagIds: [], status: 'pronto' as const, createdAt: 5, notes: 'n', imageId: 'x' }],
      tags: [], positions: {},
      clients: [{ id: 'c1', name: 'A', cityId: 'k1' }],
      cityRecords: [{ id: 'k1', name: 'Itapira', weekday: 3 }, { id: 'k2', name: 'Monte Sião', weekday: 2 }] as never
    }
    const out = withRegistry(legacy)
    expect(out.cityRecords).toEqual([{ id: 'k1', name: 'Itapira', weekdays: [3] }, { id: 'k2', name: 'Monte Sião', weekdays: [2] }])
    expect(withRegistry(out).cityRecords).toEqual(out.cityRecords) // idempotente
    expect(out.people[0]).toMatchObject({ status: 'pronto', createdAt: 5, notes: 'n', imageId: 'x' })
    expect(out.clients).toHaveLength(1)
  })
})

describe('data/hora de finalização', () => {
  it('mostra no fuso de São Paulo', () => {
    expect(formatDateTimeSP(new Date('2026-12-16T17:45:00-03:00').getTime())).toBe('16/12/2026 às 17:45')
    expect(formatDateTimeSP(Date.UTC(2026, 11, 16, 20, 45))).toBe('16/12/2026 às 17:45')
  })
})

import { normalizeUsers } from '../services/userService'
import { userCan, noPermissions } from './permissions'

describe('permissões', () => {
  const user = (p: Partial<{ addPerson: boolean; manageTags: boolean; changeStatus: boolean }>) => ({ id: 'u', name: 'J', username: 'j', password: 'x', role: 'user' as const, permissions: { ...noPermissions(), ...p } })
  it('permissões são independentes e individuais', () => {
    const joao = user({ manageTags: true })
    expect(userCan(joao, 'manageTags')).toBe(true)
    expect(userCan(joao, 'addPerson')).toBe(false)
    expect(userCan(joao, 'changeStatus')).toBe(false)
    expect(userCan(user({ changeStatus: true }), 'changeStatus')).toBe(true)
    expect(userCan(user({ changeStatus: true }), 'manageTags')).toBe(false)
    expect(userCan(user({}), 'manageTags')).toBe(false)
    expect(userCan(null, 'addPerson')).toBe(false)
  })
  it('administrador principal tem acesso total mesmo com permissões zeradas', () => {
    expect(userCan({ ...user({}), role: 'admin' }, 'addPerson')).toBe(true)
    expect(userCan({ ...user({}), role: 'admin' }, 'manageTags')).toBe(true)
    expect(userCan({ ...user({}), role: 'admin' }, 'changeStatus')).toBe(true)
  })
  it('migração: admin ganha role e tudo; usuários antigos mantêm o que já podiam; nada é duplicado/perdido', () => {
    const out = normalizeUsers([
      { id: 'user-admin', name: 'Administrador', username: 'admin', password: 'admin' },
      { id: 'u2', name: 'Maria', username: 'maria', password: '1234' }
    ])
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ role: 'admin', permissions: { addPerson: true, manageTags: true, changeStatus: true } })
    expect(out[1]).toMatchObject({ role: 'user', permissions: { addPerson: true, manageTags: true, changeStatus: true }, password: '1234' })
    expect(normalizeUsers(out)).toEqual(out) // idempotente
  })
  it('sempre existe um administrador', () => {
    expect(normalizeUsers([{ id: 'a', name: 'A', username: 'a', password: 'x', role: 'user', permissions: noPermissions() }])[0].role).toBe('admin')
    expect(normalizeUsers(null)[0]).toMatchObject({ username: 'admin', role: 'admin' })
  })
})

describe('migração da permissão "changeStatus"', () => {
  it('usuário já configurado mantém o que tinha e não perde a capacidade de mudar status', () => {
    const [, joao] = normalizeUsers([
      { id: 'user-admin', name: 'A', username: 'admin', password: 'x', role: 'admin', permissions: { addPerson: true, manageTags: true } as never },
      { id: 'j', name: 'João', username: 'joao', password: 'x', role: 'user', permissions: { addPerson: false, manageTags: true } as never }
    ])
    expect(joao.permissions).toEqual({ addPerson: false, manageTags: true, changeStatus: true, manageClients: false, manageCities: false, editOrders: false, deleteOrders: false })
  })
  it('valor já salvo para changeStatus é respeitado', () => {
    const [u] = normalizeUsers([{ id: 'u', name: 'U', username: 'u', password: 'x', role: 'user', permissions: { addPerson: true, manageTags: true, changeStatus: false } }, { id: 'user-admin', name: 'A', username: 'a', password: 'x' }])
    expect(u.permissions.changeStatus).toBe(false)
  })
})

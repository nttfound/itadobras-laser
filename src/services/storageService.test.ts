// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { storageService } from './storageService'
import { userService } from './userService'
import { CorruptDataError, hasSaveError, retryFailedSaves } from './safeStorage'
import { createSeedData } from '../utils/seedData'
import { checkLocalData } from '../components/system/DataGuard'

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('proteção dos dados locais', () => {
  it('sem nada salvo é primeiro uso', () => {
    expect(storageService.loadData()).toBeNull()
    expect(userService.loadUsers()[0].username).toBe('admin')
    expect(checkLocalData()).toBeNull()
  })

  it.each(['{quebrado', '', 'null', '[]', '{"people":[null],"tags":[],"positions":{}}', '{"people":[],"tags":[]}'])(
    'dados ilegíveis (%s) não viram "vazio" nem são sobrescritos', (raw) => {
      localStorage.setItem('vcm:data:v1', raw)
      expect(() => storageService.loadData()).toThrow(CorruptDataError)
      expect(checkLocalData()).toContain('vcm:data:v1')
      expect(localStorage.getItem('vcm:data:v1')).toBe(raw)
    })

  it.each(['{quebrado', '{}', '[null]', '[{"id":"u1"}]'])('usuários ilegíveis (%s) não voltam para admin/admin', (raw) => {
    localStorage.setItem('vcm:users:v1', raw)
    expect(() => userService.loadUsers()).toThrow(CorruptDataError)
    expect(checkLocalData()).toContain('vcm:users:v1')
    expect(localStorage.getItem('vcm:users:v1')).toBe(raw)
  })

  it('formato antigo (sem clientes e cidades) continua aceito', () => {
    localStorage.setItem('vcm:data:v1', JSON.stringify({ people: [{ id: 'p1', name: 'Ana', city: 'Itapira', tagIds: [] }], tags: [], positions: {} }))
    localStorage.setItem('vcm:users:v1', JSON.stringify([{ id: 'user-admin', username: 'admin', password: 'x' }]))
    expect(checkLocalData()).toBeNull()
  })
})

describe('erros ao salvar', () => {
  it('falha fica registrada e a nova tentativa grava o conteúdo', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const data = createSeedData()
    expect(storageService.saveData(data)).toBe(false)
    expect(hasSaveError()).toBe(true)
    spy.mockRestore()
    retryFailedSaves()
    expect(hasSaveError()).toBe(false)
    expect(storageService.loadData()?.people).toHaveLength(data.people.length)
  })
})

import { describe, expect, it } from 'vitest'
import { countUnread, isMine } from './chat'
import type { ChatMessage } from '../types'

const m = (id: string, userId: string, deviceId: string): ChatMessage => ({ id, userId, deviceId, userName: userId, text: id, ts: 1 })
describe('chat (exibição)', () => {
  it('"minha" exige mesmo usuário E mesmo computador (admin existe em todos os PCs)', () => {
    expect(isMine(m('1', 'user-admin', 'A'), 'user-admin', 'A')).toBe(true)
    expect(isMine(m('1', 'user-admin', 'B'), 'user-admin', 'A')).toBe(false)
  })
  it('conta só as não lidas de outras pessoas', () => {
    const list = [m('1', 'x', 'B'), m('2', 'me', 'A'), m('3', 'x', 'B'), m('4', 'y', 'C')]
    expect(countUnread(list, null, 'me', 'A')).toBe(3)
    expect(countUnread(list, '2', 'me', 'A')).toBe(2)
    expect(countUnread(list, '4', 'me', 'A')).toBe(0)
    expect(countUnread(list, 'sumiu-na-limpeza', 'me', 'A')).toBe(3)
  })
})

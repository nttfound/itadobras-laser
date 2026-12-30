import { describe, expect, it } from 'vitest'
import { isMine } from './chat'
import type { ChatMessage } from '../types'

const m = (id: string, userId: string, deviceId: string): ChatMessage => ({ id, userId, deviceId, userName: userId, text: id, ts: 1 })
describe('chat (exibição)', () => {
  it('"minha" exige mesmo usuário E mesmo computador (admin existe em todos os PCs)', () => {
    expect(isMine(m('1', 'user-admin', 'A'), 'user-admin', 'A')).toBe(true)
    expect(isMine(m('1', 'user-admin', 'B'), 'user-admin', 'A')).toBe(false)
  })
})

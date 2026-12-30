import type { ChatMessage } from '../types'

/** Horário no relógio local do computador (HH:mm). */
export const chatTime = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/** "Minha" mensagem = mesmo usuário NESTE computador (o admin existe em todos os PCs com o mesmo id). */
export const isMine = (m: ChatMessage, userId: string, deviceId: string) => m.userId === userId && m.deviceId === deviceId

/** Quantas mensagens de outras pessoas chegaram depois da última vista. */
export function countUnread(messages: ChatMessage[], lastSeenId: string | null, userId: string, deviceId: string): number {
  const from = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0
  return messages.slice(from).filter((m) => !isMine(m, userId, deviceId)).length
}

export const STATUS_TEXT = { online: 'Conectado', connecting: 'Conectando…', offline: 'Sem conexão', error: 'Erro' } as const

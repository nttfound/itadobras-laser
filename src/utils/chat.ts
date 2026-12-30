import type { ChatMessage } from '../types'

/** Horário no relógio local do computador (HH:mm). */
export const chatTime = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/** "Minha" mensagem = mesmo usuário NESTE computador (o admin existe em todos os PCs com o mesmo id). */
export const isMine = (m: ChatMessage, userId: string, deviceId: string) => m.userId === userId && m.deviceId === deviceId

export const STATUS_TEXT = { online: 'Conectado', connecting: 'Conectando…', offline: 'Sem conexão', error: 'Erro' } as const

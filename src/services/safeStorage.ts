/**
 * Acesso ao localStorage sem perder dados: leitura que distingue "não existe" de "ilegível"
 * e gravação cuja falha fica visível (e pode ser repetida).
 */
export class CorruptDataError extends Error {
  constructor(readonly key: string, reason: string) {
    super(`Dados locais ilegíveis (${key}): ${reason}`)
    this.name = 'CorruptDataError'
  }
}

/** undefined = a chave não existe. Qualquer outro problema lança CorruptDataError (nunca vira "vazio"). */
export function readJson(key: string): unknown {
  let raw: string | null
  try { raw = localStorage.getItem(key) } catch { throw new CorruptDataError(key, 'não foi possível ler o armazenamento') }
  if (raw === null) return undefined
  try { return JSON.parse(raw) } catch { throw new CorruptDataError(key, 'conteúdo não é um JSON válido') }
}

export const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Gravações que falharam (a última tentativa de cada chave). */
const failed = new Map<string, () => void>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** value null = remover a chave. Retorna false se não gravou. */
export function safeWrite(key: string, value: string | null): boolean {
  const write = () => (value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value))
  try {
    write()
    if (failed.delete(key)) notify()
    return true
  } catch (e) {
    console.error('Falha ao salvar dados locais', key, e)
    failed.set(key, () => void safeWrite(key, value))
    notify()
    return false
  }
}

export const hasSaveError = () => failed.size > 0
export const retryFailedSaves = () => { for (const retry of [...failed.values()]) retry() }
export const subscribeSaveStatus = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

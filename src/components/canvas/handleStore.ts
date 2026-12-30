import { useSyncExternalStore } from 'react'

/**
 * Quais pontos de conexão (t/r/b/l) cada nó usa neste momento, derivado das arestas.
 * Fica fora do estado dos nós para não re-renderizar o canvas a cada quadro do arraste:
 * cada nó assina apenas a própria string e só re-renderiza quando ela muda.
 */
let used = new Map<string, string>()
const listeners = new Set<() => void>()

export function setUsedHandles(next: Map<string, string>): void {
  let changed = next.size !== used.size
  if (!changed) for (const [k, v] of next) if (used.get(k) !== v) { changed = true; break }
  if (!changed) return
  used = next
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useUsedHandles = (nodeId: string): string => useSyncExternalStore(subscribe, () => used.get(nodeId) ?? '')

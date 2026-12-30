import type { Edge, Node } from '@xyflow/react'
import type { Graph, WorkflowData } from '../types'
import { SIZES, centerOf, isCityId } from './graphUtils'
import { isCityExcludedFromCargo } from './cargo'

/** activeCityIds: cidades com a carga vigente (destaque adicional; a cor da cidade não muda). */
export function buildFlowNodes(data: WorkflowData, graph: Graph, activeCityIds: Set<string> = new Set()): Node[] {
  const anyActive = graph.cities.some((c) => activeCityIds.has(c.id))
  const tagMap = new Map(data.tags.map((t) => [t.id, t]))
  const cityMap = new Map(graph.cities.map((c) => [c.id, c]))
  const cityNodes: Node[] = graph.cities.map((city) => ({
    id: city.id, type: 'city', position: data.positions[city.id], data: { city, cargo: activeCityIds.has(city.id) ? 'active' : isCityExcludedFromCargo(city) ? 'none' : anyActive ? 'dim' : 'none' }, deletable: false, draggable: false // cidades ficam fixas
  }))
  const personNodes: Node[] = data.people.map((person) => {
    const city = graph.cities.find((c) => c.personIds.includes(person.id)) ?? cityMap.get(person.city)
    return {
      id: person.id, type: 'person', position: data.positions[person.id],
      data: {
        person, color: city?.color ?? '#94a3b8',
        tags: person.tagIds.map((id) => tagMap.get(id)).filter(Boolean)
      }
    }
  })
  return [...cityNodes, ...personNodes]
}

/** As arestas escolhem o lado mais próximo de cada nó, então acompanham o arraste. */
export function buildFlowEdges(nodes: Node[], graph: Graph): Edge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const colorOf = new Map(graph.cities.map((c) => [c.id, c.color]))
  const edges: Edge[] = []
  for (const r of graph.relations) {
    const s = byId.get(r.source)
    const t = byId.get(r.target)
    if (!s || !t) continue
    const sc = centerOf(s.id, s.position)
    const tc = centerOf(t.id, t.position)
    const dx = tc.x - sc.x
    const dy = tc.y - sc.y
    const a = isCityId(s.id) ? SIZES.city : SIZES.person
    const b = isCityId(t.id) ? SIZES.city : SIZES.person
    // Escolhe o eixo em que os cartões estão realmente separados (evita laços quando se sobrepõem em um eixo).
    const gapX = Math.abs(dx) - (a.w + b.w) / 2
    const gapY = Math.abs(dy) - (a.h + b.h) / 2
    // Hierarquia vertical sempre que houver separação vertical; lateral só se estiverem lado a lado.
    const horizontal = gapY < 0 && gapX > gapY
    const sourceHandle = horizontal ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'b' : 't'
    const targetHandle = horizontal ? (dx > 0 ? 'l' : 'r') : dy > 0 ? 't' : 'b'
    edges.push({
      id: r.id, source: r.source, target: r.target, sourceHandle, targetHandle,
      animated: !!(s.selected || t.selected),
      style: { stroke: colorOf.get(r.cityId) ?? '#94a3b8', strokeWidth: 2 },
      selectable: false, focusable: false, deletable: false
    })
  }
  return edges
}

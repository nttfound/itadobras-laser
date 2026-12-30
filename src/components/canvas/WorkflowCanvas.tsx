import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background, BackgroundVariant, ReactFlow, SelectionMode, useNodesInitialized, useNodesState, useReactFlow,
  type Node, type NodeMouseHandler, type OnNodeDrag
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Check, Cog, Crosshair, Pencil, Trash2, Users } from 'lucide-react'
import type { FocusRequest, Graph, Mode, Person, Point, ProductionStatus, WorkflowData } from '../../types'
import { buildFlowEdges, buildFlowNodes } from '../../utils/canvasUtils'
import { storageService } from '../../services/storageService'
import ContextMenu, { type MenuItem } from '../menus/ContextMenu'
import PersonNode from './PersonNode'
import { setUsedHandles } from './handleStore'
import CityNode from './CityNode'

const nodeTypes = { person: PersonNode, city: CityNode }
const savedViewport = storageService.loadViewport()

interface Props {
  data: WorkflowData
  graph: Graph
  mode: Mode
  focus: FocusRequest | null
  onMove: (positions: Record<string, Point>) => void
  onEdit: (p: Person) => void
  /** Pede a exclusão (a confirmação e a exclusão de fato acontecem no App). */
  onDelete: (ids: string[]) => void
  onSetStatus: (id: string, status: ProductionStatus) => void
  /** Permissão "Alterar Status": sem ela as opções Produzindo/Pronto nem aparecem no menu. */
  canChangeStatus: boolean
  canEditOrders: boolean
  canDeleteOrders: boolean
  activeCityIds: Set<string>
  /** false quando outra aba está visível: o canvas fica montado, mas não reage ao teclado. */
  active: boolean
}

export default function WorkflowCanvas({ data, graph, mode, focus, onMove, onEdit, onDelete, onSetStatus, canChangeStatus, canEditOrders, canDeleteOrders, activeCityIds, active }: Props) {
  const { fitView } = useReactFlow()
  const initial = useRef<Node[] | undefined>(undefined)
  if (!initial.current) initial.current = buildFlowNodes(data, graph, activeCityIds)
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(initial.current)
  const initialized = useNodesInitialized()
  const fitted = useRef(false)
  // Ajuste inicial só depois que todos os nós foram medidos (senão o enquadramento sai errado).
  useEffect(() => {
    if (!initialized || fitted.current) return
    fitted.current = true
    if (!savedViewport) void fitView({ padding: '15%' })
  }, [initialized, fitView])
  const [menu, setMenu] = useState<{ x: number; y: number; node: Node } | null>(null)

  // Reconstrói apenas quando o modelo muda (preserva a seleção atual).
  useEffect(() => {
    setNodes((prev) => {
      const sel = new Set(prev.filter((n) => n.selected).map((n) => n.id))
      return buildFlowNodes(data, graph, activeCityIds).map((n) => ({ ...n, selected: sel.has(n.id) }))
    })
  }, [data, graph, activeCityIds, setNodes])

  const edges = useMemo(() => buildFlowEdges(nodes, graph), [nodes, graph])

  // Mostra só os pontos de conexão em uso (acompanha o arraste, pois o lado muda com a posição).
  useEffect(() => {
    const sides = new Map<string, Set<string>>()
    const add = (id: string, h?: string | null) => { if (h) (sides.get(id) ?? sides.set(id, new Set()).get(id)!).add(h) }
    for (const e of edges) { add(e.source, e.sourceHandle); add(e.target, e.targetHandle) }
    setUsedHandles(new Map([...sides].map(([id, set]) => [id, [...set].sort().join(',')])))
  }, [edges])

  const focusIds = useCallback((ids: string[], select = false) => {
    if (select) setNodes((ns) => ns.map((n) => ({ ...n, selected: ids.includes(n.id) })))
    setTimeout(() => void fitView({ nodes: ids.map((id) => ({ id })), padding: '25%', duration: 600, maxZoom: 1.1 }), 80)
  }, [fitView, setNodes])

  useEffect(() => { if (focus) focusIds(focus.ids, focus.select) }, [focus, focusIds])

  const persistMoved = useCallback((dragged: Node[]) => {
    const moved: Record<string, Point> = {}
    for (const n of dragged) if (n.type === 'person') moved[n.id] = n.position // cidades nunca mudam de lugar
    onMove(moved)
  }, [onMove])
  const handleDragStop: OnNodeDrag = useCallback((_e, _n, dragged) => persistMoved(dragged), [persistMoved])

  const onNodeContextMenu: NodeMouseHandler = useCallback((e, node) => {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, node })
  }, [])

  const menuItems = (node: Node): MenuItem[] => {
    if (node.type === 'person') {
      const person = data.people.find((p) => p.id === node.id)
      if (!person) return []
      return [
        ...(canEditOrders ? [{ label: 'Editar', icon: <Pencil size={15} />, onClick: () => onEdit(person) }] : []),
        ...(canChangeStatus ? ([
          { separator: true },
          { label: 'Produzindo', icon: <Cog size={15} />, disabled: person.status === 'produzindo', onClick: () => onSetStatus(person.id, 'produzindo') },
          { label: 'Pronto', icon: <Check size={15} />, onClick: () => onSetStatus(person.id, 'pronto') }
        ] as MenuItem[]) : []),
        ...(canDeleteOrders ? [{ separator: true } as MenuItem, { label: 'Excluir', icon: <Trash2 size={15} />, danger: true, onClick: () => onDelete([person.id]) }] : [])
      ]
    }
    const city = graph.cities.find((c) => c.id === node.id)
    if (!city) return []
    return [
      { label: 'Visualizar pessoas conectadas', icon: <Users size={15} />, onClick: () => focusIds([city.id, ...city.personIds], true) },
      { label: 'Centralizar no canvas', icon: <Crosshair size={15} />, onClick: () => focusIds([city.id]) }
    ]
  }

  return (
    <div className="h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={handleDragStop}
        onSelectionDragStop={(_e, dragged) => persistMoved(dragged)}
        // Tecla Delete: o React Flow removeria os nós na hora; aqui cancelamos e pedimos confirmação.
        onBeforeDelete={async ({ nodes: toDelete }) => {
          const ids = toDelete.filter((n) => n.type === 'person').map((n) => n.id)
          if (ids.length) onDelete(ids)
          return false
        }}
        onNodeContextMenu={onNodeContextMenu}
        onPaneContextMenu={(e) => { e.preventDefault(); setMenu(null) }}
        onPaneClick={() => setMenu(null)}
        onMoveEnd={(_e, vp) => storageService.saveViewport(vp)}
        defaultViewport={savedViewport ?? undefined}
        minZoom={0.1}
        maxZoom={2}
        panOnDrag={mode === 'pan' ? true : [1]}
        selectionOnDrag={mode === 'select'}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={['Control', 'Meta']}
        deleteKeyCode={active ? ['Delete'] : null}
        zoomOnDoubleClick={false}
        nodesConnectable={false}
        edgesFocusable={false}
        elevateNodesOnSelect
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} color="var(--vcm-dot)" />
      </ReactFlow>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.node)} onClose={() => setMenu(null)} />}
    </div>
  )
}

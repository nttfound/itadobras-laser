import { Fragment, memo } from 'react'
import { Handle, Position, useNodeId } from '@xyflow/react'
import { useUsedHandles } from './handleStore'

const SIDES = [['t', Position.Top], ['r', Position.Right], ['b', Position.Bottom], ['l', Position.Left]] as const

/**
 * Pontos de conexão nos quatro lados (sempre no DOM, para o sistema de conexões poder usá-los),
 * mas só ficam visíveis os que alguma conexão está usando. Cada lado tem source+target sobrepostos.
 */
function NodeHandles() {
  const id = useNodeId() ?? ''
  const used = useUsedHandles(id).split(',')
  return (
    <>
      {SIDES.map(([side, pos]) => {
        const cls = `vcm-handle${used.includes(side) ? ' vcm-handle-on' : ''}`
        return (
          <Fragment key={side}>
            <Handle id={side} type="source" position={pos} className={cls} isConnectable={false} />
            <Handle id={side} type="target" position={pos} className={cls} isConnectable={false} />
          </Fragment>
        )
      })}
    </>
  )
}
export default memo(NodeHandles)

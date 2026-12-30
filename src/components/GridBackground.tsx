import { useId } from 'react'

/**
 * Grade de pontos das abas Pronto/Carga, desenhada em SVG com a MESMA geometria do <Background variant="dots">
 * do React Flow usado na aba Principal (gap 22, círculo de diâmetro 1,5, centro em 11,75 como no RF, mesma cor), para ficarem idênticas.
 */
export default function GridBackground() {
  const id = useId()
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      <pattern id={id} x="0" y="0" width="22" height="22" patternUnits="userSpaceOnUse">
        <circle cx="11.75" cy="11.75" r="0.75" style={{ fill: 'var(--vcm-dot)' }} />
      </pattern>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}

import type { PointerEvent as ReactPointer } from 'react'
import type { Drawing } from './geometry'
import { color, type Palette } from './palette'
import { clamp } from './model'
import { frame, half, project, type Camera, type Size } from './viewport'

export function Navigator({
  scene,
  p,
  camera,
  size,
  onPan,
}: {
  scene: Drawing
  p: Palette
  camera: Camera
  size: Size
  onPan: (camera: Camera) => void
}) {
  const bounds = scene.bounds
  const small = size.width < 580
  const width = small ? 104 : 154,
    height = small ? 66 : 91
  const ratio = Math.min((width - 9) / bounds.w, (height - 9) / bounds.h)
  const left = (width - bounds.w * ratio) / 2,
    top = (height - bounds.h * ratio) / 2
  const origin = project(camera, { x: 0, y: 0 })
  const visible = {
    x: left + (origin.x - bounds.x) * ratio,
    y: top + (origin.y - bounds.y) * ratio,
    width: (size.width * ratio) / camera.scale,
    height: (size.height * ratio) / camera.scale,
  }
  if (!scene.nodes.length || size.height < 265) return null
  if (
    visible.width > bounds.w * ratio &&
    visible.height > bounds.h * ratio &&
    visible.x <= left &&
    visible.x + visible.width >= width - left &&
    visible.y <= top &&
    visible.y + visible.height >= height - top
  )
    return null
  const pan = (e: ReactPointer<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = clamp((e.clientX - rect.left - left) / ratio, 0, bounds.w)
    const y = clamp((e.clientY - rect.top - top) / ratio, 0, bounds.h)
    onPan(frame(camera.scale, { x: x + bounds.x, y: y + bounds.y }, half(size)))
  }
  return (
    <svg
      className="lyb-map"
      aria-label="缩略导航"
      width={width}
      height={height}
      style={{ background: p.paper }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pan(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) pan(e)
      }}
    >
      <g transform={`translate(${left} ${top}) scale(${ratio}) translate(${-bounds.x} ${-bounds.y})`}>
        {scene.connectors.map((c) => (
          <path d={c.path} key={c.edge.id} stroke={p.edge} strokeWidth={0.75 / ratio} fill="none" />
        ))}
        {scene.nodes.map((n) => (
          <rect
            key={n.item.id}
            x={n.x}
            y={n.y}
            width={n.w}
            height={n.h}
            fill={color(p, n.item.tone)}
            opacity={0.66}
            rx={Math.min(14, n.h / 3)}
          />
        ))}
      </g>
      <rect {...visible} fill={p.focus} opacity={0.1} />
      <rect {...visible} stroke={p.focus} strokeWidth={1.6} fill="none" rx={2} />
    </svg>
  )
}

import { LinkArt } from './Art'
import type { BoardData, Bounds, Choice, Point } from './contracts'
import { center, cubic, port, type Drawing } from './geometry'
import { palettes } from './palette'

interface OverlayProps {
  scene: Drawing
  data: BoardData
  choice: Choice
  scale: number
  marquee?: Bounds
  thread?: { from: string; to: Point; over?: string }
  from?: string
  handles: boolean
}
export function Selection({ scene, data, choice, scale, marquee, thread, from, handles }: OverlayProps) {
  const p = palettes[data.theme]
  const focus = p.focus
  const source = thread ? scene.byId.get(thread.from) : undefined
  const selectedEdge = scene.connectors.find((c) => c.edge.id === choice.edge)
  const ids = new Set(choice.nodes)
  const gantt = data.layout === 'gantt'
  const overlay = (box: Bounds, offset: number, dash = false) => (
    <rect
      x={box.x - offset}
      y={box.y - offset}
      width={box.w + offset * 2}
      height={box.h + offset * 2}
      stroke={focus}
      strokeWidth={1.8 / scale}
      strokeDasharray={dash ? `${5 / scale} ${3 / scale}` : undefined}
      fill="none"
      rx={Math.min(13, 9 / scale)}
      pointerEvents="none"
    />
  )
  const active = scene.groups.find((g) => g.group.id === choice.group)
  return (
    <g>
      {selectedEdge && <LinkArt connector={selectedEdge} p={p} focus />}
      {active && overlay(active.box, 5 / scale)}
      {scene.nodes
        .filter((n) => ids.has(n.item.id) || n.item.id === thread?.over || n.item.id === from)
        .map((n) => {
          const selected = ids.has(n.item.id)
          const alone = selected && choice.nodes.length === 1 && !choice.group
          return (
            <g key={n.item.id}>
              {overlay(n, 4 / scale, !selected)}
              {alone && handles && scale * n.h >= 29 && (
                <>
                  {(gantt ? (['right'] as const) : (['left', 'right', 'top', 'bottom'] as const)).map(
                    (side) => {
                      const at = port(n, side)
                      return (
                        <g key={side} data-handle={gantt ? 'duration' : 'link'} data-node={n.item.id}>
                          <circle
                            cx={at.x}
                            cy={at.y}
                            r={5.2 / scale}
                            fill={p.paper}
                            stroke={focus}
                            strokeWidth={1.8 / scale}
                          />
                          <circle cx={at.x} cy={at.y} r={11 / scale} fill="transparent" />
                        </g>
                      )
                    },
                  )}
                </>
              )}
            </g>
          )
        })}
      {source && thread && (
        <path
          d={cubic(center(source), thread.to)}
          stroke={focus}
          strokeWidth={2 / scale}
          strokeDasharray={`${6 / scale} ${4 / scale}`}
          fill="none"
          pointerEvents="none"
        />
      )}
      {marquee && (
        <rect
          x={marquee.x}
          y={marquee.y}
          width={marquee.w}
          height={marquee.h}
          fill={focus}
          fillOpacity={0.08}
          stroke={focus}
          strokeWidth={1 / scale}
          pointerEvents="none"
        />
      )}
    </g>
  )
}

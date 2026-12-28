import { useMemo, type Ref } from 'react'
import type { BoardData, Bounds, Point } from './contracts'
import {
  center,
  chart,
  drawing,
  fonts,
  periodLabel,
  shorten,
  type Connector,
  type Drawing,
  type NodeDrawing,
} from './geometry'
import { color, onTone, palettes, tint, type Palette } from './palette'
import { units } from './model'

function Pointer({ tip, previous, ink }: { tip: Point; previous: Point; ink: string }) {
  const angle = (Math.atan2(tip.y - previous.y, tip.x - previous.x) * 180) / Math.PI
  return (
    <path
      d="M0 0 L-10 -4.2 Q-8 0 -10 4.2 Z"
      transform={`translate(${tip.x} ${tip.y}) rotate(${angle})`}
      fill={ink}
    />
  )
}

export function LinkArt({
  connector: c,
  p,
  focus = false,
  editable = false,
}: {
  connector: Connector
  p: Palette
  focus?: boolean
  editable?: boolean
}) {
  const { edge, start, end, label, points } = c
  const ink = focus ? p.focus : p.edge
  const before =
    points
      .slice(0, -1)
      .reverse()
      .find((at) => at.x !== end.x || at.y !== end.y) || start
  const after = points.slice(1).find((at) => at.x !== start.x || at.y !== start.y) || end
  const caption = center(label)
  return (
    <g data-edge={edge.id}>
      {editable && (
        <path data-interaction="" d={c.path} fill="none" stroke="transparent" strokeWidth={18} />
      )}
      <path
        d={c.path}
        fill="none"
        stroke={ink}
        strokeWidth={focus ? 3.3 : 2}
        strokeDasharray={edge.dashed ? '7 6' : undefined}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {edge.arrow !== 'none' && <Pointer tip={end} previous={before} ink={ink} />}
      {edge.arrow === 'both' && <Pointer tip={start} previous={after} ink={ink} />}
      {edge.label && (
        <g>
          <rect
            x={label.x}
            y={label.y}
            width={label.w}
            height={label.h}
            rx={6}
            fill={p.paper}
            stroke={focus ? ink : p.line}
          />
          {c.lines.map((line, i) => (
            <text
              key={i}
              x={caption.x}
              y={label.y + 15.4 + i * 16}
              fill={focus ? ink : p.muted}
              fontSize={12}
              fontWeight={550}
              textAnchor="middle"
            >
              {line}
            </text>
          ))}
        </g>
      )}
    </g>
  )
}

function NodeArt({ box, p }: { box: NodeDrawing; p: Palette }) {
  const { item, x, y, w, h, title, notes, size } = box
  const { shape, fill, tone } = item
  const ink = color(p, tone)
  const solid = fill === 'solid' && shape !== 'text'
  const paper = solid
    ? ink
    : fill === 'soft'
      ? tint(p.paper, ink, p === palettes.midnight ? 0.18 : 0.105)
      : p.paper
  const border = solid ? ink : tint(p.paper, ink, fill === 'soft' ? 0.56 : 0.74)
  const text = solid ? onTone(p) : shape === 'text' ? ink : p.ink
  const caption = solid ? text : p.muted
  const start =
    (h - (title.length * 22 + notes.length * 18 + (notes.length ? 6 : 0))) / 2 +
    (shape === 'database' ? 5 : 0)
  return (
    <g data-node={item.id} transform={`translate(${x} ${y})`}>
      <g stroke={border} strokeWidth={1.45} fill={paper}>
        {shape === 'diamond' ? (
          <polygon points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} strokeLinejoin="round" />
        ) : shape === 'ellipse' ? (
          <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} />
        ) : shape === 'database' ? (
          <>
            <path d={`M0 10 C0 -3 ${w} -3 ${w} 10 V${h - 10} C${w} ${h + 3} 0 ${h + 3} 0 ${h - 10} Z`} />
            <path
              d={`M0 10 C0 23 ${w} 23 ${w} 10`}
              stroke={solid ? tint(ink, text, 0.5) : border}
              fill="none"
            />
          </>
        ) : shape === 'note' ? (
          <>
            <path d={`M0 0 H${w - 20} L${w} 20 V${h} H0 Z`} strokeLinejoin="round" />
            <path d={`M${w - 20} 0 V20 H${w}`} fill={tint(paper, text, 0.18)} strokeLinejoin="round" />
          </>
        ) : shape === 'text' ? (
          <rect width={w} height={h} fill="transparent" stroke="none" />
        ) : (
          <rect width={w} height={h} rx={shape === 'pill' ? Math.min(h, w) / 2 : 13} />
        )}
      </g>
      <g textAnchor="middle" fill={text}>
        {title.map((line, i) => (
          <text key={'t' + i} x={w / 2} y={start + 17 + i * 22} fontSize={size} fontWeight={650}>
            {line}
          </text>
        ))}
        {notes.map((line, i) => (
          <text
            key={'s' + i}
            x={w / 2}
            y={start + 22 * title.length + 20 + i * 18}
            fill={caption}
            fontSize={13}
            fontWeight={450}
          >
            {line}
          </text>
        ))}
      </g>
    </g>
  )
}

function Calendar({ data, scene, p }: { data: BoardData; scene: Drawing; p: Palette }) {
  const { grid, periods, nodes } = scene
  const { step, row, left, top } = chart
  return (
    <g>
      <rect x={0} y={0} width={grid.w} height={grid.h} rx={12} fill={p.paper} stroke={p.line} />
      <rect x={0} y={0} width={grid.w} height={top} rx={10} fill={tint(p.paper, p.focus, 0.065)} />
      <text x={18} y={34} fontSize={17} fontWeight={680} fill={p.ink}>
        项目任务
      </text>
      <text x={18} y={59} fontSize={13} fill={p.muted}>
        {periodLabel(data, 0, true)} 起 · 按{units[data.calendar.unit]}
      </text>
      {Array.from({ length: periods }, (_, i) => {
        const x = left + step * i
        return (
          <g key={i}>
            <path d={`M${x} 0 V${grid.h}`} stroke={p.line} />
            <text x={x + step / 2} y={34} textAnchor="middle" fill={p.ink} fontSize={15} fontWeight={620}>
              第 {i + 1} {units[data.calendar.unit]}
            </text>
            <text x={x + step / 2} y={58} textAnchor="middle" fill={p.muted} fontSize={13}>
              {periodLabel(data, i)}
            </text>
          </g>
        )
      })}
      {nodes.map((b, i) => {
        const at = top + i * row
        return (
          <g data-node={b.item.id} key={b.item.id}>
            <rect x={0} y={at} width={left} height={row} fill="transparent" />
            <path d={`M0 ${at} H${grid.w}`} stroke={p.line} />
            <rect x={15} y={at + row / 2 - 9} width={5} height={18} rx={2.5} fill={color(p, b.item.tone)} />
            <text x={31} y={at + (b.item.detail ? 28 : 38)} fontSize={15} fill={p.ink} fontWeight={600}>
              {shorten(b.item.label, 177, 15)}
            </text>
            {b.item.detail && (
              <text x={31} y={at + 49} fontSize={12} fill={p.muted}>
                {shorten(b.item.detail, 177, 12)}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}

function Bar({ box: b, p, unit }: { box: NodeDrawing; p: Palette; unit: string }) {
  const ink = color(p, b.item.tone)
  const percent = b.item.span?.progress || 0
  const length = ((b.w - 16) * percent) / 100
  return (
    <g data-node={b.item.id} transform={`translate(${b.x} ${b.y})`}>
      <rect
        width={b.w}
        height={b.h}
        rx={9}
        fill={tint(p.paper, ink, 0.21)}
        stroke={tint(p.paper, ink, 0.7)}
      />
      {percent > 0 && <rect x={8} y={b.h - 7} width={length} height={4} rx={2} fill={ink} />}
      <text x={b.w / 2} y={21} textAnchor="middle" fontWeight={650} fontSize={13} fill={p.ink}>
        {b.w > 135 ? (b.item.span?.duration || 1) + ' ' + unit + '  ·  ' : ''}
        {percent}%
      </text>
    </g>
  )
}

function Milestones({ scene, p }: { scene: Drawing; p: Palette }) {
  const centers = scene.nodes.map((n) => center(n).x)
  if (!centers.length) return null
  return (
    <g>
      <path
        d={`M${Math.min(...centers) - 36} 0 H${Math.max(...centers) + 36}`}
        stroke={p.edge}
        strokeWidth={2}
      />
      {scene.nodes.map((n, i) => {
        const x = centers[i],
          t = color(p, n.item.tone)
        return (
          <g key={n.item.id} data-node={n.item.id}>
            <path d={`M${x} 0 V${n.y < 0 ? n.y + n.h : n.y}`} stroke={t} fill="none" strokeWidth={1.7} />
            <circle cx={x} cy={0} r={16} fill={t} stroke={p.paper} strokeWidth={3} />
            <text x={x} y={4.5} fontSize={12} fontWeight={650} textAnchor="middle" fill={onTone(p)}>
              {i + 1}
            </text>
          </g>
        )
      })}
    </g>
  )
}

export function Art({
  data,
  scene,
  artRef,
  editable,
}: {
  data: BoardData
  scene: Drawing
  artRef?: Ref<SVGGElement>
  editable?: boolean
}) {
  const p = palettes[data.theme]
  return (
    <g ref={artRef} fontFamily={fonts} style={{ userSelect: 'none' }}>
      {data.layout === 'gantt' && <Calendar data={data} scene={scene} p={p} />}
      {data.layout === 'timeline' && <Milestones scene={scene} p={p} />}
      {scene.groups.map(({ group, box: b }) => {
        const ink = color(p, group.tone)
        return (
          <g key={group.id} data-group={group.id}>
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx={18}
              stroke={tint(p.paper, ink, 0.5)}
              strokeDasharray="6 5"
              strokeWidth={1.4}
              fill={ink}
              fillOpacity={0.048}
            />
            <text x={b.x + 16} y={b.y + 26} fontSize={14} fill={ink} fontWeight={640}>
              {shorten(group.label, b.w - 32, 14)}
            </text>
          </g>
        )
      })}
      {scene.connectors.map((link) => (
        <LinkArt key={link.edge.id} connector={link} p={p} editable={editable} />
      ))}
      {scene.nodes.map((n) =>
        data.layout === 'gantt' ? (
          <Bar key={n.item.id} box={n} p={p} unit={units[data.calendar.unit]} />
        ) : (
          <NodeArt key={n.item.id} box={n} p={p} />
        ),
      )}
    </g>
  )
}

export const viewBox = (b: Bounds) => [b.x, b.y, b.w, b.h].join(' ')
export function Preview({ data }: { data: BoardData }) {
  const scene = useMemo(() => drawing(data), [data])
  return (
    <svg viewBox={viewBox(scene.bounds)} aria-hidden preserveAspectRatio="xMidYMid meet">
      <Art data={data} scene={scene} />
    </svg>
  )
}

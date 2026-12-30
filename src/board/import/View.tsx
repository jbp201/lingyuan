import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronRight, FileCode2, Minus, Plus, Scan, ZoomIn } from 'lucide-react'
import { Art, viewBox } from '../Art'
import type { BoardData, Bounds } from '../contracts'
import { around, center, type Drawing } from '../geometry'
import { clamp, shapes } from '../model'
import { palettes } from '../palette'
import type { Direction, Flow } from './syntax'

export type Part = {
  kind: 'node' | 'edge' | 'group'
  key: string
  name: string
  value: string
  hint: string
  line: number
  bounds: Bounds
  path?: string
}
export function collectParts(flow: Flow, data: BoardData, scene: Drawing): Part[] {
  const parts: Part[] = []
  for (const [i, n] of scene.nodes.entries())
    parts.push({
      kind: 'node',
      key: n.item.id,
      name: n.item.id,
      value: n.item.label,
      line: flow.nodes[i].line,
      bounds: n,
      hint: [shapes[n.item.shape], data.groups.find((g) => g.id === n.item.group)?.label]
        .filter(Boolean)
        .join(' · '),
    })
  for (const [i, c] of scene.connectors.entries()) {
    const e = c.edge
    const arrow = e.arrow === 'both' ? ' ↔ ' : e.arrow === 'none' ? ' — ' : ' → '
    parts.push({
      kind: 'edge',
      key: e.id,
      name: e.from + arrow + e.to,
      value: e.label || '无标注',
      hint:
        (e.dashed ? '虚线' : '实线') +
        (e.arrow === 'end' ? ' · 单向' : e.arrow === 'both' ? ' · 双向' : ' · 无箭头'),
      line: flow.edges[i].line,
      bounds: e.label ? c.label : around([c.start, c.end].map((p) => ({ ...p, w: 1, h: 1 }))),
      path: c.path,
    })
  }
  for (const [i, g] of scene.groups.entries())
    parts.push({
      kind: 'group',
      key: g.group.id,
      name: '分组 ' + (i + 1),
      value: g.group.label,
      hint: g.members.length + ' 个节点',
      line: flow.groups[i].line,
      bounds: g.box,
    })
  return parts
}

export function List({
  parts,
  focus,
  locate,
}: {
  parts: Part[]
  focus: (p: Part) => void
  locate: (line: number) => void
}) {
  return (
    <div className="lyflow-list">
      {(['node', 'edge', 'group'] as const).map((kind) => {
        const rows = parts.filter((p) => p.kind === kind)
        if (!rows.length) return null
        return (
          <section key={kind}>
            <h3>
              {kind === 'node' ? '节点' : kind === 'edge' ? '连线' : '分组'} · {rows.length}
            </h3>
            {rows.map((row) => (
              <div className="lyflow-row" key={row.key}>
                <button type="button" className="lyflow-see" title="在图中查看" onClick={() => focus(row)}>
                  <b>{row.name}</b>
                  <span>
                    {row.value}
                    <small>{row.hint}</small>
                  </span>
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  className="text-btn"
                  aria-label={'定位 ' + row.name + ' 源码行'}
                  onClick={() => locate(row.line)}
                >
                  第 {row.line} 行
                </button>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

/** Tall diagrams leave room alongside the drawing for readable links. */
export function Highlights({
  parts,
  scene,
  focus,
}: {
  parts: Part[]
  scene: Drawing
  focus: (p: Part) => void
}) {
  const marked = scene.connectors.filter((c) => c.edge.label)
  const rows = marked.length
    ? marked.slice(0, 4).map((c) => {
        const e = c.edge
        const arrow = e.arrow === 'both' ? ' ↔ ' : e.arrow === 'none' ? ' — ' : ' → '
        return {
          item: parts.find((p) => p.kind === 'edge' && p.key === e.id)!,
          name: e.label,
          summary: scene.byId.get(e.from)!.item.label + arrow + scene.byId.get(e.to)!.item.label,
        }
      })
    : parts
        .filter((p) => p.kind === 'node')
        .slice(0, 4)
        .map((p) => ({ item: p, name: p.value, summary: p.hint }))
  return (
    <section className="lyflow-fast">
      <h3>{marked.length ? '连线标注' : '节点速览'}</h3>
      {rows.map((row) => (
        <button key={row.item.key} type="button" onClick={() => focus(row.item)}>
          <span>
            <b>{row.name}</b>
            <small>{row.summary}</small>
          </span>
          <ZoomIn size={15} />
        </button>
      ))}
      <small>点击聚焦，完整清单见「核对关系」。</small>
    </section>
  )
}

type Props = {
  data: BoardData
  scene: Drawing
  parts: Part[]
  direction: Direction
  art: RefObject<SVGGElement | null>
  initial?: Part
  locate: (line: number) => void
}
export function Canvas({ data, scene, parts, direction, art, initial, locate }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [picked, pick] = useState(initial)
  const [size, resize] = useState({ w: 0, h: 0 })
  const [manual, change] = useState<number | undefined>(initial ? 1 : undefined)
  const { bounds } = scene
  const fit =
    size.w && size.h
      ? Math.min(1.25, (size.w - 3) / bounds.w, (size.h - 3) / bounds.h)
      : Math.min(1, 640 / bounds.w, 360 / bounds.h)
  // Show the full diagram at desktop widths when labels remain readable.
  const legible = size.w >= 680 ? 0.5 : 0.6
  const zoomed = manual ?? (size.w && fit < legible ? 0.83 : 0)
  const scale = zoomed ? clamp(zoomed, Math.min(fit, 0.1), 2.4) : fit
  const p = palettes[data.theme]
  const pointer = useRef<
    { id: number; left: number; top: number; x: number; y: number; drag: boolean } | undefined
  >(undefined)
  const desired = useRef<{ x: number; y: number } | undefined>(undefined)
  const moved = useRef(false)
  const at = (item: Part) => center(item.bounds)
  const zoom = (next: number) => {
    const frame = host.current
    if (next && frame && zoomed) {
      const w = frame.clientWidth,
        h = frame.clientHeight
      desired.current = {
        x: bounds.x + (frame.scrollLeft + w / 2 - Math.max(0, w - bounds.w * scale) / 2) / scale,
        y: bounds.y + (frame.scrollTop + h / 2 - Math.max(0, h - bounds.h * scale) / 2) / scale,
      }
    } else desired.current = undefined
    change(next ? clamp(next, Math.min(fit, 0.1), 2.4) : 0)
    if (!next) pick(undefined)
  }
  useLayoutEffect(() => {
    const frame = host.current
    if (!frame) return
    const measure = () => {
      if (frame.clientWidth < 8 || frame.clientHeight < 8) return
      // Measure the border box so scrollbars cannot cause an endless fit loop.
      const w = frame.offsetWidth - 8,
        h = frame.offsetHeight - 8
      resize((old) => (old.w === w && old.h === h ? old : { w, h }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(frame, { box: 'border-box' })
    measure()
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const frame = host.current
    if (!frame || !size.w) return
    const point = desired.current || (picked ? at(picked) : undefined)
    desired.current = undefined
    if (zoomed && point) {
      frame.scrollLeft = (point.x - bounds.x) * scale - frame.clientWidth / 2
      frame.scrollTop = (point.y - bounds.y) * scale - frame.clientHeight / 2
    } else if (!zoomed) {
      frame.scrollTop = 0
      frame.scrollLeft = 0
    } else {
      const first = center(
        scene.nodes.find((n) => !data.edges.some((e) => e.to === n.item.id)) || scene.nodes[0],
      )
      frame.scrollLeft =
        direction === 'RL'
          ? frame.scrollWidth
          : direction === 'LR'
            ? 0
            : (first.x - bounds.x) * scale - frame.clientWidth / 2
      frame.scrollTop =
        direction === 'BT'
          ? frame.scrollHeight
          : direction === 'TD'
            ? 0
            : (first.y - bounds.y) * scale - frame.clientHeight / 2
    }
  }, [picked, size, bounds, scale, zoomed, direction, scene, data.edges])
  function inspect(target: EventTarget) {
    if (moved.current || !(target instanceof Element)) return
    const item = target.closest<SVGElement>('[data-node],[data-edge],[data-group]')
    const selected = parts.find((part) => item?.dataset[part.kind] === part.key)
    if (!selected) return
    if (picked === selected) {
      pick(undefined)
      return
    }
    desired.current = at(selected)
    pick(selected)
    change(Math.max(1, scale))
  }
  return (
    <div className="lyflow-scene" data-wide={bounds.w > 2 * bounds.h}>
      <div
        className="lyflow-viewport"
        ref={host}
        tabIndex={0}
        role="region"
        aria-label="可缩放的流程图预览"
        data-large={scale > fit + 0.01}
        style={{ background: p.paper }}
        onPointerDown={(e) => {
          moved.current = false
          if (e.pointerType !== 'mouse' || e.button !== 0 || scale <= fit) return
          const el = e.currentTarget
          pointer.current = {
            id: e.pointerId,
            left: el.scrollLeft,
            top: el.scrollTop,
            x: e.clientX,
            y: e.clientY,
            drag: false,
          }
        }}
        onPointerMove={(e) => {
          const v = pointer.current
          if (!v || e.pointerId !== v.id || !e.buttons) return
          const dx = e.clientX - v.x,
            dy = e.clientY - v.y
          if (!v.drag && Math.abs(dx) + Math.abs(dy) > 5) {
            moved.current = v.drag = true
            e.currentTarget.setPointerCapture(e.pointerId)
          }
          if (v.drag) {
            e.currentTarget.scrollLeft = v.left - dx
            e.currentTarget.scrollTop = v.top - dy
          }
        }}
        onPointerUp={() => (pointer.current = undefined)}
        onPointerCancel={() => (pointer.current = undefined)}
        onClick={(e) => inspect(e.target)}
      >
        <div
          style={{ width: bounds.w * scale, height: bounds.h * scale, minWidth: '100%', minHeight: '100%' }}
        >
          <svg
            viewBox={viewBox(bounds)}
            role="img"
            aria-label={data.title}
            width={bounds.w * scale}
            height={bounds.h * scale}
          >
            <Art data={data} scene={scene} artRef={art} editable />
            {picked && (
              <g pointerEvents="none" fill="none" stroke={p.focus} strokeWidth={2.6}>
                {picked.path ? (
                  <path d={picked.path} strokeLinecap="round" opacity={0.46} />
                ) : (
                  <rect
                    x={picked.bounds.x - 6}
                    y={picked.bounds.y - 6}
                    width={picked.bounds.w + 12}
                    height={picked.bounds.h + 12}
                    rx={13}
                    strokeDasharray="6 4"
                  />
                )}
              </g>
            )}
          </svg>
        </div>
      </div>
      <div className="lyflow-zoom">
        <button
          type="button"
          aria-label="缩小"
          disabled={scale <= Math.min(fit, 0.1) + 0.001}
          onClick={() => zoom(scale / 1.4)}
        >
          <Minus size={16} />
        </button>
        <output>{Math.round(scale * 100)}%</output>
        <button type="button" aria-label="放大" disabled={scale >= 2.399} onClick={() => zoom(scale * 1.4)}>
          <Plus size={16} />
        </button>
        <button type="button" aria-label="按原大查看" onClick={() => zoom(1)}>
          原大
        </button>
        <button type="button" aria-label="适应全图" onClick={() => zoom(0)} aria-pressed={!zoomed}>
          <Scan size={15} />
          全图
        </button>
      </div>
      {picked ? (
        <button
          type="button"
          className="lyflow-picked"
          title="定位源码"
          onClick={() => locate(picked.line)}
        >
          <FileCode2 size={15} />
          <span>
            {picked.name} · {picked.value}
          </span>
          第 {picked.line} 行<ChevronRight size={14} />
        </button>
      ) : (
        <small>
          {scale > fit + 0.01
            ? '可拖动或滑动查看，点「全图」显示完整流程。'
            : '点图形可查看对应源码，放大后可滑动。'}
        </small>
      )}
    </div>
  )
}

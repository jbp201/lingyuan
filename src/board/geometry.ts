import type { BoardData, Bounds, DiagramEdge, DiagramNode, Point } from './contracts'
import { clamp, rounded } from './model'

export const fonts =
  '"Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", Arial, sans-serif'
export const center = (b: Bounds) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export function around(rects: Bounds[], pad = 0): Bounds {
  if (!rects.length) return { x: -350, y: -220, w: 700, h: 440 }
  const x = Math.min(...rects.map((r) => r.x)) - pad,
    y = Math.min(...rects.map((r) => r.y)) - pad
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) + pad - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) + pad - y,
  }
}
export const inside = (b: Bounds, p: Point) =>
  p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h
export function rectangle(a: Point, b: Point): Bounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}
export function overlaps(a: Bounds, b: Bounds) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

const widthUnit = (glyph: string) =>
  /[\s.,:;!iIl|']/u.test(glyph)
    ? 0.35
    : /[MW@#%]/u.test(glyph)
      ? 0.95
      : /[\x20-\x7e]/u.test(glyph)
        ? 0.64
        : 1.03
export function unitsWide(text: string) {
  return Array.from(text).reduce((n, c) => n + widthUnit(c), 0)
}

export function wrap(text: string, pixels: number, size: number) {
  if (!text.trim()) return []
  const lines: string[] = []
  const width = pixels / size
  for (const line of text.replace(/\r/g, '').split('\n')) {
    let current = '',
      used = 0
    for (const part of line.match(/[a-zA-Z0-9_.%-]{1,10}|./gu) || []) {
      const step = unitsWide(part)
      if (used + step > width && current.trim()) {
        lines.push(current.trim())
        current = ''
        used = 0
      }
      current += part
      used += step
    }
    lines.push(current.trim())
  }
  return lines
}

export function shorten(text: string, pixels: number, size: number) {
  if (unitsWide(text) * size <= pixels) return text
  const pieces = Array.from(text)
  let n = 0,
    used = 0
  while (n < pieces.length && (used += widthUnit(pieces[n])) * size < pixels - size) n++
  return pieces.slice(0, n).join('') + '…'
}

export const chart = { left: 220, step: 104, row: 66, top: 86, pad: 8, bar: 36 }
export function taskBox(index: number, item: DiagramNode): Bounds {
  const { left, step, row, top, pad, bar } = chart
  return {
    x: left + ((item.span?.start || 1) - 1) * step + pad,
    y: top + row * index + (row - bar) / 2,
    w: step * (item.span?.duration || 1) - pad * 2,
    h: bar,
  }
}

export function periodLabel(data: BoardData, n: number, year = false) {
  const d = new Date(data.calendar.origin + 'T00:00:00Z')
  if (data.calendar.unit === 'month') {
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + n)
  } else d.setUTCDate(d.getUTCDate() + n * (data.calendar.unit === 'week' ? 7 : 1))
  const prefix = year ? d.getUTCFullYear() + '/' : ''
  return prefix + (d.getUTCMonth() + 1) + (data.calendar.unit === 'month' ? ' 月' : '/' + d.getUTCDate())
}

export interface NodeDrawing extends Bounds {
  item: DiagramNode
  title: string[]
  notes: string[]
  size: number
  textWidth: number
}

export function measure(item: DiagramNode): NodeDrawing {
  const { x, y, shape } = item
  const w = item.width
  const size = shape === 'text' ? 20 : 16
  const ratio = shape === 'diamond' ? 0.57 : shape === 'ellipse' ? 0.76 : 1
  const textWidth = w * ratio - (shape === 'diamond' ? 6 : shape === 'note' ? 35 : 28)
  const title = wrap(item.label, textWidth, size),
    notes = wrap(item.detail, textWidth, 13)
  const h =
    title.length * 22 +
    notes.length * 18 +
    (notes.length ? 6 : 0) +
    (shape === 'database' ? 48 : shape === 'text' ? 14 : 28)
  return { item, x, y, w, h: Math.max(54, Math.ceil(h / ratio)), title, notes, size, textWidth }
}

type Side = 'left' | 'right' | 'top' | 'bottom'
export function port(rect: Bounds, side: Side) {
  const c = center(rect)
  return side === 'left'
    ? { x: rect.x, y: c.y }
    : side === 'right'
      ? { x: rect.x + rect.w, y: c.y }
      : side === 'top'
        ? { x: c.x, y: rect.y }
        : { x: c.x, y: rect.y + rect.h }
}
function pathPoint(p: Point) {
  return rounded(p.x) + ' ' + rounded(p.y)
}
function anchors(a: Bounds, b: Bounds) {
  const u = center(a),
    v = center(b),
    dx = v.x - u.x,
    dy = v.y - u.y
  const horizontal = Math.abs(dx) - (a.w + b.w) / 2 >= Math.abs(dy) - (a.h + b.h) / 2
  return {
    horizontal,
    s: port(a, horizontal ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top'),
    t: port(b, horizontal ? (dx >= 0 ? 'left' : 'right') : dy >= 0 ? 'top' : 'bottom'),
  }
}
export function cubic(s: Point, t: Point, horizontal = true) {
  const x = (s.x + t.x) / 2,
    y = (s.y + t.y) / 2
  const [a, b] = horizontal
    ? [
        { x, y: s.y },
        { x, y: t.y },
      ]
    : [
        { x: s.x, y },
        { x: t.x, y },
      ]
  return 'M' + pathPoint(s) + ' C' + pathPoint(a) + ' ' + pathPoint(b) + ' ' + pathPoint(t)
}
export interface Connector {
  edge: DiagramEdge
  path: string
  start: Point
  end: Point
  label: Bounds
  points: Point[]
  lines: string[]
}
function connector(
  edge: DiagramEdge,
  a: NodeDrawing,
  b: NodeDrawing,
  nodes: NodeDrawing[],
  gantt: boolean,
): Connector {
  const anchor = anchors(a, b)
  const { horizontal } = anchor
  const s = anchor.s
  let t = anchor.t
  const mid = { x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 }
  let points: Point[] = [s, t]
  let path = edge.routing === 'curve' ? cubic(s, t, horizontal) : ''
  if (edge.routing === 'elbow' || gantt) {
    path = ''
    const diagonal =
      (a.x + a.w + 22 < b.x || b.x + b.w + 22 < a.x) && (a.y + a.h + 22 < b.y || b.y + b.h + 22 < a.y)
    if (diagonal) {
      t = port(b, horizontal ? (a.y < b.y ? 'top' : 'bottom') : a.x < b.x ? 'left' : 'right')
      const corner = horizontal ? { x: t.x, y: s.y } : { x: s.x, y: t.y }
      points = [s, corner, t]
      mid.x = (s.x + corner.x) / 2
      mid.y = (s.y + corner.y) / 2
    } else {
      points = horizontal
        ? [s, { x: mid.x, y: s.y }, { x: mid.x, y: t.y }, t]
        : [s, { x: s.x, y: mid.y }, { x: t.x, y: mid.y }, t]
    }
  }
  // A long return edge travels around the boxes in its way.
  if (
    !gantt &&
    edge.routing !== 'line' &&
    (horizontal ? Math.abs(s.y - t.y) < 20 : Math.abs(s.x - t.x) < 20)
  ) {
    const blockers = nodes.filter(
      (n) =>
        n !== a &&
        n !== b &&
        overlaps(
          n,
          around(
            [
              { ...s, w: 1, h: 1 },
              { ...t, w: 1, h: 1 },
            ],
            4,
          ),
        ),
    )
    if (blockers.length) {
      const sign = horizontal ? Math.sign(t.x - s.x) : Math.sign(t.y - s.y)
      if (horizontal) {
        mid.y = Math.max(a.y + a.h, b.y + b.h, ...blockers.map((r) => r.y + r.h)) + 38
        points = [
          s,
          { x: s.x + sign * 20, y: s.y },
          { x: s.x + sign * 20, y: mid.y },
          { x: t.x - sign * 20, y: mid.y },
          { x: t.x - sign * 20, y: t.y },
          t,
        ]
      } else {
        mid.x = Math.max(a.x + a.w, b.x + b.w, ...blockers.map((r) => r.x + r.w)) + 52
        points = [
          s,
          { x: s.x, y: s.y + sign * 20 },
          { x: mid.x, y: s.y + sign * 20 },
          { x: mid.x, y: t.y - sign * 20 },
          { x: t.x, y: t.y - sign * 20 },
          t,
        ]
      }
      path = ''
    }
  }
  if (path) {
    points = horizontal
      ? [s, { x: mid.x, y: s.y }, { x: mid.x, y: t.y }, t]
      : [s, { x: s.x, y: mid.y }, { x: t.x, y: mid.y }, t]
  }
  const space = horizontal ? Math.abs(s.x - t.x) : 210
  const labelWidth = clamp(unitsWide(edge.label) * 12 + 18, 28, clamp(space - 24, 84, 220))
  const lines = wrap(edge.label, labelWidth - 14, 12)
  const labelHeight = lines.length * 16 + 6
  return {
    edge,
    path: path || 'M' + points.map(pathPoint).join(' L'),
    start: s,
    end: t,
    points,
    lines,
    label: { x: mid.x - labelWidth / 2, y: mid.y - labelHeight / 2, w: labelWidth, h: labelHeight },
  }
}

export function drawing(data: BoardData) {
  const gantt = data.layout === 'gantt'
  const nodes = data.nodes.map((item, i) => {
    const measured = measure(item)
    return gantt ? { ...measured, ...taskBox(i, item) } : measured
  })
  const byId = new Map(nodes.map((n) => [n.item.id, n]))
  const groups = gantt
    ? []
    : data.groups.flatMap((group) => {
        const members = nodes.filter((n) => n.item.group === group.id)
        if (!members.length) return []
        const box = around(members, 21)
        return [{ group, box: { ...box, y: box.y - 25, h: box.h + 25 }, members }]
      })
  const connectors = data.edges.flatMap((link) => {
    const a = byId.get(link.from),
      b = byId.get(link.to)
    return a && b ? [connector(link, a, b, nodes, gantt)] : []
  })
  const periods = Math.max(
    7,
    ...nodes.map((n) => (n.item.span?.start || 1) + (n.item.span?.duration || 1) - 1),
  )
  const grid = { x: 0, y: 0, w: chart.left + chart.step * periods, h: chart.top + chart.row * nodes.length }
  const extents: Bounds[] = [...nodes, ...groups.map((g) => g.box)]
  if (gantt) extents.push(grid)
  if (data.layout === 'timeline' && nodes.length) extents.push({ x: nodes[0].x, y: -14, w: 30, h: 28 })
  for (const item of connectors) {
    if (item.edge.label) extents.push(item.label)
    for (const p of item.points) extents.push({ ...p, w: 1, h: 1 })
  }
  const bounds = around(extents, 32)
  return { nodes, byId, groups, connectors, bounds, periods, grid }
}
export type Drawing = ReturnType<typeof drawing>

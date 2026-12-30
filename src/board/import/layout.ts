import type { BoardData, Bounds, DiagramEdge, DiagramNode, Point, Routing } from '../contracts'
import { arrange } from '../layout'
import { around, drawing, measure, overlaps, shorten, unitsWide, type Connector } from '../geometry'
import { blank, clamp, rounded } from '../model'
import { parseBoard } from '../parse'
import { FlowError, readFlow, type Flow, type Direction } from './syntax'

type Block = { id: string; w: number; h: number; nodes: DiagramNode[] }
type Join = { from: string; to: string; label: string }
type Space = { along: number; cross: number; bend: boolean; returns?: boolean }

function baseData(flow: Flow) {
  const board = blank('流程图')
  board.theme = 'forest'
  const starts = new Set(flow.edges.map((e) => e.from))
  const ends = new Set(flow.edges.map((e) => e.to))
  const colors = [0, 2, 1, 3]
  const widths = new Map<string, number>()
  board.groups = flow.groups.map(({ id, label }, i) => {
    widths.set(id, Math.ceil(unitsWide(label) * 14) + 2)
    return { id, label, tone: colors[i % colors.length] }
  })
  board.nodes = flow.nodes.map(({ id, label, shape, group }) => {
    const terminal = !starts.has(id) || !ends.has(id)
    const decision = shape === 'diamond'
    const ink = decision
      ? 3
      : shape === 'database'
        ? 2
        : (board.groups.find((g) => g.id === group)?.tone ?? 0)
    const line = Math.max(...label.split('\n').map(unitsWide)) * 16
    const ratio = decision ? 0.57 : shape === 'ellipse' ? 0.76 : 1
    const width = clamp(
      Math.ceil((line + (decision ? 19 : 42)) / ratio / 4) * 4,
      decision ? 196 : shape === 'pill' ? 132 : 156,
      decision ? 360 : 308,
    )
    const groupWidth = group ? widths.get(group) : undefined
    if (group) widths.delete(group)
    return {
      id,
      label,
      detail: '',
      group,
      shape,
      tone: ink,
      fill:
        !decision && (terminal || shape === 'pill')
          ? 'solid'
          : shape === 'card' && group
            ? 'paper'
            : 'soft',
      width: Math.min(460, Math.max(width, groupWidth ?? 0)),
      x: 0,
      y: 0,
    }
  })
  board.edges = flow.edges.map(({ from, to, label, dashed, arrow }, i) => ({
    id: 'link' + (i + 1),
    from,
    to,
    label,
    dashed,
    arrow,
    routing: 'curve',
  }))
  return board
}

const atom = (n: DiagramNode): Block => {
  const { w, h } = measure(n)
  return { id: 'n:' + n.id, w, h, nodes: [n] }
}
const key = (from: string, to: string) => from + '>' + to

/** Reuse the board's cycle-aware layer ordering. A group participates as
 * one measured block in the outer pass, so unrelated nodes cannot land
 * inside the group's frame. Opposing connections need two distinct sides. */
function place(items: Block[], links: Join[], horizontal: boolean, space: Space) {
  const order = blank()
  const byId = new Map(items.map((b) => [b.id, b]))
  order.nodes = items.map((b) => ({
    id: b.id,
    label: 'n',
    detail: '',
    shape: 'card',
    fill: 'paper',
    tone: 0,
    width: 128,
    x: 0,
    y: 0,
  }))
  const seen = new Set<string>(),
    reciprocal = new Map<string, Set<string>>(),
    targets = new Map<string, string[]>()
  const separate = (a: string, b: string) => {
    const set = reciprocal.get(a) ?? new Set<string>()
    set.add(b)
    reciprocal.set(a, set)
  }
  let widest = 0
  for (const { from, to, label } of links) {
    if (from === to) continue
    const children = targets.get(from) ?? []
    children.push(to)
    targets.set(from, children)
    widest = Math.max(widest, unitsWide(label) * 12 + 18)
    if (seen.has(key(to, from))) {
      separate(from, to)
      separate(to, from)
      continue
    }
    if (seen.has(key(from, to))) continue
    seen.add(key(from, to))
    order.edges.push({
      id: 'e' + order.edges.length,
      from,
      to,
      arrow: 'end',
      label: '',
      dashed: false,
      routing: 'line',
    })
  }
  const buckets = new Map<number, { block: Block; x: number }[]>()
  for (const { id, x, y } of arrange(order, 'vertical').nodes) {
    const row = buckets.get(y) ?? []
    row.push({ block: byId.get(id)!, x })
    buckets.set(y, row)
  }
  const breadth = (b: Block) => (horizontal ? b.h : b.w)
  const depth = (b: Block) => (horizontal ? b.w : b.h)
  const gap = (horizontal ? 52 : 74) * space.cross
  const step =
    Math.max(
      horizontal ? 96 : 61,
      horizontal ? Math.min(214, widest) + 36 : Math.ceil(widest / 148) * 16 + 32,
    ) * space.along
  let distance = 0
  const placed = new Map<string, number>()
  const result = new Map<string, DiagramNode>()
  for (const k of [...buckets.keys()].sort((a, b) => a - b)) {
    const row = buckets
      .get(k)!
      .sort((a, b) => a.x - b.x)
      .map((b) => b.block)
    const along = Math.max(...row.map(depth))
    const extent = row.reduce((n, b) => n + breadth(b), 0) + gap * (row.length - 1)
    // A main path can stay straight while a revision path turns back on
    // the outside. Only displace branches, never alternate single nodes.
    let cursor = space.bend ? -breadth(row[0]) / 2 : -extent / 2
    for (const [i, b] of row.entries()) {
      const side = breadth(b)
      let center = cursor + side / 2
      if (
        space.returns &&
        row.length === 1 &&
        targets.get(b.id)?.some((k) => placed.has(k) && !reciprocal.get(b.id)?.has(k))
      ) {
        const outside = Math.max(0, ...Array.from(placed, ([key, x]) => x + breadth(byId.get(key)!) / 2))
        center = outside + gap + side / 2
      }
      for (const other of reciprocal.get(b.id) ?? []) {
        const prior = placed.get(other)
        if (prior === undefined) continue
        const min = (side + breadth(byId.get(other)!)) / 2 + 34 * space.cross
        if (Math.abs(center - prior) < min) {
          const left = prior - min
          center =
            (i === 0 && row.length > 1 && center <= prior) || left >= cursor + side / 2 ? left : prior + min
        }
      }
      placed.set(b.id, center)
      const cross = center - side / 2,
        axis = distance + (along - depth(b)) / 2
      for (const n of b.nodes)
        result.set(n.id, {
          ...n,
          x: rounded(n.x + (horizontal ? axis : cross)),
          y: rounded(n.y + (horizontal ? cross : axis)),
        })
      cursor = center + side / 2 + gap
    }
    distance += along + step
  }
  return result
}

function positions(data: BoardData, direction: Direction, space: Space) {
  const horizontal = direction === 'LR' || direction === 'RL'
  const groups = new Map<string, Block>()
  const outer: Block[] = []
  const parent = new Map<string, string>()
  for (const n of data.nodes) {
    const id = n.group ? 'g:' + n.group : 'n:' + n.id
    parent.set(n.id, id)
    if (!n.group) {
      outer.push(atom(n))
      continue
    }
    if (groups.has(n.group)) continue
    const members = data.nodes.filter((m) => m.group === n.group)
    const ids = new Set(members.map((v) => v.id))
    const links = data.edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({ ...e, from: 'n:' + e.from, to: 'n:' + e.to }))
    const local = place(members.map(atom), links, horizontal, space)
    const nodes = Array.from(local.values())
    const bounds = around(nodes.map(measure))
    const block = {
      id,
      w: bounds.w + 56,
      h: bounds.h + 98,
      nodes: nodes.map((v) => ({ ...v, x: v.x - bounds.x + 28, y: v.y - bounds.y + 49 })),
    }
    groups.set(n.group, block)
    outer.push(block)
  }
  const links = data.edges.map((e) => ({ ...e, from: parent.get(e.from)!, to: parent.get(e.to)! }))
  const result = place(outer, links, horizontal, space)
  const nodes = data.nodes.map((item) => {
    const n = result.get(item.id)!
    if (direction === 'RL') return { ...n, x: rounded(-n.x - n.width) }
    if (direction === 'BT') return { ...n, y: rounded(-n.y - measure(n).h) }
    return n
  })
  // Reverse directions have no corresponding automatic board layout.
  // Fixed positions survive saving, reopening, and all native exports.
  const layout = direction === 'TD' ? 'vertical' : direction === 'LR' ? 'horizontal' : 'free'
  return { ...data, nodes, layout } as BoardData
}

function samples(link: Connector) {
  const pts = link.points
  if (!link.path.includes(' C')) return pts
  const [p, a, b, q] = pts
  if (p.x === q.x || p.y === q.y) return [p, q]
  const values: Point[] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12,
      s = 1 - t
    const value = (k: 'x' | 'y') =>
      s * s * s * p[k] + 3 * s * s * t * a[k] + 3 * s * t * t * b[k] + t * t * t * q[k]
    values.push({ x: value('x'), y: value('y') })
  }
  return values
}
function cuts(pts: Point[], box: Bounds, pad: number) {
  const x0 = box.x + pad,
    x1 = box.x + box.w - pad,
    y0 = box.y + pad,
    y1 = box.y + box.h - pad
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1],
      q = pts[i]
    if (
      Math.max(p.x, q.x) < x0 ||
      Math.min(p.x, q.x) > x1 ||
      Math.max(p.y, q.y) < y0 ||
      Math.min(p.y, q.y) > y1
    )
      continue
    const dx = q.x - p.x,
      dy = q.y - p.y
    if (!dx || !dy) return true
    const left = (x0 - p.x) / dx,
      right = (x1 - p.x) / dx,
      top = (y0 - p.y) / dy,
      bottom = (y1 - p.y) / dy
    if (
      Math.max(0, Math.min(left, right), Math.min(top, bottom)) <=
      Math.min(1, Math.max(left, right), Math.max(top, bottom))
    )
      return true
  }
  return false
}
function sharesTrack(a: Point[], b: Point[]) {
  const common = (u: number, v: number, x: number, y: number) =>
    Math.min(Math.max(u, v), Math.max(x, y)) - Math.max(Math.min(u, v), Math.min(x, y)) > 28
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1],
      q = a[i]
    if (p.x !== q.x && p.y !== q.y) continue
    for (let j = 1; j < b.length; j++) {
      const u = b[j - 1],
        v = b[j]
      if (p.x === q.x && u.x === v.x && Math.abs(u.x - p.x) < 2 && common(p.y, q.y, u.y, v.y)) return true
      if (p.y === q.y && u.y === v.y && Math.abs(u.y - p.y) < 2 && common(p.x, q.x, u.x, v.x)) return true
    }
  }
  return false
}

interface Evaluation {
  data: BoardData
  critical: number
  crossings: number
  first: number
  captions: number
}
const kinds: Routing[] = ['curve', 'elbow', 'line']
function route(data: BoardData, direction: Direction): Evaluation {
  const choices = kinds.map((routing) =>
    drawing({ ...data, edges: data.edges.map((e) => ({ ...e, routing })) }),
  )
  const { nodes, byId } = choices[0]
  const previous: { points: Point[]; label?: Bounds }[] = []
  const headings = choices[0].groups.map(({ group, box }) => ({
    x: box.x + 10,
    y: box.y + 9,
    w: unitsWide(group.label) * 14 + 12,
    h: 20,
  }))
  const links = new Set(data.edges.map((e) => key(e.from, e.to)))
  let critical = 0,
    crossings = 0,
    captions = 0,
    first = -1
  const edges = data.edges.map((edge, i) => {
    const reciprocal = links.has(key(edge.to, edge.from))
    const from = byId.get(edge.from)!,
      to = byId.get(edge.to)!
    const back =
      direction === 'TD'
        ? from.y > to.y
        : direction === 'BT'
          ? from.y < to.y
          : direction === 'LR'
            ? from.x > to.x
            : from.x < to.x
    const candidates = (reciprocal ? [1] : back ? [1, 0, 2] : [0, 1, 2]).map(
      (k) => choices[k].connectors[i],
    )
    let best:
      | {
          edge: DiagramEdge
          points: Point[]
          label?: Bounds
          fatal: number
          cross: number
          cover: number
          cost: number
        }
      | undefined
    for (const c of candidates) {
      const points = samples(c)
      const label = edge.label ? c.label : undefined
      let fatal = 0,
        cross = 0,
        cover = 0
      if (reciprocal) {
        const a = byId.get(edge.from)!,
          b = byId.get(edge.to)!
        if (
          !(a.x + a.w + 22 < b.x || b.x + b.w + 22 < a.x) ||
          !(a.y + a.h + 22 < b.y || b.y + b.h + 22 < a.y)
        )
          fatal++
      }
      if (label && c.lines.some((s) => unitsWide(s) * 12 > label.w - 3)) fatal++
      for (const node of nodes) {
        if (label && overlaps(label, node)) fatal++
        if (node.item.id !== edge.from && node.item.id !== edge.to && cuts(points, node, 4)) cross++
      }
      for (const h of headings) {
        if (label && overlaps(label, h)) fatal++
        if (cuts(points, h, 1)) cover++
      }
      for (const item of previous) {
        if (item.label && label && overlaps(item.label, label)) fatal++
        if (sharesTrack(item.points, points)) cover++
        if (item.label && cuts(points, item.label, 2)) cover++
        if (label && cuts(item.points, label, 2)) cover++
      }
      const cost = fatal * 10000 + cross * 100 + cover
      if (!best || cost < best.cost) best = { edge: c.edge, points, label, fatal, cross, cover, cost }
      if (!cost) break
    }
    const item = best!
    previous.push({ points: item.points, label: item.label })
    critical += item.fatal
    if (item.fatal && first < 0) first = i
    crossings += item.cross
    captions += item.cover
    return item.edge
  })
  return { data: { ...data, edges }, critical, crossings, first, captions }
}

export type Conversion = { data: BoardData; warnings: string[]; direction: Direction }
export function arrangeFlow(flow: Flow, direction: Direction = flow.direction): Conversion {
  const data = baseData(flow)
  let best: Evaluation | undefined
  for (const space of [
    { along: 1, cross: 1, bend: false },
    { along: 1, cross: 1.9, bend: true, returns: true },
    { along: 1.05, cross: 2.2, bend: false },
    { along: 1.16, cross: 3.2, bend: true },
    { along: 1.24, cross: 4, bend: false, returns: true },
  ]) {
    const attempt = route(positions(data, direction, space), direction)
    if (
      !best ||
      attempt.critical < best.critical ||
      (attempt.critical === best.critical &&
        attempt.crossings * 20 + attempt.captions < best.crossings * 20 + best.captions)
    )
      best = attempt
    if (!best.critical && !best.crossings && !best.captions) break
  }
  const choice = best!
  if (choice.critical)
    throw new FlowError(
      '连线标注或相反方向的连线会重叠。请改用其他布局方向、缩短标注，或增加中间节点。',
      flow.edges[choice.first].line,
    )
  const board = parseBoard(choice.data)
  const scene = drawing(board)
  if (
    board.nodes.length !== flow.nodes.length ||
    scene.connectors.length !== flow.edges.length ||
    scene.groups.length !== flow.groups.length
  )
    throw new FlowError('白板不能完整保留这张图的结构。请检查分组与连线。')
  for (const { group, box } of scene.groups)
    if (shorten(group.label, box.w - 32, 14) !== group.label)
      throw new FlowError(
        '分组标题在图面上会被截短。请改用更短的标题或调整方向。',
        flow.groups.find((g) => g.id === group.id)?.line,
      )
  const warnings: string[] = []
  if (choice.crossings || choice.captions)
    warnings.push('部分连线共用路径或经过其他节点及标注附近。关系已保留，请在白板中核对并调整位置。')
  if (Math.max(scene.bounds.w, scene.bounds.h) > 6000)
    warnings.push('画布较大，打印或放大查看建议导出 SVG。')
  return { data: board, warnings, direction }
}
export function convertFlow(source: string, direction?: Direction): Conversion {
  return arrangeFlow(readFlow(source), direction)
}

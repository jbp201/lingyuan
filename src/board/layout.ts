import type { BoardData, DiagramNode, Layout, Point } from './contracts'
import { measure, taskBox } from './geometry'
import { clamp, rounded } from './model'

export function taskPlan(nodes: DiagramNode[]) {
  return nodes.map((n, i) => {
    const item = {
      ...n,
      span: n.span || { start: Math.min(104, i + 1), duration: i >= 103 ? 1 : 2, progress: 0 },
    }
    const { x, y } = taskBox(i, item)
    return { ...item, x, y }
  })
}

function layers(board: BoardData, horizontal: boolean) {
  const items = board.nodes.map(measure)
  const outgoing = new Map<string, string[]>(),
    incoming = new Map<string, string[]>()
  for (const { item } of items) {
    outgoing.set(item.id, [])
    incoming.set(item.id, [])
  }
  for (const { from, to } of board.edges) {
    outgoing.get(from)?.push(to)
    incoming.get(to)?.push(from)
  }
  const degree = new Map([...incoming].map(([key, values]) => [key, values.length]))
  const ranks = new Map<string, number>()
  const used = new Set<string>()
  const queue = [...degree.keys()].filter((id) => !degree.get(id))
  // For a cyclic flow, keep all return links but choose one vertex to start that component.
  while (used.size < items.length) {
    if (!queue.length) queue.push([...degree.keys()].find((id) => !used.has(id))!)
    const id = queue.shift()!
    if (used.has(id)) continue
    used.add(id)
    for (const child of outgoing.get(id) || []) {
      if (used.has(child)) continue
      ranks.set(child, Math.max(ranks.get(child) || 0, (ranks.get(id) || 0) + 1))
      degree.set(child, (degree.get(child) || 1) - 1)
      if (!degree.get(child)) queue.push(child)
    }
  }
  const levels = new Map<number, typeof items>()
  for (const n of items) {
    const level = ranks.get(n.item.id) || 0
    if (!levels.has(level)) levels.set(level, [])
    levels.get(level)!.push(n)
  }
  const place = new Map<string, Point>(),
    positions = new Map<string, number>()
  const average = (id: string) => {
    const known = (incoming.get(id) || []).flatMap((parent) =>
      positions.has(parent) ? [positions.get(parent)!] : [],
    )
    return known.reduce((a, b) => a + b, 0) / Math.max(1, known.length)
  }
  let distance = 0
  for (const level of [...levels.keys()].sort((a, b) => a - b)) {
    const row = levels.get(level)!
    row.sort((a, b) => average(a.item.id) - average(b.item.id))
    const cross = horizontal ? 'h' : 'w',
      depth = horizontal ? 'w' : 'h'
    const space = Math.max(...row.map((n) => n[depth]))
    const gap = board.groups.length ? 88 : 46
    let offset = -(row.reduce((sum, n) => sum + n[cross], 0) + gap * (row.length - 1)) / 2
    for (const n of row) {
      const along = distance + (space - n[depth]) / 2
      place.set(n.item.id, horizontal ? { x: along, y: offset } : { x: offset, y: along })
      positions.set(n.item.id, offset + n[cross] / 2)
      offset += n[cross] + gap
    }
    distance += space + (horizontal ? 110 : 92)
  }
  return board.nodes.map((n) => ({ ...n, ...place.get(n.id) }))
}

function mind(data: BoardData) {
  const measured = data.nodes.map(measure)
  const items = new Map(measured.map((n) => [n.item.id, n]))
  const children = new Map(data.nodes.map((n) => [n.id, [] as string[]]))
  const hasParent = new Set<string>()
  for (const link of data.edges) {
    if (hasParent.has(link.to)) continue
    children.get(link.from)?.push(link.to)
    hasParent.add(link.to)
  }
  const lane = Math.max(140, ...measured.map((n) => n.w)) + 85
  const visited = new Set<string>()
  const placements = new Map<string, Point>()
  const roots = [...data.nodes.filter((n) => !hasParent.has(n.id)), ...data.nodes]
  let offset = 0
  function tree(id: string, x: number, y: number, direction: number): number {
    const n = items.get(id)
    if (!n || visited.has(id)) return 0
    visited.add(id)
    let height = 0
    for (const child of children.get(id) || [])
      height += tree(child, x + lane * direction, y + height, direction)
    height = Math.max(n.h + 36, height)
    placements.set(id, { x: x - n.w / 2, y: y + (height - n.h) / 2 })
    return height
  }
  for (const root of roots) {
    if (visited.has(root.id)) continue
    const item = items.get(root.id)!
    visited.add(root.id)
    const kids = children.get(root.id) || []
    const branches = [0, 0]
    const left = new Set<string>()
    for (const child of kids) {
      const side = kids.length > 2 && branches[1] < branches[0] ? 1 : 0
      const direction = side ? -1 : 1
      const before = placements.size
      branches[side] += tree(child, direction * lane, offset + branches[side], direction)
      if (side) for (const id of [...placements.keys()].slice(before)) left.add(id)
    }
    const height = Math.max(item.h + 40, ...branches)
    for (const [id, position] of placements) {
      if (position.y >= offset) position.y += (height - branches[left.has(id) ? 1 : 0]) / 2
    }
    placements.set(root.id, { x: -item.w / 2, y: offset + (height - item.h) / 2 })
    offset += height + 70
  }
  return data.nodes.map((n) => ({ ...n, ...placements.get(n.id) }))
}

function grid(nodes: DiagramNode[]) {
  const items = nodes.map(measure)
  const columns = Math.max(1, Math.ceil(Math.sqrt(nodes.length * 0.68)))
  const dx = Math.max(...items.map((n) => n.w)) + 38
  let y = 0
  const result: DiagramNode[] = []
  for (let at = 0; at < items.length; at += columns) {
    const row = items.slice(at, at + columns)
    row.forEach(({ item, w }, i) => result.push({ ...item, x: i * dx + (dx - w) / 2, y }))
    y += Math.max(...row.map((n) => n.h)) + 48
  }
  return result
}

export function arrange(data: BoardData, layout: Layout): BoardData {
  let nodes: DiagramNode[]
  if (layout === 'gantt') nodes = taskPlan(data.nodes)
  else if (layout === 'timeline') {
    let x = 0
    nodes = data.nodes.map((item, i) => {
      const { h, w } = measure(item)
      const node = { ...item, x, y: i % 2 === 0 ? -66 - h : 66 }
      x += w * 0.8 + 48
      return node
    })
  } else if (layout === 'mind') nodes = mind(data)
  else if (layout === 'horizontal' || layout === 'vertical') nodes = layers(data, layout === 'horizontal')
  else if (layout === 'grid') nodes = grid(data.nodes)
  else nodes = data.nodes
  return { ...data, layout, nodes: nodes.map((n) => ({ ...n, x: rounded(n.x), y: rounded(n.y) })) }
}

export function shiftTask(
  data: BoardData,
  id: string,
  periods: number,
  rows: number,
  resize = false,
): BoardData {
  const list = data.nodes.slice()
  const index = list.findIndex((n) => n.id === id)
  const found = list[index]
  if (!found?.span) return data
  const { span } = found
  const next = resize
    ? { ...span, duration: clamp(span.duration + periods, 1, 104 - span.start + 1) }
    : { ...span, start: clamp(span.start + periods, 1, 104 - span.duration + 1) }
  list.splice(index, 1)
  list.splice(clamp(resize ? index : index + rows, 0, list.length), 0, { ...found, span: next })
  return { ...data, nodes: taskPlan(list) }
}

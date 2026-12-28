import type { BoardData, Choice, DiagramNode, Point, Shape } from './contracts'
import { drawing, measure, overlaps, type Drawing } from './geometry'
import { arrange, shiftTask, taskPlan } from './layout'
import { clamp, edge, node, rounded, uid } from './model'

export const none: Choice = { nodes: [] }
export const single = (id: string): Choice => ({ nodes: [id] })
export function chooseGroup(scene: Drawing, id: string): Choice {
  return {
    group: id,
    nodes: scene.groups.find((g) => g.group.id === id)?.members.map((n) => n.item.id) || [],
  }
}
export function multi(choice: Choice, id: string) {
  return { nodes: choice.nodes.includes(id) ? choice.nodes.filter((k) => k !== id) : [...choice.nodes, id] }
}
export function existing(data: BoardData, choice: Choice): Choice {
  const ids = new Set(data.nodes.map((n) => n.id))
  const edge = data.edges.find((e) => e.id === choice.edge)?.id
  const group = data.groups.find((g) => g.id === choice.group)?.id
  return { nodes: choice.nodes.filter((id) => ids.has(id)), edge, group }
}

export function prune(data: BoardData): BoardData {
  const keys = new Set(data.nodes.map((n) => n.id))
  const groups = new Set(data.nodes.map((n) => n.group))
  return {
    ...data,
    groups: data.groups.filter((g) => groups.has(g.id)),
    edges: data.edges.filter((e) => keys.has(e.from) && keys.has(e.to)),
    nodes: data.layout === 'gantt' ? taskPlan(data.nodes) : data.nodes,
  }
}

export function remove(data: BoardData, choice: Choice) {
  const ids = new Set(choice.nodes)
  return prune({
    ...data,
    nodes: data.nodes.filter((n) => !ids.has(n.id)),
    edges: data.edges.filter((e) => e.id !== choice.edge),
  })
}

export function move(data: BoardData, choice: Choice, dx: number, dy: number): BoardData {
  if (!dx && !dy) return data
  const selected = new Set(choice.nodes)
  return {
    ...data,
    nodes: data.nodes.map((n) =>
      selected.has(n.id)
        ? {
            ...n,
            x: clamp(rounded(n.x + dx), -499000, 499000),
            y: clamp(rounded(n.y + dy), -490000, 490000),
          }
        : n,
    ),
  }
}

export function duplicate(data: BoardData, choice: Choice) {
  const keys = new Map(choice.nodes.map((id) => [id, uid()]))
  const groups = data.groups.filter((g) => g.id === choice.group).map((g) => ({ ...g, id: uid() }))
  const nodes = data.nodes
    .filter((n) => keys.has(n.id))
    .map((n) => ({ ...n, id: keys.get(n.id)!, x: n.x + 40, y: n.y + 40, group: groups[0]?.id }))
  const edges = data.edges
    .filter((e) => keys.has(e.from) && keys.has(e.to))
    .map((e) => ({ ...e, id: uid(), from: keys.get(e.from)!, to: keys.get(e.to)! }))
  return {
    data: prune({
      ...data,
      nodes: [...data.nodes, ...nodes],
      edges: [...data.edges, ...edges],
      groups: [...data.groups, ...groups],
    }),
    choice: { nodes: nodes.map((n) => n.id), group: groups[0]?.id },
  }
}

export function combine(data: BoardData, choice: Choice) {
  const id = uid()
  const group = { id, label: '分组 ' + (data.groups.length + 1), tone: data.groups.length % 6 }
  const nodes = data.nodes.map((n) => (choice.nodes.includes(n.id) ? { ...n, group: id } : n))
  return {
    data: prune({ ...data, nodes, groups: [...data.groups, group] }),
    choice: { ...choice, group: id },
  }
}
export function ungroup(data: BoardData, id: string) {
  return prune({ ...data, nodes: data.nodes.map((n) => (n.group === id ? { ...n, group: undefined } : n)) })
}
export function connect(data: BoardData, from: string, to: string) {
  if (from === to) throw new Error('请选择另一个节点作为终点。')
  const current = data.edges.find((e) => e.from === from && e.to === to)
  if (current) return { data, choice: { nodes: [], edge: current.id } }
  const link = edge(from, to, {
    routing: data.layout === 'mind' ? 'curve' : 'elbow',
    arrow: data.layout === 'mind' ? 'none' : 'end',
  })
  return { data: { ...data, edges: [...data.edges, link] }, choice: { nodes: [], edge: link.id } }
}

export type Alignment = 'left' | 'top' | 'middle' | 'center' | 'across' | 'down'
export function align(data: BoardData, choice: Choice, op: Alignment) {
  const boxes = data.nodes.filter((n) => choice.nodes.includes(n.id)).map(measure)
  if (boxes.length < 2 || data.layout === 'gantt') return data
  const left = Math.min(...boxes.map((n) => n.x)),
    right = Math.max(...boxes.map((n) => n.x + n.w))
  const top = Math.min(...boxes.map((n) => n.y)),
    bottom = Math.max(...boxes.map((n) => n.y + n.h))
  const sizes = boxes.reduce((sum, b) => sum + (op === 'across' ? b.w : b.h), 0)
  const gap = Math.max(15, ((op === 'across' ? right - left : bottom - top) - sizes) / (boxes.length - 1))
  let next = op === 'across' ? left : top
  const ordered = boxes.slice().sort((a, b) => (op === 'across' ? a.x - b.x : a.y - b.y))
  const changes = new Map<string, Point>()
  for (const box of ordered) {
    let x = box.x,
      y = box.y
    if (op === 'left') x = left
    if (op === 'top') y = top
    if (op === 'middle') y = (top + bottom - box.h) / 2
    if (op === 'center') x = (left + right - box.w) / 2
    if (op === 'across') {
      x = next
      next += box.w + gap
    }
    if (op === 'down') {
      y = next
      next += box.h + gap
    }
    changes.set(box.item.id, { x: rounded(x), y: rounded(y) })
  }
  return { ...data, nodes: data.nodes.map((n) => (changes.has(n.id) ? { ...n, ...changes.get(n.id) } : n)) }
}

export function addNode(
  data: BoardData,
  point: Point,
  shape: Shape = 'card',
  parent?: string,
  label?: string,
) {
  const scene = drawing(data),
    source = parent ? scene.byId.get(parent) : undefined
  const task = data.layout === 'gantt'
  const count = data.nodes.length
  const entry = node(
    label || (task ? '新任务' : shape === 'note' ? '便笺' : shape === 'text' ? '新标题' : '新节点'),
    {
      tone: source?.item.tone ?? count % 6,
      fill: !count ? 'solid' : 'soft',
      shape,
      span: task ? { start: Math.min(103, count + 1), duration: 1, progress: 0 } : undefined,
    },
  )
  const box = measure(entry)
  entry.x = rounded(source ? source.x + source.w + 95 : point.x - box.w / 2)
  entry.y = rounded(source ? source.y + (source.h - box.h) / 2 : point.y - box.h / 2)
  if (!task) {
    for (let i = 0; i < scene.nodes.length + 1; i++) {
      const collision = scene.nodes.find((n) =>
        overlaps({ x: entry.x - 10, y: entry.y - 10, w: box.w + 20, h: box.h + 20 }, n),
      )
      if (!collision) break
      entry.y = collision.y + collision.h + 32
    }
  }
  const updated = prune({ ...data, nodes: [...data.nodes, entry] })
  const linked = source && parent ? connect(updated, parent, entry.id).data : updated
  return { data: linked, choice: single(entry.id) }
}

export function editNode(data: BoardData, id: string, change: Partial<DiagramNode>) {
  return prune({ ...data, nodes: data.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)) })
}

export function spliceBranch(data: BoardData, parent: string, branch: BoardData) {
  const anchor = drawing(data).byId.get(parent)
  if (!anchor) throw new Error('未选中要扩展的节点。')
  const groupKeys = new Map(branch.groups.map((g) => [g.id, uid()]))
  const keys = new Map(branch.nodes.map((n) => [n.id, uid()]))
  const bottom = Math.max(...data.nodes.map((n) => n.y + measure(n).h))
  const start = Math.min(...branch.nodes.map((n) => n.x))
  const top = Math.min(...branch.nodes.map((n) => n.y))
  const nodes = branch.nodes.map((n) => ({
    ...n,
    id: keys.get(n.id)!,
    x: n.x - start + anchor.x + anchor.w + 104,
    y: n.y - top + bottom + 76,
    group: n.group ? groupKeys.get(n.group) : undefined,
  }))
  const children = new Set(branch.edges.map((e) => e.to))
  const roots = branch.nodes.filter((n) => !children.has(n.id))
  const links = branch.edges.map((e) => ({ ...e, id: uid(), from: keys.get(e.from)!, to: keys.get(e.to)! }))
  for (const root of roots.length ? roots : [branch.nodes[0]]) links.push(edge(parent, keys.get(root.id)!))
  const groups = branch.groups.map((g) => ({ ...g, id: groupKeys.get(g.id)! }))
  const merged = {
    ...data,
    nodes: [...data.nodes, ...nodes],
    edges: [...data.edges, ...links],
    groups: [...data.groups, ...groups],
  }
  return data.layout === 'mind' ? arrange(merged, 'mind') : prune(merged)
}

export function nudge(data: BoardData, choice: Choice, dx: number, dy: number) {
  return data.layout === 'gantt'
    ? shiftTask(data, choice.nodes[0], Math.sign(dx), Math.sign(dy))
    : move(data, choice, dx, dy)
}

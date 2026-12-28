import type { BoardData, DiagramEdge, DiagramGroup, DiagramNode, Layout, Span } from './contracts'
import { arrange } from './layout'
import {
  blank,
  edge,
  fills,
  layouts,
  maxEdges,
  maxGroups,
  maxNodes,
  node,
  routes,
  shapes,
  textLimit,
  themeLabels,
  today,
  units,
} from './model'

const object = (item: unknown, name: string): Record<string, unknown> => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(name + ' 必须是对象。')
  return item as Record<string, unknown>
}
const list = (items: unknown, name: string, limit: number): unknown[] => {
  if (items === undefined) return []
  if (!Array.isArray(items) || items.length > limit)
    throw new Error(name + ' 必须是数组，数量不超过 ' + limit + '。')
  return items
}
const option = <T extends string>(key: unknown, values: Record<T, string>, fallback: NoInfer<T>): T => {
  if (key === undefined) return fallback
  if (typeof key === 'string' && Object.hasOwn(values, key)) return key as T
  throw new Error('选项不受支持，可用值为 ' + Object.keys(values).join('、') + '。')
}
function number(value: unknown, fallback: number, min: number, max: number, integer = false) {
  if (value === undefined) return fallback
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (!integer || Number.isInteger(value))
  )
    return value
  throw new Error('白板数值不在 ' + min + ' 到 ' + max + ' 范围内。')
}
export function clean(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()
}
function text(value: unknown, fallback: string, max: number, required = false) {
  if (value === undefined && fallback) return fallback
  if (!required && value === undefined) return ''
  if (typeof value !== 'string' || (required && !clean(value))) throw new Error('名称或标题不能为空。')
  if (value.length > max) throw new Error('请将「' + value.slice(0, 14) + '…」缩短到 ' + max + ' 字以内。')
  return clean(value)
}
function id(key: unknown, fallback = '') {
  const label = text(key, fallback, 80, true)
  if (!/^[\p{L}\p{N}_-]+$/u.test(label)) throw new Error('编号仅支持字母、文字、数字、下划线与短横线。')
  return label
}
function unique(keys: Set<string>, key: string) {
  if (keys.has(key)) throw new Error('编号重复：' + key)
  keys.add(key)
  return key
}
function readSpan(row: Record<string, unknown>, i: number): Span | undefined {
  if (!row.span && row.start === undefined && row.duration === undefined && row.progress === undefined)
    return
  const source = row.span ? object(row.span, '任务时间') : row
  const start = number(source.start, Math.min(103, i + 1), 1, 104, true)
  return {
    start,
    duration: number(source.duration, 1, 1, 105 - start, true),
    progress: number(source.progress, 0, 0, 100, true),
  }
}

export function parseBoard(value: unknown, allowEmpty = false): BoardData {
  const input = object(value, '白板')
  if (input.format !== undefined && input.format !== 'lingyuan.board')
    throw new Error('请选择灵元白板 JSON 文件。')
  if (input.version !== undefined && input.version !== 1) throw new Error('暂不支持这个白板版本。')
  const base = blank(text(input.title, '未命名白板', 120, true))
  const groupKeys = new Set<string>(),
    nodeKeys = new Set<string>(),
    edgeKeys = new Set<string>()
  const groups: DiagramGroup[] = list(input.groups, '分组', maxGroups).map((raw, i) => {
    const g = object(raw, '分组')
    return {
      id: unique(groupKeys, id(g.id, 'g' + (i + 1))),
      label: text(g.label, '分组 ' + (i + 1), 64, true),
      tone: number(g.tone, i % 6, 0, 5, true),
    }
  })
  let fixed = true
  const nodes: DiagramNode[] = list(input.nodes, '节点', maxNodes).map((raw, i) => {
    const item = object(raw, '节点')
    if (item.x === undefined || item.y === undefined) fixed = false
    const group = item.group ? id(item.group) : undefined
    if (group && !groupKeys.has(group)) throw new Error('未定义分组「' + group + '」。')
    return node(text(item.label, '', 120, true), {
      id: unique(nodeKeys, id(item.id, 'n' + (i + 1))),
      detail: text(item.detail, '', 360),
      shape: option(item.shape, shapes, 'card'),
      fill: option(item.fill, fills, i ? 'soft' : 'solid'),
      tone: number(item.tone, i % 6, 0, 5, true),
      width: number(item.width, 176, 108, 460),
      x: number(item.x, 0, -500000, 500000),
      y: number(item.y, 0, -500000, 500000),
      group,
      span: readSpan(item, i),
    })
  })
  if (!nodes.length && !allowEmpty) throw new Error('至少需要一个有效节点。')
  const edges: DiagramEdge[] = list(input.edges, '连线', maxEdges).map((raw, i) => {
    const data = object(raw, '连线')
    const from = id(data.from),
      to = id(data.to)
    if (from === to || !nodeKeys.has(from) || !nodeKeys.has(to))
      throw new Error('第 ' + (i + 1) + ' 条连线的起终点无效。')
    return edge(from, to, {
      id: unique(edgeKeys, id(data.id, 'e' + (i + 1))),
      label: text(data.label, '', 80),
      arrow: option(data.arrow, { end: '单向', none: '无', both: '双向' }, 'end'),
      routing: option(data.routing, routes, 'curve'),
      dashed: data.dashed === true,
    })
  })
  const calendar = input.calendar ? object(input.calendar, '日期设置') : {}
  const origin = text(calendar.origin, today(), 10, true)
  if (
    !/^\d{4}-\d\d-\d\d$/.test(origin) ||
    !Number.isFinite(Date.parse(origin)) ||
    new Date(origin).toISOString().slice(0, 10) !== origin
  )
    throw new Error('起始日期需使用有效的 YYYY-MM-DD 格式。')
  const layout = option(input.layout, layouts, fixed ? 'free' : edges.length ? 'horizontal' : 'grid')
  const board: BoardData = {
    ...base,
    nodes,
    edges,
    groups,
    layout,
    theme: option(input.theme, themeLabels, 'iris'),
    calendar: { origin, unit: option(calendar.unit, units, 'week') },
  }
  if (fixed && layout !== 'gantt') return board
  return arrange(board, layout === 'free' ? 'grid' : layout)
}

export function unwrap(value: string) {
  return value
    .trim()
    .replace(/^```(?:json|md|markdown)?\s*\n([\s\S]*?)\n```$/i, '$1')
    .trim()
}

export function outline(value: string, title?: string, mode: Layout = 'mind'): BoardData {
  const data = blank(title)
  const stack: { depth: number; id: string; tone: number }[] = []
  let branch = 0,
    lastHeading = -1
  const raw = value.split('<!-- lingyuan-connections -->')[0]
  const lines = raw.replace(/\r/g, '').split('\n')
  const first = lines.findIndex((line) => !!line.trim())
  if (
    first >= 0 &&
    !/^\s*(?:#|[-+*•]|\d+[.、)])\s+/.test(lines[first]) &&
    /^(?:[-+*•]|\d+[.、)])\s+/.test(lines.slice(first + 1).find((line) => !!line.trim()) || '')
  ) {
    lines[first] = '# ' + lines[first]
  }
  for (const line of lines) {
    if (!line.trim() || /^\s*---+\s*$/.test(line)) continue
    const heading = line.match(/^\s*(#{1,6})\s+(.+)$/)
    const item = line.match(/^(\s*)(?:[-+*•]|\d+[.、)])\s+(.+)$/)
    const indent = (item?.[1] || line.match(/^\s*/)?.[0] || '').replace(/\t/g, '  ').length
    if (heading) lastHeading = heading[1].length - 1
    const depth = heading ? lastHeading : Math.max(0, lastHeading + 1) + Math.floor(indent / 2)
    const body = clean((heading?.[2] || item?.[2] || line).replace(/\*\*/g, ''))
    if (!body) continue
    while (stack.length && stack.at(-1)!.depth >= depth) stack.pop()
    const parent = stack.at(-1)
    const [label, ...more] = body.split(/\s+[｜|]\s+/)
    const tone = stack.length <= 1 ? branch++ % 6 : parent!.tone
    const entry = node(text(label, '', 120, true), {
      tone,
      detail: text(more.join(' | '), '', 360),
      fill: parent ? 'soft' : 'solid',
    })
    data.nodes.push(entry)
    if (parent) data.edges.push(edge(parent.id, entry.id, { arrow: mode === 'mind' ? 'none' : 'end' }))
    stack.push({ depth, id: entry.id, tone })
    if (data.nodes.length > maxNodes) throw new Error('大纲超过 ' + maxNodes + ' 个节点。')
  }
  if (!data.nodes.length) throw new Error('请填写大纲内容。')
  if (!title) data.title = data.nodes[0].label.slice(0, 80)
  return arrange(data, mode)
}

export function importText(value: string, title?: string, mode?: Layout) {
  if (value.length > textLimit) throw new Error('白板文件过大，请拆分为小于 150 万字的文件。')
  const raw = unwrap(value)
  if (/^\s*<(?:\?xml|!doctype|svg|script|html)\b/i.test(raw))
    throw new Error('仅支持大纲或白板 JSON，不导入网页或外部 SVG。')
  if (!/^[\[{]/.test(raw)) return outline(raw, title, mode)
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    throw new Error('JSON 语法有误，请检查引号和逗号。')
  }
  const archive =
    !!decoded && typeof decoded === 'object' && 'format' in decoded && decoded.format === 'lingyuan.board'
  return parseBoard(Array.isArray(decoded) ? { nodes: decoded, title } : decoded, archive)
}

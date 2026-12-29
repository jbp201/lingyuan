import { partition, maxParts, type Deck, type Sheet, type Source } from '../assemble/pages'
import { asRanges, parsePages } from '../scan/ranges'

/** The model and page parser receive only this manifest. A File must never
 * cross the boundary into a tool, conversation entry or persisted draft. */
export type Input = { id: string; count: number }
export type Block = { source: string; pages: string; rotate?: number; newPart?: boolean }
export type Request = { blocks: Block[]; splitEvery?: number; splitAfter?: number[] }
export interface Plan {
  parts: Sheet[][]
  count: number
  removed: number
  repeated: number
  rotated: number
  unused: string[]
}
export const maxBlocks = 300
export const maxInstruction = 1800
export const maxExpression = 32000
export const manifest = (sources: Source[]): Input[] => sources.map(({ id, count }) => ({ id, count }))
const invalid = (message: string): never => {
  throw Error(message)
}
function object(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid(label + '必须是对象。')
  if (Object.keys(value).some((key) => !keys.includes(key))) return invalid(label + '包含不支持的参数。')
  return value as Record<string, unknown>
}
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

export function pageNumbers(source: Input, spec: string) {
  const { count, id } = source
  const all = () => Array.from({ length: count }, (_, i) => i + 1)
  let text = spec.normalize('NFKC').trim().toLowerCase()
  const omit = text.startsWith('!')
  if (omit) text = text.slice(1)
  text = text.replace(/^(?:全部|全部页|所有页|all)$/, '*')
  const mode = /^(odd|even|奇数|单数|偶数|双数)(?:页)?$/.exec(text)
  if (mode) {
    const odd = /^(odd|奇数|单数)$/.test(mode[1])
    return all().filter((n) => Boolean(n % 2) === (omit ? !odd : odd))
  }
  if (text === '*') return omit ? [] : all()
  const selected: number[] = []
  const used = new Set<number>()
  const list = text
    .replace(/(?<![a-z0-9])(?:最后一页|末页|last|end)(?![a-z0-9])/g, String(count))
    .replace(/[到~—–至]/g, '-')
    .split(/[,、]/)
  for (const token of list) {
    if (!/^\s*\d+\s*(?:-\s*\d+)?\s*$/.test(token))
      return invalid('文件 ' + id + ' 的页码无法识别。可填 1,3-5 或 5-1。')
    const { pages, error } = parsePages(token, count, count)
    if (error) return invalid('文件 ' + id + ' · ' + error)
    for (const n of pages) {
      if (used.has(n)) return invalid('文件 ' + id + ' 第 ' + n + ' 页在同一段中重复，请检查页码范围。')
      selected.push(n)
      used.add(n)
    }
  }
  return omit ? all().filter((n) => !used.has(n)) : selected
}

/** Validate after decoding regardless of the origin of the plan. Repeated
 * pages are allowed across outputs (for example, a shared cover), but never
 * twice inside one output where a sheet ID must be unique. */
export function compilePlan(raw: unknown, inputs: Input[], limit: number, blockLimit = maxBlocks): Plan {
  if (!inputs.length) return invalid('请先选择本机 PDF。')
  const req = object(raw, ['blocks', 'splitEvery', 'splitAfter'], '页码方案')
  if (!Array.isArray(req.blocks) || !req.blocks.length || req.blocks.length > blockLimit)
    return invalid('请提供 1 到 ' + blockLimit + ' 个页面段。')
  const sources = new Map(inputs.map((s) => [s.id, s]))
  let parts: Sheet[][] = [[]]
  let count = 0
  for (const [i, value] of req.blocks.entries()) {
    const label = '第 ' + (i + 1) + ' 段'
    const fields = object(value, ['source', 'pages', 'rotate', 'newPart'], label)
    const { source, pages, rotate = 0, newPart = false } = fields
    const input = typeof source === 'string' ? sources.get(source) : undefined
    if (!input)
      return invalid(label + '的文件代号无效，请使用 ' + inputs.map((s) => s.id).join('、') + '。')
    if (typeof pages !== 'string' || !pages.trim() || pages.length > maxExpression)
      return invalid(label + '须填写原文件的页码。')
    if (typeof rotate !== 'number' || ![0, 90, 180, 270].includes(rotate))
      return invalid(label + '的顺时针旋转角度只允许 0、90、180 或 270 度。')
    if (typeof newPart !== 'boolean' || (newPart && i === 0))
      return invalid(label + '的分份标记有误。第一段无需另起一份。')
    if (newPart) parts.push([])
    const numbers = pageNumbers(input, pages)
    if (!numbers.length) return invalid(label + '没有选中任何页。')
    count += numbers.length
    if (count > limit) return invalid('合计超过 ' + limit + ' 页，请分批处理。')
    const target = parts.at(-1)!
    for (const n of numbers) target.push({ id: input.id + ':' + n, source: input.id, n, turn: rotate })
  }
  if (req.splitEvery !== undefined || req.splitAfter !== undefined) {
    if (parts.length !== 1 || (req.splitEvery !== undefined && req.splitAfter !== undefined))
      return invalid('指定分卷、按页数拆分和按位置拆分只能选择一种。')
    const bySize = req.splitEvery !== undefined
    if (bySize && !positive(req.splitEvery)) return invalid('每份页数应为正整数。')
    if (positive(req.splitEvery) && req.splitEvery >= count)
      return invalid('选中的 ' + count + ' 页只够一份，请减少每份页数或直接保留一份。')
    let arg = String(req.splitEvery)
    if (!bySize) {
      const cuts = req.splitAfter
      if (!Array.isArray(cuts) || !cuts.length || cuts.length >= maxParts || !cuts.every(positive))
        return invalid('请按顺序填写需要分开的页码位置。')
      arg = cuts.join(',')
    }
    const split = partition(parts[0], bySize ? 'every' : 'cuts', arg)
    if (split.error) return invalid(split.error)
    parts = split.parts
  }
  if (!parts.length || parts.length > maxParts) return invalid('一次最多生成 ' + maxParts + ' 份 PDF。')
  const unique = new Set<string>()
  const used = new Set<string>()
  let rotated = 0
  for (const [index, part] of parts.entries()) {
    const present = new Set<string>()
    for (const page of part) {
      if (present.has(page.id))
        return invalid(
          '第 ' +
            (index + 1) +
            ' 份的 ' +
            page.source +
            ' 第 ' +
            page.n +
            ' 页重复，请更正。相同页可以放入不同的结果。',
        )
      present.add(page.id)
      unique.add(page.id)
      used.add(page.source)
      if (page.turn) rotated++
    }
  }
  return {
    parts,
    count,
    rotated,
    repeated: count - unique.size,
    removed: inputs.reduce((n, s) => n + s.count, 0) - unique.size,
    unused: inputs.filter((s) => !used.has(s.id)).map((s) => s.id),
  }
}

export function segments(part: Sheet[]): Block[] {
  const blocks: Block[] = []
  for (let i = 0; i < part.length; i++) {
    const { source, turn, n } = part[i]
    const numbers = [n]
    while (part[i + 1]?.source === source && part[i + 1].turn === turn) numbers.push(part[++i].n)
    blocks.push({ source, pages: asRanges(numbers).replaceAll(' ', ''), rotate: turn })
  }
  return blocks
}
export function describePart(part: Sheet[]) {
  return segments(part)
    .map((b) => b.source + ' 第 ' + b.pages + ' 页' + (b.rotate ? ' · 顺转 ' + b.rotate + '°' : ''))
    .join(' → ')
}
export function expression(plan: Plan) {
  return plan.parts
    .map((part) =>
      segments(part)
        .map((b) => b.source + ':' + b.pages + (b.rotate ? '@' + b.rotate : ''))
        .join('; '),
    )
    .join(' | ')
}

const pageLabel = (p: Sheet) =>
  p.source + ' 第 ' + p.n + ' 页' + (p.turn ? '，顺时针转 ' + p.turn + '°' : '，方向不变')
/** A second local interpretation can catch valid-looking plans whose
 * ordering differs from an explicit page instruction. Never auto-correct. */
export function firstDifference(model: Plan, local: Plan) {
  if (model.parts.length !== local.parts.length)
    return '模型拆成 ' + model.parts.length + ' 份，本机规则拆成 ' + local.parts.length + ' 份。'
  for (let i = 0; i < model.parts.length; i++) {
    const proposed = model.parts[i],
      expected = local.parts[i]
    const where = model.parts.length > 1 ? '第 ' + (i + 1) + ' 份' : ''
    if (proposed.length !== expected.length)
      return where + '模型选入 ' + proposed.length + ' 页，本机规则选入 ' + expected.length + ' 页。'
    for (let j = 0; j < proposed.length; j++) {
      const left = proposed[j],
        right = expected[j]
      if (left.id !== right.id || left.turn !== right.turn)
        return (
          where +
          '第 ' +
          (j + 1) +
          ' 页，模型为 ' +
          pageLabel(left) +
          '。本机规则为 ' +
          pageLabel(right) +
          '。'
        )
    }
  }
  return ''
}
export function riskCheck(plan: Plan, sources: Source[]) {
  const used = new Map(sources.map((s) => [s.id, s]))
  const marked: string[] = [],
    layers = new Set<string>()
  for (const [i, part] of plan.parts.entries()) {
    const affected: number[] = []
    for (const [n, page] of part.entries()) {
      const s = used.get(page.source)
      if (s?.marked.includes(page.n)) affected.push(n + 1)
      if (s?.layers) layers.add(s.id)
    }
    if (affected.length)
      marked.push(
        (plan.parts.length > 1 ? '第 ' + (i + 1) + ' 份 ' : '') + '第 ' + asRanges(affected) + ' 页',
      )
  }
  return { marked, layers: [...layers], review: !!marked.length || !!layers.size }
}
export function partDeck(part: Sheet[], sources: Source[]): Deck {
  const order = [...new Set(part.map((p) => p.source))]
  return {
    pages: part.map((p) => ({ ...p })),
    picked: new Set(),
    sources: order.map((id) => {
      const s = sources.find((v) => v.id === id)
      if (!s) throw Error('缺少文件 ' + id + '，请重新选择。')
      return { ...s, marked: s.marked.slice() }
    }),
  }
}

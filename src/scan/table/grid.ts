import type { LayoutToken, TextLayout } from '../../platform/contracts'
import { delimited } from '../../studio/sheets/delimited'
import { clamp } from '../geometry'
import { limits, type Axis, type Grid, type Rect } from './rulings'

export type Input = { tokens: LayoutToken[]; aspect: number; masks: Rect[] }
export type Cell = { text: string; masked: boolean; issue?: string }
export type Position = { row: number; col: number }
export type Divider = { axis: Axis; index: number }
export const cellId = ({ row, col }: Position) => row + ',' + col
const midX = (t: Rect) => (t.x0 + t.x1) / 2
const midY = (t: Rect) => (t.y0 + t.y1) / 2
export const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0

export function normalize(layout: TextLayout, masks: Rect[]): Input {
  const { width, height } = layout
  if (!(width > 0 && height > 0) || layout.tokens.length > 12000)
    throw new Error('无法确定本页文字位置，请缩小选区再试。')
  const tokens: LayoutToken[] = []
  for (const t of layout.tokens) {
    if (!t.text) continue
    const box = {
      ...t,
      x0: clamp(t.x0 / width, 0, 1),
      x1: clamp(t.x1 / width, 0, 1),
      y0: clamp(t.y0 / height, 0, 1),
      y1: clamp(t.y1 / height, 0, 1),
    }
    if (box.x0 < box.x1 && box.y0 < box.y1 && !masks.some((m) => overlaps(m, box))) tokens.push(box)
  }
  return { tokens, aspect: height / width, masks }
}

function baselines(tokens: LayoutToken[]) {
  const lines: { y: number; height: number; items: LayoutToken[] }[] = []
  for (const t of [...tokens].sort((a, b) => midY(a) - midY(b))) {
    const y = midY(t),
      height = t.y1 - t.y0
    const last = lines.at(-1)
    if (!last || y - last.y > Math.max(height, last.height) * 0.54) {
      lines.push({ y, height, items: [t] })
    } else {
      last.items.push(t)
      last.y += (y - last.y) / last.items.length
      last.height += (height - last.height) / last.items.length
    }
  }
  // Some CJK symbols have wide, overlapping boxes. Their leading edges preserve reading order.
  for (const line of lines)
    line.items.sort((a, b) => (a.word === b.word ? 0 : a.x0 - b.x0 || a.word - b.word))
  return lines
}

// In borderless tables a column boundary is a band of white space shared by multiple
// visual rows. A blank in one row must not shift any values that follow it to the left.
function gutters(lines: ReturnType<typeof baselines>, aspect: number) {
  const bins = 1024
  const spaces = new Int32Array(bins + 1)
  const ink = new Int32Array(bins + 1)
  const minGap = Math.max(0.009, median(lines.map((l) => l.height)) * aspect * 0.83)
  const vote = (hist: Int32Array, left: number, right: number) => {
    const a = Math.round(left * bins),
      b = Math.round(right * bins)
    if (a < b) {
      hist[a]++
      hist[b]--
    }
  }
  for (const line of lines) {
    let right = 0
    for (const item of line.items) {
      if (right > 0 && item.x0 - right >= minGap) vote(spaces, right, item.x0)
      vote(ink, item.x0, item.x1)
      right = Math.max(right, item.x1)
    }
  }
  const required = lines.length === 1 ? 1 : Math.max(2, Math.ceil(lines.length * 0.38))
  let s = 0,
    i = 0,
    start = -1
  const cuts = [0]
  for (let b = 0; b <= bins; b++) {
    s += spaces[b]
    i += ink[b]
    if (s >= required && i === 0) {
      if (start < 0) start = b
    } else if (start >= 0) {
      const center = (start + b) / (2 * bins)
      if ((b - start) / bins >= minGap * 0.35 && center - cuts[cuts.length - 1] >= 0.012) cuts.push(center)
      start = -1
    }
  }
  return [...cuts, 1]
}

export function initialGrid(source: Input, rules: Grid): Grid {
  const within = (v: number, edges: number[]) =>
    edges.length < 2 || (v >= edges[0] && v <= edges[edges.length - 1])
  const lines = baselines(source.tokens.filter((t) => within(midX(t), rules.x) && within(midY(t), rules.y)))
  const x = rules.x.length >= 2 ? rules.x : gutters(lines, source.aspect)
  const y =
    rules.y.length >= 2 ? rules.y : [0, ...lines.slice(1).map((line, i) => (line.y + lines[i].y) / 2), 1]
  if (x.length > limits.x + 1 || y.length > limits.y + 1)
    throw new Error('本页包含太多行列，请先裁切到需要的区域。')
  return { x, y }
}

export function band(edges: number[], value: number) {
  if (value < edges[0] || value > edges[edges.length - 1]) return -1
  let low = 0,
    high = edges.length - 1
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (edges[mid] <= value) low = mid
    else high = mid
  }
  return low
}
export function bounds(grid: Grid, { row, col }: Position): Rect {
  return { x0: grid.x[col], x1: grid.x[col + 1], y0: grid.y[row], y1: grid.y[row + 1] }
}

function rowText(items: LayoutToken[], height: number) {
  let out = ''
  for (let i = 0; i < items.length; i++) {
    const t = items[i],
      prev = items[i - 1]
    if (prev && !/\s$/u.test(out) && !/^\s/u.test(t.text)) {
      const gap = (t.x0 - prev.x1) / height
      const han = /\p{Script=Han}$/u.test(out) && /^\p{Script=Han}/u.test(t.text)
      const amount = /[\d¥￥$+.,−-]$/u.test(out) && /^[\d.,%％]/u.test(t.text)
      if (gap > 0.88 || (prev.word !== t.word && gap > (han ? 0.65 : amount ? 0.42 : 0.15))) out += ' '
    }
    out += t.text
  }
  return out
}
export function arrange(source: Input, grid: Grid) {
  const buckets = Array.from({ length: grid.y.length - 1 }, () =>
    Array.from({ length: grid.x.length - 1 }, () => [] as LayoutToken[]),
  )
  let outside = 0
  for (const token of source.tokens) {
    const row = band(grid.y, midY(token)),
      col = band(grid.x, midX(token))
    if (row < 0 || col < 0) {
      outside++
      continue
    }
    buckets[row][col].push(token)
  }
  const cells: Cell[][] = buckets.map((row, r) =>
    row.map((items, c) => {
      const rect = bounds(grid, { row: r, col: c })
      if (source.masks.some((m) => overlaps(m, rect))) return { text: '', masked: true }
      const crosses = items.some(
        (t) =>
          t.x0 < rect.x0 - 0.001 ||
          t.x1 > rect.x1 + 0.001 ||
          t.y0 < rect.y0 - 0.001 ||
          t.y1 > rect.y1 + 0.001,
      )
      const text = baselines(items)
        .map((line) => rowText(line.items, line.height * source.aspect))
        .join('\n')
      const issue = !text.trim()
        ? '空白格，请核对是否漏字'
        : crosses
          ? '文字跨过了分隔线'
          : /\d[ \t]+\d/u.test(text)
            ? '数字间有空隙，请核对小数点'
            : items.some((t) => t.confidence != null && t.confidence < 0.76)
              ? '识别结果需要核对'
              : undefined
      return { text, masked: false, issue }
    }),
  )
  return { cells, outside }
}

export function move(grid: Grid, { axis, index }: Divider, value: number) {
  const edges = grid[axis].slice()
  const min = index === 0 ? 0 : edges[index - 1] + 0.002
  const max = index === edges.length - 1 ? 1 : edges[index + 1] - 0.002
  if (min > max) return grid
  edges[index] = clamp(value, min, max)
  return { ...grid, [axis]: edges }
}

export function split(grid: Grid, axis: Axis, at: number) {
  const edges = grid[axis].slice()
  if (edges.length > limits[axis] || edges[at + 1] - edges[at] < 0.004) return grid
  edges.splice(at + 1, 0, (edges[at] + edges[at + 1]) / 2)
  return { ...grid, [axis]: edges }
}
export function merge(grid: Grid, { axis, index }: Divider) {
  const edges = grid[axis].slice()
  if (index <= 0 || index >= edges.length - 1) return grid
  edges.splice(index, 1)
  return { ...grid, [axis]: edges }
}

// A cell photographed from paper must never become a formula when it reaches a spreadsheet.
// Preserve ordinary signed amounts and literal leading apostrophes in the workbench.
function literal(text: string, inWorkbook: boolean) {
  const clean = text
    .normalize('NFKC')
    .replace(/^[\s\p{Cc}\p{Cf}]+/u, '')
    .trimEnd()
  if (inWorkbook && (text.startsWith("'") || text !== text.trim())) return "'" + text
  if (!/^[=+@-]/.test(clean)) return text
  if (/^[+-]\s*[¥￥$€£]?\s*(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(clean))
    return text
  return "'" + text
}
export function asTsv(rows: string[][], inWorkbook = false) {
  return delimited(
    rows.map((row) => row.map((text) => literal(text, inWorkbook))),
    '\t',
  )
}

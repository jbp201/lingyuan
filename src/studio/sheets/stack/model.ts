import type { Worksheet } from '../../model'
import type { StackSheetHints } from '../excel'
import type { Range } from '../ranges'
import { maxCells, widthOf } from '../delimited'

export interface Stamp {
  id: string
  revision: number
  createdAt: number
  updatedAt: number
}
export interface Source {
  id: string
  book: string
  origin: 'current' | 'library' | 'xlsx' | 'delimited'
  title: string
  tab: number
  sheet: Worksheet
  first: number
  last: number
  width: number
  cells: number
  chars: number
  stamp?: Stamp
  hints?: StackSheetHints
  widths?: Record<string, number>
  hiddenSheets?: number
}
export interface Batch {
  id: string
  title: string
  choices: Source[]
}
export type Mapping = { mode: 'column' | 'custom'; name: string } | { mode: 'ignore' }
export interface Input {
  src: Source
  alias: string
  header: string
  last: string
  left: number
  right: number
  rules: Record<number, Mapping>
}
export const short = (value: string, n = 50) => (value.length <= n ? value : value.slice(0, n - 1) + '…')
export const safeName = (name: string) => name.split(/[\\/]/).at(-1)?.trim() || '未命名工作簿'
export function source(
  base: Omit<Source, 'first' | 'last' | 'width' | 'cells' | 'chars'>,
): Source | undefined {
  const sheet = base.sheet
  if (sheet.pivot) return
  let first = -1,
    last = -1,
    cells = 0,
    chars = 0
  for (const [i, row] of sheet.rows.entries()) {
    cells += row.length
    let used = false
    for (const v of row)
      if (v) {
        used = true
        chars += v.length
      }
    if (used) {
      if (first < 0) first = i
      last = i
    }
  }
  if (first < 0 || last <= first) return
  return { ...base, first, last, cells, chars, width: widthOf(sheet.rows) }
}
export type Run = (message: string, task: (signal: AbortSignal) => Promise<void>) => void
export function ensureRoom(items: Source[], pending = false) {
  if (!pending && items.length > 48) throw Error('一次最多选择 48 张明细表，请分批汇总。')
  let cells = 0,
    chars = 0
  for (const item of items) {
    cells += item.cells
    chars += item.chars
  }
  if (cells > maxCells * 2 || chars > 24_000_000)
    throw Error('所选原表合计超过 50 万格或 2,400 万字符，请分批汇总。')
}
export function addSource(previous: Input[], src: Source) {
  if (previous.some((e) => e.src.id === src.id)) return previous
  ensureRoom([...previous.map((i) => i.src), src])
  const name = src.title.trim().slice(0, 140) || '工作簿'
  let alias = previous.find((v) => v.src.book === src.book)?.alias ?? name
  for (let n = 2; previous.some((v) => v.alias.trim() === alias && v.src.book !== src.book); n++)
    alias = name + '（' + n + '）'
  const entry: Input = {
    src,
    alias,
    header: String(src.first + 1),
    last: String(src.last + 1),
    left: 0,
    right: src.width - 1,
    rules: {},
  }
  return [...previous, entry]
}
export function area(input: Input): Range | undefined {
  const { src, header, last, left, right } = input
  if (!/^\d+$/.test(header) || !/^\d+$/.test(last)) return
  const top = Number(header) - 1,
    bottom = Number(last) - 1
  if (
    top < 0 ||
    top >= bottom ||
    bottom >= src.sheet.rows.length ||
    left < 0 ||
    left > right ||
    right >= src.width
  )
    return
  return { top, bottom, left, right }
}

export function sourceProblem(inputs: Input[], item: Input) {
  const name = item.alias.trim()
  if (!name) return '请填写来源标记。'
  if (
    inputs.some(
      (other) =>
        other !== item && other.alias.trim() === name && other.src.sheet.name === item.src.sheet.name,
    )
  )
    return '有另一张表使用相同的来源标记和表名，请区分来源。'
  const range = area(item)
  if (!range) return '请设置有效的表头行和末行，表头下至少留一行。'
  if (item.src.hints?.hiddenRows.has(range.top)) return '第 ' + item.header + ' 行已隐藏，请改选可见表头。'
  const rows = item.src.sheet.rows
  if (!rows[range.top]?.some((v, x) => x >= range.left && x <= range.right && v.trim()))
    return '表头行为空，请重新选择。'
  for (let y = range.top + 1; y <= range.bottom; y++) {
    if (rows[y]?.some((v, x) => x >= range.left && x <= range.right && v !== '')) return ''
  }
  return '所选范围中没有可见明细。'
}

import type { Workbook, Worksheet } from '../../model'
import { summaryRow } from '../analysis'
import { address, checkDimensions, maxCells, maxCols, maxRows } from '../delimited'
import { area } from './model'
import type { Layout, Plan } from './plan'
import { asText, cellAt, plain, validText, type Cell } from './values'

export interface Datum extends Cell {
  target: number
  x: number
}
export interface RecordLine {
  id: number
  layout: Layout
  y: number
  cells: Datum[]
  signature: string
  flags: string[]
  summary: boolean
  formulas: number
  invalid: boolean
}
export interface Review {
  plan: Plan
  rows: RecordLine[]
  empty: number
  ignored: number
  hidden: number
  formulas: number
}
export interface Group {
  number: number
  rows: RecordLine[]
  conflict: boolean
  different: Set<number>
}
export interface Duplicates {
  groups: Group[]
  byRow: Map<number, Group>
  unknown: Set<number>
  repeated: RecordLine[]
}

export async function buildReview(plan: Plan, signal: AbortSignal): Promise<Review> {
  if (plan.error || plan.sheets.length < 2 || !plan.fields.length)
    throw Error(plan.error || '请先选择来源和对应字段。')
  const rows: RecordLine[] = []
  let empty = 0,
    ignored = 0,
    hidden = 0,
    formulas = 0,
    clock = performance.now()
  const exact = new Map<string, string>()
  for (const layout of plan.sheets) {
    const { input, targets } = layout
    const { src } = input
    const range = area(input)!
    const before = rows.length
    for (let y = range.top + 1; y <= range.bottom; y++) {
      if ((y & 31) === 0 && performance.now() - clock >= 12) {
        await new Promise<void>((done) => setTimeout(done, 0))
        clock = performance.now()
      }
      signal.throwIfAborted()
      if (src.hints?.hiddenRows.has(y)) {
        hidden++
        continue
      }
      const row = src.sheet.rows[y] ?? []
      if (!row.some((raw, x) => x >= range.left && x <= range.right && raw !== '')) {
        empty++
        continue
      }
      const cells: Datum[] = []
      let formula = 0,
        precision = false,
        invalid = false,
        cellError = false
      for (const { x, target } of targets) {
        if (!row[x]) continue
        const cell = cellAt(src, y, x, plan.fields[target].text)
        if (!cell.text) continue
        if (cell.formula) formula++
        if (cell.imprecise) precision = true
        if (!validText(cell.text)) invalid = true
        if (/^#(?:N\/A|REF!|CYCLE!|DIV\/0!|VALUE!|NUM!|NAME\?|NULL!|SPILL!)$/i.test(cell.text))
          cellError = true
        cells.push({ ...cell, target, x })
      }
      if (!cells.length) {
        ignored++
        continue
      }
      if (rows.length >= maxRows * 2) throw Error('待核对的明细超过 2 万行，请缩小范围或分批汇总。')
      const total = summaryRow(row.slice(range.left, range.right + 1).map((v) => plain(src, v)))
      const heading =
        targets.length > 1 &&
        targets.every((col) => col.label && plain(src, row[col.x] ?? '').trim() === col.label)
      const flags = [
        total && '疑似合计',
        heading && '重复表头',
        formula && '公式转文字',
        precision && '长数值可能已舍入',
        invalid && '超长或含不支持的字符',
        cellError && '疑似错误值',
      ].filter((v): v is string => typeof v === 'string')
      // Field indices distinguish a missing A from a missing B. A quoted
      // number is not identical to a numeric cell, even when it looks alike.
      const signature = JSON.stringify(cells.map((c) => [c.target, c.raw, c.format ?? '']))
      const token = exact.get(signature) ?? String(rows.length)
      if (!exact.has(signature)) exact.set(signature, token)
      rows.push({
        id: rows.length,
        layout,
        y,
        cells,
        signature: token,
        flags,
        summary: total || heading,
        formulas: formula,
        invalid,
      })
      formulas += formula
    }
    if (rows.length === before)
      throw Error('「' + input.alias + '」没有可汇入的非空明细，请检查范围和忽略的列。')
  }
  signal.throwIfAborted()
  return { plan, rows, empty, ignored, hidden, formulas }
}

export function duplicates(rows: RecordLine[], column: number): Duplicates {
  const sets = new Map<string, RecordLine[]>()
  const unknown = new Set<number>()
  for (const row of rows) {
    let key = row.signature
    if (column >= 0) {
      const field = row.cells.find((c) => c.target === column)
      if (!field?.text.trim() || field.formula || field.imprecise) {
        unknown.add(row.id)
        continue
      }
      key = field.text
    }
    const entries = sets.get(key)
    if (entries) entries.push(row)
    else sets.set(key, [row])
  }
  const groups: Group[] = [],
    byRow = new Map<number, Group>(),
    repeated: RecordLine[] = []
  for (const entries of sets.values()) {
    if (entries.length < 2) continue
    const different = new Set<number>()
    const first = new Map(entries[0].cells.map((cell) => [cell.target, cell]))
    for (const row of entries)
      if (row.signature !== entries[0].signature) {
        const present = new Set<number>()
        for (const c of row.cells) {
          present.add(c.target)
          const ref = first.get(c.target)
          if (c.raw !== ref?.raw || c.format !== ref?.format) different.add(c.target)
        }
        for (const x of first.keys()) if (!present.has(x)) different.add(x)
      }
    const group = { number: groups.length + 1, rows: entries, conflict: different.size > 0, different }
    groups.push(group)
    for (const record of entries) {
      byRow.set(record.id, group)
      repeated.push(record)
    }
  }
  return { byRow, unknown, groups, repeated }
}

export function duplicateTails(data: Duplicates, skip: ReadonlySet<number>) {
  const removals: number[] = []
  for (const g of data.groups) {
    if (g.conflict || g.rows.some((r) => r.flags.length)) continue
    let seen = false
    for (const r of g.rows)
      if (!skip.has(r.id)) {
        if (seen) removals.push(r.id)
        seen = true
      }
  }
  return removals
}
export const headings = (plan: Plan) => [...plan.fields.map((f) => f.name), ...plan.trace]
export const origin = (r: RecordLine) => [
  r.layout.input.alias.trim(),
  r.layout.input.src.sheet.name,
  String(r.y + 1),
]
export function outputProblem(review: Review, skip: ReadonlySet<number>) {
  const kept = review.rows.filter((r) => !skip.has(r.id))
  if (!kept.length) return '没有保留任何明细。'
  const columns = headings(review.plan).length
  if (columns > maxCols || kept.length + 1 > maxRows || columns * (kept.length + 1) > maxCells)
    return '含表头和来源列，单表最多 1 万行、200 列、25 万格。请减少列或分批汇总。'
  const invalid = kept.find((r) => r.invalid)
  if (invalid) return origin(invalid).join(' · ') + ' 行含超长或不支持的字符，请排除此行或忽略相应列。'
  return ''
}
export function resultBook(review: Review, skip: ReadonlySet<number>): Workbook {
  const why = outputProblem(review, skip)
  if (why) throw Error(why)
  const { plan } = review
  const headers = headings(plan).map(asText)
  const out: Worksheet = { name: '汇总明细', rows: [headers] }
  for (const row of review.rows) {
    if (skip.has(row.id)) continue
    const record = Array<string>(plan.fields.length).fill('')
    for (const cell of row.cells) {
      record[cell.target] = cell.raw
      if (cell.format) {
        out.percentFormats ??= {}
        out.percentFormats[address(out.rows.length, cell.target)] = cell.format
      }
    }
    if (plan.trace.length) {
      const [file, sheet, number] = origin(row)
      record.push(asText(file), asText(sheet), number)
    }
    if (record.some((cell) => cell.startsWith('='))) throw Error('存在尚未转成文字的公式，未生成副本。')
    out.rows.push(record)
  }
  checkDimensions(out.rows.length, headers.length, out.rows.length * headers.length)
  return { kind: 'sheet', active: 0, sheets: [out] }
}

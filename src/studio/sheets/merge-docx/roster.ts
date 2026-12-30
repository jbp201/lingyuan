import { fileStem, type Worksheet } from '../../model'
import { summaryRow, type Calculate } from '../analysis'
import { address, columnName, maxCells } from '../delimited'
import { emptyRecord } from '../empty-record'
import { totalLine } from '../generated/types'
import { displayCell } from '../formula'
import { cellError } from '../pivot-fields'
import type { Range } from '../ranges'
import { bind, readCell, type Binding } from './format'

export type Column = { index: number; title: string; letter: string }
export type Plan = { area: Range; columns: Column[]; bindings: Binding[]; filename: number }
export type Entry = {
  row: number
  name: string
  stem: string
  record: Map<string, string>
  problems: string[]
  blanks: string[]
  units: string[]
}
export type List = { entries: Entry[]; empty: number; totals: number }
const normal = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
const personal =
  /^(?:姓名|学生姓名|员工姓名|参会人姓名|联系人|收件人|老师姓名|教师姓名|人员姓名|名字|学员姓名|成员姓名|name|fullname)$/
const sameRole = [
  personal,
  /^(?:学号|学生编号|学生号|studentid)$/,
  /^(?:工号|员工编号|职工号|教工号)$/,
  /^(?:手机|移动电话|手机号|手机号码)$/,
  /^(?:电子邮箱|邮箱|电子邮件|email|e-mail)$/,
  /^(?:学院|院系|学院名称|院系名称)$/,
  /^(?:部门|部门名称|所在部门)$/,
  /^(?:班级|班级名称|所在班级)$/,
]
const only = (xs: Column[]) => (xs.length === 1 ? xs[0].index : -1)

/** The only automatic match is one unambiguous heading. A suggestion is
 * never a binding: the user must choose it or map the field manually. */
export function suggestion(title: string, columns: Column[]) {
  const key = normal(title)
  const exact = columns.filter((c) => normal(c.title) === key)
  if (exact.length) return only(exact)
  const pattern = sameRole.find((re) => re.test(key))
  return pattern ? only(columns.filter((c) => pattern.test(normal(c.title)))) : -1
}
export function setup(sheet: Worksheet, calculate: Calculate, keys: string[], area: Range): Plan {
  const columns = Array.from({ length: area.right - area.left + 1 }, (_, n) => {
    const index = area.left + n,
      result = calculate(area.top, index)
    const title = cellError(result) ? '' : displayCell(sheet, area.top, index, result.value).trim()
    return { index, title, letter: columnName(index) }
  })
  const bindings = keys.map((key) => {
    const matches = columns.filter((c) => normal(c.title) === normal(key))
    return bind(key, matches.length === 1 && matches[0].title === key ? matches[0].index : -1)
  })
  const filename = only(
    columns.filter((c) => personal.test(normal(c.title)) && bindings.some((b) => b.column === c.index)),
  )
  return { area, columns, bindings, filename }
}

export const rowNo = (row: number) => String(row + 1).padStart(4, '0')
export const stemOf = (row: number, name: string) =>
  rowNo(row) + (name ? '-' + fileStem([...name].slice(0, 48).join('')) : '-通知')
function entry(sheet: Worksheet, calculate: Calculate, row: number, plan: Plan): Entry {
  const { filename, bindings } = plan
  const record = new Map<string, string>()
  const problems: string[] = [],
    blanks: string[] = [],
    units: string[] = []
  const nameFields = bindings.filter((b) => b.column === filename)
  let name = ''
  for (const b of bindings) {
    if (b.column < 0) continue
    const cell = readCell(sheet, calculate, row, b)
    if (cell.issue) {
      problems.push(address(row, b.column) + ' ' + b.key + ' · ' + cell.issue)
      continue
    }
    if (!cell.value) blanks.push(b.key)
    if (cell.unit) units.push(address(row, b.column) + ' ' + b.key + ' · ' + cell.value)
    record.set(b.key, cell.value)
    if (nameFields.length === 1 && b.column === filename) name = cell.value.trim()
  }
  if (filename >= 0) {
    if (nameFields.length !== 1) {
      const cell = readCell(sheet, calculate, row, bind('', filename))
      if (cell.issue) problems.push(address(row, filename) + ' 文件名 · ' + cell.issue)
      else name = cell.value.trim()
    } else if (!name && record.has(nameFields[0].key)) {
      problems.push(address(row, filename) + ' 文件名缺值，可改用行号')
    }
  }
  if (!problems.length && record.size === bindings.length && blanks.length === record.size)
    problems.push('全部替换字段为空')
  return { row, name, stem: stemOf(row, name), record, problems, blanks, units }
}

export async function scan(
  sheet: Worksheet,
  calculate: Calculate,
  plan: Plan,
  signal: AbortSignal,
): Promise<List> {
  const { area, bindings } = plan
  const result: List = { entries: [], empty: 0, totals: 0 }
  const pivot = sheet.pivot
  const totals = new Set<number>(pivot && !pivot.modified ? pivot.layout.subtotals : [])
  if (pivot && !pivot.modified && pivot.layout.totalRow !== undefined) totals.add(pivot.layout.totalRow)
  let size = 0,
    at = performance.now()
  for (let row = area.top + 1; row <= area.bottom; row++) {
    if (performance.now() - at > 14) {
      await new Promise<void>((ok) => setTimeout(ok, 0))
      at = performance.now()
    }
    signal.throwIfAborted()
    const line = sheet.rows[row] ?? [],
      cells = line.slice(area.left, area.right + 1)
    if (!cells.some((v) => v?.trim()) || emptyRecord(cells, (n) => calculate(row, area.left + n))) {
      result.empty++
      continue
    }
    if (
      totals.has(row) ||
      summaryRow(cells) ||
      summaryRow(line) ||
      totalLine(cells) ||
      (!!sheet.generated && totalLine(line))
    ) {
      result.totals++
      continue
    }
    const item = entry(sheet, calculate, row, plan)
    size += item.name.length
    for (const value of item.record.values()) size += value.length
    if (size > 8_000_000 || (result.entries.length + 1) * bindings.length > maxCells)
      throw Error('套用结果过多，请分段缩小名单范围。')
    result.entries.push(item)
  }
  return result
}

/** Only compare names that go into this batch, after path sanitization.
 * The actual sheet row is always the first part of a filename. */
export function duplicateRows(entries: Entry[]) {
  const first = new Map<string, number>(),
    rows = new Set<number>()
  function track(key: string, row: number) {
    const previous = first.get(key)
    if (previous === undefined) first.set(key, row)
    else {
      rows.add(previous)
      rows.add(row)
    }
  }
  for (const item of entries) {
    if (item.name) track('file:' + normal(item.stem.slice(item.stem.indexOf('-') + 1)), item.row)
    for (const [key, value] of item.record) {
      if (value && personal.test(normal(key))) track(key + ':' + normal(value), item.row)
    }
  }
  return rows
}

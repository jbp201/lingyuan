import type { Workbook, Worksheet } from '../../studio/model'
import { columnName, checkDimensions, widthOf } from '../../studio/sheets/delimited'

export type Field = { column: number; name: string; sample: string; duplicate: boolean; automatic: boolean }
export type Table = {
  index: number
  name: string
  sheet: Worksheet
  header: number
  last: number
  fields: Field[]
}
export type Span = { index: number; header: string; last: string }
export type Key = { left: number; right: number }
export type Match = { left: Field; right: Field }
export type Mapping = {
  left: Table
  right: Table
  keys: Match[]
  values: Match[]
  oldOnly: Field[]
  newOnly: Field[]
}
export type Side = 'left' | 'right'
export const plain = (raw: string = '') => (raw.startsWith("'") ? raw.slice(1) : raw)
export const rawAt = (t: Table, row: number, col: number) => t.sheet.rows[row]?.[col] ?? ''
export const fieldName = (f: Field) => columnName(f.column) + ' · ' + (f.name || '空表头')
export function short(text: string, max = 42) {
  return text.length > max ? text.slice(0, max).replace(/[\uD800-\uDBFF]$/u, '') + '…' : text
}
const isIdentifier = (s: string) =>
  /^(?:(?:学生|学员|员工|职工|项目|订单|物品|资产|客户|设备|业务|申请|课程|合同|考生|样本|登记)?(?:编号|代码)|学号|工号|考号|订单号|id)$/iu.test(
    s,
  )

export function initial(book: Workbook, index?: number): Span {
  const i =
    index ??
    (book.sheets[book.active] && !book.sheets[book.active].pivot
      ? book.active
      : Math.max(
          0,
          book.sheets.findIndex((s) => !s.pivot),
        ))
  const rows = book.sheets[i]?.rows ?? []
  let first = rows.findIndex((row) => row.some((v) => plain(v).trim()))
  if (first < 0) first = 0
  // Skip a possible report title only when a known identifier heading
  // follows. A multi-cell first record is not a header by itself.
  const initialNames = rows[first]?.map((v) => plain(v).trim()).filter(Boolean) ?? []
  if (initialNames.length === 1 && !isIdentifier(initialNames[0])) {
    const at = rows
      .slice(first + 1, first + 4)
      .findIndex((row) => row.some((s) => isIdentifier(plain(s).trim())))
    if (at >= 0) first += at + 1
  }
  return { index: i, header: String(first + 1), last: String(rows.length) }
}
function positive(x: string) {
  return /^[1-9]\d{0,4}$/.test(x.trim()) ? Number(x) - 1 : -1
}

export function table(book: Workbook, selection: Span): Table {
  const sheet = book.sheets[selection.index]
  if (!sheet || sheet.pivot) throw Error('请选择明细工作表，透视结果不参与按编号核对。')
  const rows = sheet.rows,
    width = widthOf(rows)
  checkDimensions(rows.length, width, rows.length * width)
  if (!width || !rows.length) throw Error('该工作表为空。')
  const header = positive(selection.header),
    last = positive(selection.last)
  if (header < 0 || last < header || last >= rows.length)
    throw Error('请在第 1 到 ' + rows.length + ' 行内指定表头和末行。')
  const fields: Field[] = []
  const counts = new Map<string, number>()
  for (let column = 0; column < width; column++) {
    const title = rows[header][column] ?? ''
    const name = plain(title).trim()
    let sample = ''
    for (let y = header + 1; y <= last; y++) {
      const raw = rows[y][column] ?? ''
      if (!plain(raw).trim()) continue
      sample = short(plain(raw), 24)
      break
    }
    if (!name && !sample) continue
    fields.push({
      column,
      name,
      sample,
      duplicate: false,
      automatic: !!name && !title.startsWith('=') && !/\p{Cf}/u.test(name),
    })
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  for (const field of fields) {
    field.duplicate = !!field.name && counts.get(field.name)! > 1
    if (field.duplicate) field.automatic = false
  }
  if (!fields.length) throw Error('所选范围没有可以识别的字段。')
  return { sheet, index: selection.index, name: sheet.name, header, last, fields }
}

// Only exact, unique header names. Never infer a relationship from a
// column's position or a sample value. The user can override both sides.
export function suggested(left: Table, right: Table): Key {
  for (const entry of left.fields) {
    if (!entry.automatic || !isIdentifier(entry.name)) continue
    const peer = right.fields.find((f) => f.automatic && f.name === entry.name)
    if (peer) return { left: entry.column, right: peer.column }
  }
  return { left: -1, right: -1 }
}

export function mapFields(
  left: Table,
  right: Table,
  columns: Key[],
  choices: Record<number, number>,
): Mapping {
  if (columns.length < 1 || columns.length > 2) throw Error('请选择一列或两列用于配对。')
  const old = new Set<number>(),
    now = new Set<number>()
  const keys: Match[] = [],
    values: Match[] = []
  function match(a: Field, b: Field) {
    if (old.has(a.column) || now.has(b.column)) throw Error('同一列不能重复配对。')
    old.add(a.column)
    now.add(b.column)
    return { left: a, right: b }
  }
  for (const key of columns) {
    const a = left.fields.find((f) => f.column === key.left)
    const b = right.fields.find((f) => f.column === key.right)
    if (!a || !b) throw Error('请分别指定旧表和现表中的编号列。')
    keys.push(match(a, b))
  }
  const newer = new Map(right.fields.filter((f) => f.automatic).map((f) => [f.name, f]))
  const reserved = new Set(Object.values(choices))
  for (const a of left.fields) {
    if (old.has(a.column)) continue
    const x = choices[a.column]
    if (x === -1) continue
    if (x !== undefined) {
      const target = right.fields.find((f) => f.column === x)
      if (!target) throw Error('字段已改变，请重新核对对应列。')
      values.push(match(a, target))
    } else {
      const b = a.automatic ? newer.get(a.name) : undefined
      if (b && !reserved.has(b.column) && !now.has(b.column)) values.push(match(a, b))
    }
  }
  return {
    left,
    right,
    keys,
    values,
    oldOnly: left.fields.filter((f) => !old.has(f.column)),
    newOnly: right.fields.filter((f) => !now.has(f.column)),
  }
}

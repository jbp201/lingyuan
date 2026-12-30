import type { Workbook, Worksheet } from '../../model'
import { address, columnName } from '../delimited'
import { parseRange, rangeName, type Range } from '../ranges'
import { summaryRow, type Calculate } from '../analysis'
import { totalLine } from '../generated/types'
import { cellError } from '../pivot-fields'
import { reportStatus } from '../pivot-workbook'
import { displayCell } from '../formula'
import { emptyRecord } from '../empty-record'
import {
  names,
  slots,
  type Field,
  type List,
  type Mapping,
  type Person,
  type Slot,
  type Spec,
  type Value,
} from './model'

export const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]+/gu, ' ').trim()
const key = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const primary =
  /^(?:姓名|人员姓名|成员姓名|学生姓名|教师姓名|参会人(?:员)?|代表姓名|讲者|称呼|名称|主文字|品名|物品|物品名|设备名|项目名称|产品名|清单名称|设备名称|商品名称|资料名|文件名|资料名称|物品名称|资产名称|标题|name|fullname|participant|item|title)$/i
const familiar =
  /^(?:序号|编号|资产编号|学号|工号|单位|部门|院系|学院|姓名|班级|职务|职位|岗位|团队|地点|时间|组别|分组|数量|规格|型号|代码|备注|id|number|code|group|organization|company)$/i

export function bounds(sheet: Worksheet): Range {
  let top = Infinity,
    left = Infinity,
    bottom = -1,
    right = -1
  for (const [row, line] of sheet.rows.entries())
    for (const [col, value] of line.entries()) {
      if (!value?.trim()) continue
      top = Math.min(top, row)
      bottom = row
      left = Math.min(left, col)
      right = Math.max(right, col)
    }
  return bottom < 0 ? { top: 0, left: 0, bottom: 0, right: 0 } : { top, left, bottom, right }
}
export function areaOf(raw: string, sheet: Worksheet) {
  const area = parseRange(raw.trim().normalize('NFKC'))
  if (!area || area.top >= sheet.rows.length) throw Error('请用工作表内的单元格地址填写区域，例如 A1:D15。')
  return area
}
export function setup(sheet: Worksheet, evaluate: Calculate, area: Range, firstHeading?: boolean): Spec {
  const entries = Array.from({ length: area.right - area.left + 1 }, (_, i) => {
    const index = area.left + i
    const result = evaluate(area.top, index)
    const title = cellError(result) ? '' : clean(displayCell(sheet, area.top, index, result.value))
    return { index, letter: columnName(index), title }
  })
  const header =
    firstHeading ??
    (area.bottom > area.top &&
      ((!!(sheet.generated || sheet.pivot) && area.top === 0) ||
        entries.some((f) => primary.test(key(f.title)) || familiar.test(key(f.title)))))
  const fields: Field[] = entries.map((f) => ({
    ...f,
    title: header && f.title ? f.title : f.letter + ' 列',
  }))
  const suggested = fields.find((f) => primary.test(key(f.title)))?.index
  // An unfamiliar roster may put an ID, phone number or private note first.
  // Only suggest a primary when the heading or single column is unambiguous.
  const mapping: Mapping = {
    primary: suggested ?? (fields.length === 1 ? fields[0].index : -1),
    unit: -1,
    secondary: -1,
    code: -1,
  }
  return { area, header, fields, mapping, digits: 0 }
}
function read(
  sheet: Worksheet,
  calculate: Calculate,
  row: number,
  column: number,
  slot: Slot,
  digits: number,
): Value {
  const raw = sheet.rows[row]?.[column] ?? ''
  const formula = raw.startsWith('=')
  const result = calculate(row, column)
  const data: Value = { slot, column, address: address(row, column), display: '', formula }
  if (cellError(result) && !raw.startsWith("'")) return { ...data, error: '单元格有错误值，请先核对' }
  const n = result.value
  if (typeof n === 'number' && Number.isInteger(n) && !Number.isSafeInteger(n))
    return { ...data, error: '整数超出可准确表示的范围，请在源表中按文本保存' }
  const literal = raw.replace(/^'/, '').trim()
  // Keep genuine text spellings, notably serials and leading zeros. A
  // numeric ID can be padded on explicit request, but never reconstructed.
  let display = clean(displayCell(sheet, row, column, n))
  const kind = sheet.generated?.columns[column]?.kind
  const plain =
    (!kind || kind === 'plain' || kind === 'text' || kind === 'count') &&
    !sheet.percentFormats?.[data.address]
  // Shared displayCell rounds ordinary numbers for screen width. Never
  // round an integer identifier or expand the exponent of a literal code.
  if (!formula && /^\d+$/.test(literal) && (plain || /^0\d+$/.test(literal))) {
    display = literal
  } else if (
    slot === 'code' &&
    typeof n === 'number' &&
    Number.isSafeInteger(n) &&
    n >= 0 &&
    plain &&
    !/%/.test(display)
  ) {
    display = !formula && /^[+\d][\deE.+-]*$/.test(literal) ? literal : String(n)
  }
  if (display.length > 260) return { ...data, error: '文字超过单格 260 字符，请先精简' }
  if (slot === 'code' && digits && /^\d+$/.test(display) && display.length < digits) {
    data.original = display
    display = display.padStart(digits, '0')
  }
  return { ...data, display }
}

export async function readList(
  book: Workbook,
  evaluate: Calculate,
  spec: Spec,
  signal: AbortSignal,
): Promise<List> {
  const { area, header, mapping, digits } = spec
  if (!Number.isInteger(digits) || digits < 0 || digits > 32)
    throw Error('编号补足位数请填 0 到 32 的整数。')
  const chosen = slots.filter((slot) => mapping[slot] >= 0)
  if (mapping.primary < 0 || chosen.some((slot) => !spec.fields.some((f) => f.index === mapping[slot])))
    throw Error('请为主文字指定一列，例如姓名或物品名称。')
  if (chosen.length !== new Set(chosen.map((slot) => mapping[slot])).size)
    throw Error('同一列已重复选择，请调整字段。')
  if (header && area.top === area.bottom) throw Error('范围只含列名，请补充行或取消「首行是列名」。')
  const sheet = book.sheets[book.active]
  const pivot = sheet.pivot
  const totals = new Set<number>(pivot && !pivot.modified ? pivot.layout.subtotals : [])
  if (pivot && !pivot.modified && pivot.layout.totalRow !== undefined) totals.add(pivot.layout.totalRow)
  const result: List = {
    items: [],
    totals: 0,
    blank: 0,
    range: rangeName(area),
    pivot: pivot ? reportStatus(book, pivot) : undefined,
  }
  const byName = new Map<string, number[]>(),
    byCode = new Map<string, number[]>()
  const group = (map: Map<string, number[]>, value: string, row: number) => {
    if (!value) return []
    const k = key(value),
      members = map.get(k) ?? []
    members.push(row)
    map.set(k, members)
    return members
  }
  let last = performance.now()
  for (let row = area.top + Number(header); row <= area.bottom; row++) {
    signal.throwIfAborted()
    if (performance.now() - last > 12) {
      await new Promise<void>((ok) => setTimeout(ok, 0))
      signal.throwIfAborted()
      last = performance.now()
    }
    const line = sheet.rows[row] ?? []
    const areaCells = line.slice(area.left, area.right + 1)
    if (!areaCells.some((v) => v?.trim()) || emptyRecord(areaCells, (x) => evaluate(row, area.left + x))) {
      result.blank++
      continue
    }
    if (
      totals.has(row) ||
      summaryRow(areaCells) ||
      summaryRow(line) ||
      totalLine(areaCells) ||
      (!!sheet.generated && totalLine(line))
    ) {
      result.totals++
      continue
    }
    const fields = chosen.map((slot) => read(sheet, evaluate, row, mapping[slot], slot, digits))
    const name = fields.find((f) => f.slot === 'primary')!.display
    const code = fields.find((f) => f.slot === 'code')?.display ?? ''
    const issues = fields.flatMap((f) =>
      f.error ? [f.address + ' ' + names[f.slot] + ' · ' + f.error] : [],
    )
    if (!name && !fields[0].error) issues.push(fields[0].address + ' 主文字为空')
    const empty = fields.filter((f) => !f.display && !f.error && f.slot !== 'primary').map((f) => f.slot)
    result.items.push({
      row,
      fields,
      name,
      code,
      issues,
      empty,
      duplicates: group(byName, name, row),
      codes: group(byCode, code, row),
    })
  }
  return result
}

function notes(person: Person, duplicateName: boolean, duplicateCode: boolean) {
  if (person.issues.length) return person.issues.join('，')
  const warnings: string[] = []
  if (duplicateName) warnings.push('主文字重复')
  if (duplicateCode) warnings.push('编号重复')
  if (person.empty.length) warnings.push(person.empty.map((slot) => names[slot]).join('、') + '为空')
  if (person.fields.some((f) => f.original)) warnings.push('编号已补零')
  return warnings.join(' · ')
}
export function rowLabel(person: Person) {
  return notes(person, person.duplicates.length > 1, person.codes.length > 1)
}

/** Count warnings again on the selected set. An unselected duplicate
 * should not add a name, code, or warning to the printed document. */
export function review(people: Person[]) {
  const nameCount = new Map<string, number>(),
    codeCount = new Map<string, number>()
  let missing = 0,
    filled = 0
  for (const p of people) {
    const k = key(p.name),
      c = key(p.code)
    nameCount.set(k, (nameCount.get(k) || 0) + 1)
    if (c) codeCount.set(c, (codeCount.get(c) || 0) + 1)
    if (p.empty.length) missing++
    if (p.fields.some((f) => f.original)) filled++
  }
  const flags = new Map<number, string>()
  for (const p of people) {
    const issue = notes(p, (nameCount.get(key(p.name)) ?? 0) > 1, (codeCount.get(key(p.code)) ?? 0) > 1)
    if (issue) flags.set(p.row, issue)
  }
  return {
    missing,
    filled,
    flags,
    names: [...nameCount.values()].filter((n) => n > 1).length,
    codes: [...codeCount.values()].filter((n) => n > 1).length,
  }
}

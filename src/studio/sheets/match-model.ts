import type { Workbook } from '../model'
import { columnName, maxCols, widthOf } from './delimited'
import { calculator } from './formula'
import { pivotHeaders, pivotRange, type Header } from './pivot-fields'
import { decimal, keyNames, type KeyMode, type CompareMode, type TextRules } from './match-values'
import { parseRange, type Range } from './ranges'

export type Side = 'left' | 'right'
export type Source = { book: Workbook; index: number; range: Range; widths?: Record<string, number> }
export type Layout = Record<Side, Header[]>
export type Pair = { left: number; right: number }
export type Key = Pair & { mode: KeyMode }
export type Action = 'check' | 'empty' | 'replace' | 'append'
export type Field = Pair & { mode: CompareMode; tolerance: string; action: Action; title: string }
export type Plan = TextRules & { keys: Key[]; fields: Field[] }
export type MatchInput = Record<Side, Source> & { plan: Plan }
export const maxKeys = 4
export const maxFields = 10
export const sides: Side[] = ['left', 'right']
export const sideName = { left: '主表', right: '对照表' }
export const modes: Record<CompareMode, string> = { ...keyNames, number: '数值 · 可设容差' }
export const actions: Record<Action, string> = {
  check: '仅核对',
  empty: '仅补空白',
  replace: '更新差异',
  append: '新增列',
}
export const spaces = { strict: '保留空格', edges: '忽略首尾空格', all: '忽略所有空格' }
export const emptyKey = (): Key => ({ left: -1, right: -1, mode: 'text' })
export const emptyField = (): Field => ({
  left: -1,
  right: -1,
  mode: 'text',
  tolerance: '0',
  action: 'empty',
  title: '',
})
export const emptyPlan = (): Plan => ({
  spaces: 'edges',
  ignoreCase: false,
  keys: [emptyKey()],
  fields: [],
})

export function available(book: Workbook, avoid?: number) {
  return book.sheets.map((s, i) => (s.pivot || i === avoid ? -1 : i)).filter((i) => i >= 0)
}
export function defaultRange(book: Workbook, index: number) {
  const sheet = book.sheets[index]
  return sheet ? pivotRange(sheet) : { top: 0, bottom: 0, left: 0, right: 0 }
}
export function sourceFor(
  book: Workbook,
  index: number,
  text: string,
  widths?: Record<string, number>,
): Source | undefined {
  const sheet = book.sheets[index],
    range = parseRange(text)
  if (
    !sheet ||
    sheet.pivot ||
    !range ||
    range.bottom >= sheet.rows.length ||
    range.right >= widthOf(sheet.rows)
  )
    return
  return { book, index, range, widths }
}
export function headings(source?: Source): Header[] {
  if (!source) return []
  return pivotHeaders(source.book.sheets[source.index], source.range, calculator(source.book), source.index)
}
export function columns(input: MatchInput): Layout {
  return { left: headings(input.left), right: headings(input.right) }
}
export function colLabel(headers: Header[], column: number) {
  return (
    headers.find((h) => h.field.column === column)?.caption ??
    (column < 0 ? '待选择' : '列 ' + columnName(column))
  )
}
export function targetColumn(field: Field, index: number, plan: Plan, range: Range) {
  return field.action === 'append'
    ? range.right - range.left + 1 + plan.fields.slice(0, index).filter((f) => f.action === 'append').length
    : field.left - range.left
}
export function fieldName(field: Field, layout: Layout) {
  return field.action === 'append' ? field.title.trim() : colLabel(layout.left, field.left)
}
export function uniqueColumn(headers: Header[], name: string) {
  if (!name) return -1
  const choices = headers.filter((h) => h.field.header === name)
  return choices.length === 1 ? choices[0].field.column : -1
}
const identifier =
  /编号|学号|学籍号|考号|工号|单号|订单号|流水号|凭证号|资产号|发票号|证件号|卡号|代码|条码|编码|(?:^|[\s_])(?:id|sku|isbn|code)$|[\u4e00-\u9fff]id$/i
const amount = /金额|单价|数量|费用|余额|实付|应付|报销|支出|收入|合计|价格|amount|quantity|price/i
export function suggested(layout: Layout): Plan {
  const base = emptyPlan()
  const common = layout.left.flatMap(({ field }) => {
    const right = uniqueColumn(layout.right, field.header)
    if (right < 0 || uniqueColumn(layout.left, field.header) !== field.column) return []
    return [{ left: field.column, right, header: field.header }]
  })
  const exact = common.find((pair) => identifier.test(pair.header))
  const candidates = (side: Side) => layout[side].filter((h) => identifier.test(h.field.header))
  const a = candidates('left'),
    b = candidates('right')
  const preferred =
    a.length === 1 && b.length === 1 ? { left: a[0].field.column, right: b[0].field.column } : exact
  if (!preferred) return base
  base.keys = [{ left: preferred.left, right: preferred.right, mode: 'text' }]
  base.fields = common
    .filter((p) => p.left !== preferred.left && p.right !== preferred.right)
    .slice(0, 4)
    .map((p) => ({
      ...emptyField(),
      left: p.left,
      right: p.right,
      mode: amount.test(p.header) ? 'number' : 'text',
    }))
  return base
}

export function checkPlan(input: MatchInput, layout = columns(input)) {
  const { left, right, plan } = input
  for (const side of sides) {
    const s = input[side],
      sheet = s.book.sheets[s.index]
    if (!sheet || sheet.pivot) throw new Error('请选择普通明细工作表。')
    const r = s.range
    if (
      ![r.top, r.left, r.right, r.bottom].every(Number.isInteger) ||
      r.top < 0 ||
      r.top > r.bottom ||
      r.left < 0 ||
      r.left > r.right ||
      r.bottom >= sheet.rows.length ||
      r.right >= widthOf(sheet.rows)
    )
      throw new Error(sideName[side] + '区域超出已有行列，请重新选择。')
  }
  const a = left.range,
    b = right.range
  if (
    left.book === right.book &&
    left.index === right.index &&
    a.left <= b.right &&
    b.left <= a.right &&
    a.top <= b.bottom &&
    b.top <= a.bottom
  )
    throw new Error('两个区域重叠。请另选对照表或改用不重叠的区域。')
  if (!Object.hasOwn(spaces, plan.spaces) || typeof plan.ignoreCase !== 'boolean')
    throw new Error('请重新选择文本口径。')
  if (!plan.keys.length || plan.keys.length > maxKeys || plan.fields.length > maxFields)
    throw new Error('匹配键或字段数超出范围。')
  const checked: Record<Side, Set<number>> = { left: new Set(), right: new Set() }
  const exists = (side: Side, column: number) => layout[side].some((h) => h.field.column === column)
  for (const [i, key] of plan.keys.entries()) {
    if (!Object.hasOwn(keyNames, key.mode)) throw new Error('请选择匹配口径。')
    for (const side of sides) {
      if (!exists(side, key[side])) throw new Error('请补齐第 ' + (i + 1) + ' 组匹配键。')
      if (checked[side].has(key[side])) throw new Error(sideName[side] + '的匹配键不能重复选列。')
      checked[side].add(key[side])
    }
  }
  const titles = new Set(layout.left.map((h) => h.field.header.toLowerCase()))
  for (const [i, field] of plan.fields.entries()) {
    const heading = '第 ' + (i + 1) + ' 组核对字段'
    if (!Object.hasOwn(modes, field.mode) || !Object.hasOwn(actions, field.action))
      throw new Error('请检查' + heading + '的设置。')
    if (!exists('right', field.right) || (field.action !== 'append' && !exists('left', field.left)))
      throw new Error('请补齐' + heading + '。')
    if (field.action === 'append') {
      const name = field.title.trim().toLowerCase()
      if (!name || name.length > 100 || titles.has(name))
        throw new Error('新增列需要唯一的列名，最多 100 个字符。')
      titles.add(name)
    } else {
      if (checked.left.has(field.left))
        throw new Error(
          heading + '重复使用了主表 ' + columnName(field.left) + ' 列。请选择其他列或移除此字段。',
        )
      checked.left.add(field.left)
    }
    if (field.mode === 'number') {
      const t = decimal(field.tolerance)
      if (!t || t.units < 0n) throw new Error(heading + '的容差应为非负数，可用 0.01 或 1%。')
    }
  }
  if (a.right - a.left + 1 + plan.fields.filter((f) => f.action === 'append').length > maxCols)
    throw new Error('新增后超过 200 列，请缩小主表范围或减少新增列。')
}

export function example() {
  const book: Workbook = {
    kind: 'sheet',
    active: 0,
    sheets: [
      {
        name: '报名名单',
        rows: [
          ['报名编号', '场次日期', '姓名', '应收金额', '座位'],
          ['0007', '2026-09-02', '青禾', '200', ''],
          ['0007', '2026-09-03', '青禾', '=100+50', 'B02'],
          ['0014', '2026-09-02', '映川', '39', 'C01'],
          ['0020', '2026-09-02', '白露', '80', ''],
          ['0031', '2026-09-02', '木槿', '75', ''],
          ['', '2026-09-02', '待补编号', '29', ''],
          ['0040', '2026-09-02', '南桥', '66', ''],
          ['40', '2026-09-02', '南桥', '66', ''],
          ['0055', '2026-02-30', '日期待核实', '12', ''],
          ['0062', '2026-09-03', '星原', '20', '="D03"'],
        ],
      },
      {
        name: '现场签到',
        rows: [
          ['签到日期', '现场编号', '报名人', '实收金额', '座位', '签到时间'],
          ['2026年9月2日', '7', ' 青禾 ', '199.99', 'A01', '08:24'],
          ['2026/9/3', '7', '青禾', '150', 'B02', ''],
          ['20260902', '14', '映川', '40', 'C02', '08:38'],
          ['2026-09-02', '31', '木槿', '75', 'D01', '08:50'],
          ['2026-09-02', '0031', '木槿', '75', 'D02', '08:51'],
          ['2026-09-02', '40', '南桥', '66', 'E03', '09:03'],
          ['2026-09-02', '888', '新登记', '30', 'F02', '09:07'],
          ['2026-09-03', '62', '星原', '20', 'D04', '09:01'],
        ],
      },
    ],
  }
  const plan: Plan = {
    ...emptyPlan(),
    keys: [
      { left: 0, right: 1, mode: 'digits' },
      { left: 1, right: 0, mode: 'date' },
    ],
    fields: [
      { ...emptyField(), left: 2, right: 2, action: 'check' },
      { ...emptyField(), left: 3, right: 3, mode: 'number', action: 'check', tolerance: '0.01' },
      { ...emptyField(), left: 4, right: 4, action: 'replace' },
      { ...emptyField(), right: 5, action: 'append', title: '签到时间' },
    ],
  }
  return { book, plan }
}

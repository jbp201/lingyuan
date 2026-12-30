import type { Worksheet } from '../../model'
import type { Calculate } from '../analysis'
import { address } from '../delimited'
import { displayCell } from '../formula'
import { calendar, dateNumber, numericText } from '../generated/types'
import { cellError, isPercent } from '../pivot-fields'
import { formattedPercent, percentNumber } from '../percent'

export const formats = {
  sheet: '随表显示',
  literal: '原值或编号',
  digits: '编号补零',
  date: '年-月-日',
  cnDate: '年月日（中文）',
  time: '日期和时间',
  ratio: '小数转百分比',
  points: '原数加百分号',
}
export type Format = keyof typeof formats
export type Binding = {
  key: string
  column: number
  format: Format
  digits: number
  places: number
  optional: boolean
}
export const bind = (key: string, column: number): Binding => ({
  key,
  column,
  format: 'sheet',
  digits: 6,
  places: -1,
  optional: false,
})
export type Cell = { value: string; source: string; issue?: string; unit?: string }

function asDate(input: number | string, style: Format) {
  const text = String(input).trim().normalize('NFKC')
  // 20260102 is a compact date. Smaller numbers use the sheet's Excel
  // 1900 epoch. Do not use Date.parse or infer day/month order.
  const serial = /^\d{8}$/.test(text)
    ? dateNumber(text.slice(0, 4) + '-' + text.slice(4, 6) + '-' + text.slice(6))
    : /^\d+(?:\.\d+)?$/.test(text)
      ? Number(text)
      : dateNumber(text)
  if (serial === undefined) return
  const label = calendar(style === 'time' ? serial : Math.floor(serial), style === 'time')
  if (style !== 'cnDate') return label
  return label?.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/, '$1年$2月$3日')
}

function asPercent(input: number | string, alreadyPercent: boolean, b: Binding) {
  let value: number
  if (typeof input === 'number') value = input
  else {
    const raw = numericText(input.normalize('NFKC'))
    if (!raw) return
    alreadyPercent = raw.endsWith('%')
    value = alreadyPercent ? percentNumber(raw) : Number(raw)
  }
  if (!Number.isFinite(value)) return
  // An explicit percentage is already scaled. This includes formula
  // results with a percent format, whose underlying value is a fraction.
  if (b.format === 'points' && !alreadyPercent) value = percentNumber(String(value) + '%')
  const places = b.places < 0 ? '##########' : '0'.repeat(b.places)
  return formattedPercent(value, '0' + (places ? '.' + places : '') + '%')
}

export function readCell(sheet: Worksheet, calculate: Calculate, row: number, b: Binding): Cell {
  const col = b.column
  if (col < 0) return { value: '', source: '' }
  const raw = sheet.rows[row]?.[col] ?? ''
  const result = calculate(row, col)
  const value = result.value
  const source = displayCell(sheet, row, col, value)
  const bad = (issue: string) => ({ value: '', source, issue })
  if (cellError(result) && !raw.startsWith("'")) return bad('公式或单元格有错误')
  if (value === null || !source.trim()) return b.optional ? { value: '', source } : bad('缺值')
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
  )
    return bad('数值精度不足，请按文本录入')
  const kind = sheet.generated?.columns[col]?.kind
  const plain =
    (!kind || kind === 'plain' || kind === 'count' || kind === 'text') &&
    !sheet.percentFormats?.[address(row, col)]
  const literal = raw.startsWith('=') ? String(value) : raw.replace(/^'/, '')
  const digits = /^\d+$/.test(literal.trim())
  let output: string | undefined = source
  let unit: string | undefined
  if (b.format === 'literal') output = literal
  else if (b.format === 'digits') {
    if (!digits) return bad('补零只接受非负整数编号')
    if (!Number.isInteger(b.digits) || b.digits < 1 || b.digits > 32) return bad('请设 1–32 位')
    output = literal.trim().padStart(b.digits, '0')
  } else if (b.format === 'ratio' || b.format === 'points') {
    if (typeof value === 'boolean') return bad('无法解析为百分比')
    const marked = kind === 'percent' || isPercent(sheet, row, col) || /[%％]$/.test(source.trim())
    output = asPercent(value, marked, b)
    if (output === undefined) return bad('无法解析为百分比')
    const pct = Math.abs(Number(output.slice(0, -1)))
    // Values above 100% can be legitimate. Flag possible mixed units,
    // never switch the user's chosen scaling rule on individual rows.
    if (!marked && ((b.format === 'ratio' && pct > 100) || (b.format === 'points' && pct > 0 && pct < 1)))
      unit = '请核对百分比单位'
  } else if (b.format !== 'sheet') {
    if (typeof value === 'boolean') return bad('无法解析为日期')
    output = asDate(value, b.format)
    if (!output) return bad('无效或不明确的日期')
  } else if (digits && (plain || /^0\d/.test(literal.trim()))) {
    // displayCell intentionally rounds to screen precision. Keep exact
    // integer spellings, including 14/15 digit IDs and typed zeroes.
    output = literal.trim()
  }
  if (output.length > 32000) return bad('字段值超过 32,000 字符')
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\p{Cs}]/u.test(output))
    return bad('含 Word 无法保留的字符')
  if (/\{\{|\}\}/.test(output)) return bad('值中含双花括号，请先核对')
  return { value: output, source, unit }
}

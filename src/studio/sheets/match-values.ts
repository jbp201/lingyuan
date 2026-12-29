import type { Workbook } from '../model'
import { address } from './delimited'
import { calculator, rawAtom } from './formula'
import { cellError, periodBucket } from './pivot-fields'
import { percentLiteral } from './percent'

export type KeyMode = 'text' | 'digits' | 'date' | 'month'
export type CompareMode = KeyMode | 'number'
export type TextRules = { spaces: 'strict' | 'edges' | 'all'; ignoreCase: boolean }
export type Reading = { text: string; value: string; formula: boolean; error: string; percent?: string }
export const keyNames: Record<KeyMode, string> = {
  text: '文本 · 保留前导零',
  digits: '纯数字忽略前导零',
  date: '日期 · 同一天',
  month: '日期 · 同一月',
}

export function literal(text: string) {
  if (!text) return ''
  return /^[=+'@-]/.test(text) || rawAtom(text) !== text ? "'" + text : text
}

/** Ordinary cells retain their spelling for comparison, including whitespace
 * and long identifiers. Evaluate formulas only through the local calculator. */
export function reader(book: Workbook, index: number, widths?: Record<string, number>) {
  const sheet = book.sheets[index]
  const calculate = calculator(book)
  return (row: number, column: number): Reading => {
    const raw = sheet.rows[row]?.[column] ?? ''
    const result = calculate(row, column, index)
    const formula = raw.startsWith('=')
    // Keep formula roundoff (e.g. 0.1 + 0.2) within the grid's numeric
    // precision. Literal text identifiers never go through this conversion.
    const v =
      formula && typeof result.value === 'number' && !Number.isInteger(result.value)
        ? Number(result.value.toPrecision(15))
        : result.value
    const percent = sheet.percentFormats?.[address(row, column)]
    const width = widths?.[address(row, column)]
    const text =
      width && typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
        ? String(v).padStart(width, '0')
        : !formula
          ? raw.replace(/^'/, '')
          : typeof v === 'boolean'
            ? v
              ? 'TRUE'
              : 'FALSE'
            : percent && typeof v === 'number'
              ? percentLiteral(v)
              : String(v ?? '')
    const error =
      text.length > 32767
        ? '单元格超过 32,767 个字符'
        : formula && typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v)
          ? '公式返回的整数超出安全精度，请核对原始编号。'
          : cellError(result) && !raw.startsWith("'")
            ? result.error || '单元格包含错误值'
            : ''
    const value = error || typeof v === 'string' || raw.startsWith("'") ? literal(text) : text
    return { text, value, formula, error, percent: typeof v === 'number' ? percent : undefined }
  }
}

export function cleaned(input: string, options: TextRules) {
  let value =
    options.spaces === 'strict'
      ? input
      : options.spaces === 'edges'
        ? input.trim()
        : input.replace(/\s+/g, '')
  if (options.ignoreCase) value = value.toLowerCase()
  return value
}

function calendarDay(input: string) {
  const value = input
    .trim()
    .replace(
      /[ T](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?$/,
      '',
    )
    .trimEnd()
  const parts = /^([1-9]\d{3})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(value)
  const other =
    /^([1-9]\d{3})(\d{2})(\d{2})$/.exec(value) ??
    /^([1-9]\d{3})年\s*(\d{1,2})月\s*(\d{1,2})日?$/.exec(value)
  const date = parts ? [parts[1], parts[3], parts[4]] : other?.slice(1)
  if (!date) return
  const [year, month, day] = date.map(Number)
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day)
    return
  return check.toISOString().slice(0, 10)
}

export function canonical(input: string, mode: KeyMode, rules: TextRules): string | undefined {
  if (!input.trim()) return ''
  if (mode === 'date') return calendarDay(input)
  if (mode === 'month') {
    const day = calendarDay(input)
    if (day) return day.slice(0, 7)
    if (!/^(?:[1-9]\d{3}(?:[-/.]\d{1,2}|\d{2}|年\s*\d{1,2}月))$/.test(input.trim())) return
    const bucket = periodBucket(input, 'month')
    return bucket.issue ? undefined : bucket.id.slice(2)
  }
  const value = cleaned(input, rules)
  return mode === 'digits' && /^[0-9]+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : value
}

/** Compare entered decimals at a common exact scale. Percent literals
 * represent fractions of one, including in the absolute tolerance. */
type Decimal = { units: bigint; scale: number }
export function decimal(input: string): Decimal | undefined {
  const raw = input.trim()
  if (!raw || raw.length > 96) return
  const parts = /^([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e([+-]?\d{1,3}))?(%)?$/i.exec(raw)
  if (!parts) return
  const exponent = Number(parts[3] ?? 0)
  if (Math.abs(exponent) > 100) return
  const [whole, fraction = ''] = parts[2].replaceAll(',', '').split('.')
  const digits = BigInt(whole + fraction)
  return {
    units: parts[1] === '-' ? -digits : digits,
    scale: fraction.length - exponent + (parts[4] ? 2 : 0),
  }
}
function asText({ units, scale }: Decimal) {
  if (units === 0n) return '0'
  const sign = units < 0n ? '-' : ''
  const digits = String(units < 0n ? -units : units)
  if (scale <= 0) return sign + digits + '0'.repeat(-scale)
  const padded = digits.padStart(scale + 1, '0')
  const fraction = padded.slice(-scale).replace(/0+$/, '')
  return sign + padded.slice(0, -scale) + (fraction ? '.' + fraction : '')
}
/** Numeric fields should remain usable by SUM, even for imported strings
 * such as "1,234.50". Preserve oversized numbers as text to avoid rounding. */
export function numericValue(value: Reading) {
  const item = decimal(value.text)
  if (!item) return value.value
  const percentage = value.text.trim().endsWith('%')
  const text = percentage ? asText({ units: item.units, scale: item.scale - 2 }) + '%' : asText(item)
  const digits = text.replace(/\D/g, '').replace(/^0+/, '')
  return digits.length <= 15 && typeof rawAtom(text) === 'number' ? text : literal(value.text)
}
export function difference(left: string, right: string, limit: string) {
  const a = decimal(left),
    b = decimal(right),
    t = decimal(limit)
  if (!a || !b || !t || t.units < 0n) return
  const scale = Math.max(a.scale, b.scale, t.scale)
  const adjust = (v: Decimal) => v.units * 10n ** BigInt(scale - v.scale)
  const diff = adjust(b) - adjust(a)
  return {
    amount: asText({ units: diff, scale }),
    equal: diff === 0n,
    within: (diff < 0n ? -diff : diff) <= adjust(t),
  }
}

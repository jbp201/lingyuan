import { address } from '../delimited'
import { rawAtom } from '../formula'
import { cellFormat, describeColumn, generatedAtom } from '../generated/types'
import { isPercentFormat, percentLiteral } from '../percent'
import type { Source } from './model'

export interface Cell {
  raw: string
  text: string
  format?: string
  formula?: true
  imprecise?: true
}
export function asText(v: string) {
  if (!v) return ''
  return /^[\s\p{Cf}]*[=+'@-]/u.test(v) || rawAtom(v) !== v ? "'" + v : v
}
export const identifier = (s: string) => describeColumn(s, []).kind === 'text'
export const plain = (src: Source, v: string) => (src.origin === 'delimited' ? v : v.replace(/^'/, ''))
export function validText(v: string) {
  return v.length <= 32767 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(v)
}

/** Never pass an input to a formula parser. Keep escaped source strings
 * separate from formulas and preserve values before display rounding. */
export function cellAt(src: Source, y: number, x: number, textOnly = false): Cell {
  const sheet = src.sheet
  const raw = sheet.rows[y]?.[x] ?? ''
  if (!raw) return { raw: '', text: '' }
  if (raw.startsWith('=')) return { raw: asText(raw), text: raw, formula: true }
  const ref = address(y, x)
  const imprecise = src.hints?.longNumbers.has(ref) ? true : undefined
  let text = plain(src, raw)
  const size = /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? src.widths?.[ref] : undefined
  if (size) text = text.padStart(size, '0')
  const style = sheet.generated?.columns[x]?.kind
  if (
    textOnly ||
    size ||
    imprecise ||
    (src.origin === 'delimited' && raw !== raw.trim()) ||
    raw.startsWith("'") ||
    style === 'text' ||
    style === 'date' ||
    style === 'datetime' ||
    /^\+\d/.test(raw)
  ) {
    return { text, raw: asText(text), imprecise }
  }
  const v = sheet.generated ? generatedAtom(sheet, y, x, raw, rawAtom) : rawAtom(raw)
  if (typeof v === 'number') {
    const fmt = sheet.percentFormats?.[ref] ?? (sheet.generated ? cellFormat(sheet, y, x, v) : undefined)
    if (isPercentFormat(fmt)) {
      // Keep simple precision, but never propagate arbitrary custom format
      // strings, their conditions or embedded literal labels.
      const format = /^0(?:\.[0#]{1,15})?%$/.test(fmt) ? fmt : '0.00%'
      const s = percentLiteral(v)
      return { raw: s, text: s, format }
    }
    const exact = rawAtom(raw) === v ? raw : String(v)
    return { raw: exact, text: exact }
  }
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', raw: v ? 'TRUE' : 'FALSE' }
  return { text, raw: asText(text) }
}

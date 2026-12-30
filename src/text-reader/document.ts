import { lineMap, parseLocation, type Slice, type Span, type LineMap } from '../project-preview/lines'

/** A detached, already-visible string. No path here is a capability. */
export type TextSource = {
  name: string
  text: string
  origin: string
  note?: string
  firstLine?: number
  firstColumn?: number
  initial?: Span
}
export const maxPieces = 32
export const maxChars = 120000
const divides = (text: string, p: number) => p > 0 && p < text.length && text.codePointAt(p - 1)! > 0xffff
export function safeSpan(text: string, r: Span) {
  return (
    Number.isSafeInteger(r.from) &&
    Number.isSafeInteger(r.to) &&
    r.from >= 0 &&
    r.to >= r.from &&
    r.to <= text.length &&
    !divides(text, r.from) &&
    !divides(text, r.to)
  )
}
export function readSource(source: TextSource) {
  const text = source.text.replace(/\r\n?/g, '\n')
  const doc = lineMap(text)
  const first = source.firstLine ?? 1
  const column = source.firstColumn ?? 1
  const last = first + doc.count - 1
  const initial = source.initial && safeSpan(text, source.initial) ? source.initial : undefined
  const locate = (at: number) => {
    const point = doc.lineOf(at)
    return { line: first + point.row - 1, column: point.column + (point.row === 1 ? column - 1 : 0) }
  }
  function selectLines(from: number, to = from) {
    if (from < first || to < from || to > last)
      throw Error('当前文字范围为第 ' + first + ' 至 ' + last + ' 行。')
    const area = doc.range(from - first + 1, to - first + 1)
    return { from: area.from, to: area.to }
  }
  function go(value: string) {
    const input = value.normalize('NFKC').trim()
    const point = /^L?([1-9]\d{0,7})\s*:\s*([1-9]\d{0,7})$/i.exec(input)
    if (point) {
      const n = Number(point[1])
      const { from, to } = selectLines(n)
      const pos = from + Number(point[2]) - (n === first ? column : 1)
      if (pos < from || pos > to || divides(text, pos)) throw Error('列号超出可见范围，或位于字符中间。')
      return { from: pos, to: pos }
    }
    const area = parseLocation(input)
    if (!area) throw Error('请输入行号、起止行或行号和列号。')
    return selectLines(area.from, area.to)
  }
  function label(span: Span) {
    const a = locate(span.from)
    if (span.to <= span.from) return 'L' + a.line + ':' + a.column
    const b = locate(span.to - 1)
    if (a.line === b.line)
      return 'L' + a.line + ':' + a.column + (a.column === b.column ? '' : '–' + b.column)
    return 'L' + a.line + ':' + a.column + '–L' + b.line + ':' + b.column
  }
  return { doc, first, last, column, initial, locate, selectLines, go, label }
}
export type DocumentView = ReturnType<typeof readSource>

export function windowFor(doc: LineMap, index: number, target?: Span): Slice {
  const base = doc.blocks[index]
  if (
    !target ||
    target.to <= base.to ||
    target.from < base.from ||
    target.from > base.to ||
    target.to - target.from > 4096
  )
    return base
  // A short hit or selection crossing the boundary remains fully visible.
  return { ...base, to: target.to, last: doc.lineOf(target.to).row, fragment: true }
}

export function insertRange(text: string, items: Span[], added: Span): Span[] {
  if (!safeSpan(text, added) || added.from === added.to) throw Error('请先选取文字或点行号。')
  if (items.some((r) => r.from <= added.from && r.to >= added.to)) throw Error('所选文字已在摘录中。')
  const next: Span[] = []
  for (const item of [...items, added].sort((a, b) => a.from - b.from)) {
    const tail = next.at(-1)
    if (tail && item.from <= tail.to) tail.to = Math.max(tail.to, item.to)
    else next.push({ from: item.from, to: item.to })
  }
  if (next.length > maxPieces || next.reduce((n, s) => n + s.to - s.from, 0) > maxChars)
    throw Error('一次最多保留 32 段、120,000 字符。请缩小范围或分批复制。')
  return next
}

export function combine(view: DocumentView, items: Span[], name: string, includeLocation: boolean) {
  const heading = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim()
  return items
    .map((item) => {
      const text = view.doc.text.slice(item.from, item.to)
      return includeLocation ? '【' + heading + ' · ' + view.label(item) + '】\n' + text : text
    })
    .join('\n\n')
}

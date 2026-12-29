import type { Slide, SlideLayout, SlideTheme } from '../model'
import { numeric, type ChartData, type Grid } from './data'
import { designSeries } from './themes/catalog'

export type Role = 'subtitle' | 'title' | 'line' | 'metric' | 'value' | 'detail' | 'source' | 'kicker'
export type CellStyle = {
  widths: number[]
  size: number
  rowHeight: number
  grid: Grid
  align: ('left' | 'right')[]
}
export interface Piece {
  x: number
  y: number
  w: number
  h: number
  color: string
  shape: 'text' | 'rect' | 'ellipse' | 'image' | 'chart' | 'table'
  value?: string
  size?: number
  bold?: boolean
  role?: Role
  align?: 'left' | 'center' | 'right'
  rows?: string[]
  leading?: number
  clipped?: boolean
  /** Stable grouping for short labels, editable data and the two comparison columns. */
  column?: 1 | 2
  folio?: boolean
  bullet?: boolean
  marker?: boolean
  crop?: { x: number; y: number }
  opacity?: number
  /** Keep the contrast wash opaque enough for the entire text column. */
  fade?: number
  joiner?: string
  step?: number
  chart?: ChartData
  table?: CellStyle
}

export const ordinal = (n: number) => String(n).padStart(2, '0')
const width = (c: string) => {
  if (/[\u200b-\u200d\ufe00-\ufe0f\u0300-\u036f]/u.test(c)) return 0
  if (c === '\t') return 2
  if (/[ ,.!il:'|]/.test(c)) return 0.34
  if (/[MW@%#&]/.test(c)) return 1.02
  if (/[A-Z]/.test(c)) return 0.75
  if (/[\x20-\x7E]/.test(c)) return 0.62
  if (/[\u2000-\u200a]/u.test(c)) return 0.6
  return 1.025
}
/** Half point increments at 96 CSS pixels / inch. */
export const typeSize = (pixels: number) => Math.max(4, Math.floor(pixels * 1.5 + 1e-7) / 1.5)
export const em = (text: string) => Array.from(text).reduce((sum, c) => sum + width(c), 0)
export function abbreviate(text: string, limit: number) {
  let used = 0,
    result = ''
  for (const symbol of text) {
    if ((used += width(symbol)) > limit) return result + '…'
    result += symbol
  }
  return result
}
const glyph =
  /[A-Za-z\u00c0-\u024f_][a-zA-Z0-9\u00c0-\u024f_'-]*|[+\-−]?\d+(?:[.,:/]\d+)*(?:[%％]|万|亿|元|人|天|页|次|周|年|月|日)?|[^\n][\u0300-\u036f\ufe00-\ufe0f]*(?:\u200d.[\u0300-\u036f\ufe00-\ufe0f]*)*/gu
const noStart = /^[，、。；！？：）》」』”’.,;:!?）)\]】％%]/
const noEnd = /[（《「『“‘(\[【]$/
let segmenter: Intl.Segmenter | undefined

/** A soft break at a phrase or word boundary generally reads better than
 * exactly equal line lengths. Keep the fallback for older Android WebViews. */
function balance(value: string, rows: string[], limit: number) {
  if (rows.length < 2 || rows.length > 5 || value.length > 240 || !/\p{Script=Han}/u.test(value))
    return rows
  const tokens = value.match(glyph) ?? []
  const offsets = [0],
    widths = [0]
  for (const part of tokens) {
    offsets.push(offsets.at(-1)! + part.length)
    widths.push(widths.at(-1)! + em(part))
  }
  if (offsets.at(-1) !== value.length) return rows
  const boundaries = new Set<number>()
  if (typeof Intl.Segmenter === 'function') {
    segmenter ??= new Intl.Segmenter('zh-CN', { granularity: 'word' })
    for (const word of segmenter.segment(value)) boundaries.add(word.index)
  }
  const target = Math.max(1, widths.at(-1)! / rows.length)
  const cache = new Map<number, { cost: number; lines: string[] } | null>()
  function plan(from: number, count: number): { cost: number; lines: string[] } | null {
    const key = from * 8 + count
    if (cache.has(key)) return cache.get(key)!
    let best: { cost: number; lines: string[] } | null = null
    const end = tokens.length - count + 1
    for (let to = count === 1 ? end : from + 1; to <= end; to++) {
      const size = widths[to] - widths[from]
      if (size > limit + 0.12) break
      if (size < target * 0.42 || size + (count - 1) * (limit + 0.12) < widths.at(-1)! - widths[from])
        continue
      const next = tokens[to] ?? '',
        last = tokens[to - 1]
      if (noStart.test(next) || noEnd.test(last) || (!next.trim() && next)) continue
      const rest = count === 1 ? { cost: 0, lines: [] } : plan(to, count - 1)
      if (!rest) continue
      let cost = rest.cost + 8 * ((size - target) / target) ** 2
      if (next) {
        if (/[，。？！、：；,;]$/.test(last)) cost -= 0.64
        if (boundaries.size && !boundaries.has(offsets[to])) cost += 1.45
        if (/^[的了么呢吗后时和与及等]/.test(next)) cost += 0.62
        if (/^(?:百分|点|人|万元|天|倍|次|个)/.test(next) && /\d$/.test(last)) cost += 1.7
      }
      if (!best || cost < best.cost)
        best = { cost, lines: [value.slice(offsets[from], offsets[to]).trim(), ...rest.lines] }
    }
    cache.set(key, best)
    return best
  }
  return plan(0, rows.length)?.lines ?? rows
}
export function wrapText(value: string, widthEm: number) {
  const result: string[] = []
  const limit = Math.max(1.1, widthEm)
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    let line = '',
      used = 0
    const append = (part: string, length: number) => {
      if (line && used + length > limit) {
        if (noStart.test(part) && used + length <= limit + 0.35) {
          line += part
          used += length
          return
        }
        const previous = Array.from(line.trimEnd())
        let carry = ''
        if (previous.length > 1 && (noStart.test(part) || noEnd.test(line))) {
          const last = previous[previous.length - 1]
          if (!/[a-z0-9]/i.test(last) && em(last) + length <= limit) {
            carry = last
            previous.pop()
          }
        }
        if (previous.length) result.push(previous.join('').trimEnd())
        line = carry
        used = em(carry)
      }
      if (!line && !part.trim()) return
      line += part
      used += length
    }
    for (const token of paragraph.match(glyph) ?? []) {
      const length = em(token)
      if (length > limit) {
        for (const part of token) append(part, width(part))
      } else append(token, length)
    }
    if (line || !paragraph.trim()) result.push(line.trimEnd())
  }
  return result
}

/** One line model for the canvas and DrawingML. Keep the complete source in
 * Piece.value, including spaces and deliberate paragraph boundaries. */
export function fitText(value: string, w: number, h: number, requested: number) {
  const high = Math.max(18, Math.floor(requested * 1.5))
  const low = Math.min(high, 20)
  const sample = value.length <= 4800 ? value : Array.from(value.slice(0, 4800)).join('')
  const widthAt = (s: number) => Math.max(1.1, w / s - 0.56)
  const measure = (s: number) => wrapText(sample, widthAt(s))
  let size = high / 1.5
  let rows = measure(size)
  if (rows.length * size * 1.27 > h) {
    let min = low,
      max = high - 1,
      best = low
    while (min <= max) {
      const probe = Math.floor((min + max) / 2)
      const px = probe / 1.5
      const lines = measure(px)
      if (lines.length * px * 1.27 <= h) {
        best = probe
        min = probe + 1
      } else max = probe - 1
    }
    size = best / 1.5
    rows = measure(size)
  }
  if (rows.length > 1 && !sample.includes('\n')) {
    const natural = em(sample)
    const single = typeSize(w / (natural + 0.58))
    if (single >= Math.max(13, size * 0.84) && single * 1.27 <= h) {
      size = Math.min(size, single)
      rows = [sample]
    } else if (rows.length <= 6) {
      const tail = em(rows[rows.length - 1])
      if (tail < 0.62 * em(rows[0])) {
        const target = natural / rows.length
        for (let extra = 0.4; extra < 4; extra += 0.55) {
          if (target + extra > widthAt(size)) break
          const balanced = wrapText(sample, target + extra)
          if (balanced.length === rows.length) {
            rows = balanced
            break
          }
        }
      }
      rows = balance(sample, rows, widthAt(size))
    }
  }
  const capacity = Math.max(1, Math.floor((h + 0.01) / (size * 1.27)))
  const clipped =
    rows.length > capacity ||
    value.length > sample.length ||
    rows.some((r) => em(r) * size > w + 0.1) ||
    size * 1.22 > h + 0.1
  if (clipped) {
    rows = rows.slice(0, capacity)
    const tail = Array.from(rows.at(-1) || '')
    rows[rows.length - 1] = tail.slice(0, -1).join('') + '…'
  }
  return { rows, size, clipped }
}

export function typography(grid: Grid, w: number, h: number): CellStyle {
  const matrix = [grid.header, ...grid.rows]
  const counts = grid.header.map((_, i) => Math.max(...matrix.map((row) => em(row[i] || ''))))
  const align = grid.header.map((_, i) =>
    i > 0 && grid.rows.every((row) => !row[i] || !!numeric(row[i]))
      ? ('right' as const)
      : ('left' as const),
  )
  const weights = counts.map((n) => Math.max(4, Math.min(n, 26)) ** 0.65)
  const sum = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((item) => (w * item) / sum)
  const available = h / matrix.length
  let size = typeSize(Math.max(12, Math.min(27, available * 0.49)))
  let needed = 0
  while (true) {
    let maxLines = 1
    for (const row of matrix)
      for (const [i, t] of row.entries())
        maxLines = Math.max(maxLines, wrapText(t, (widths[i] - 27) / size).length)
    needed = maxLines * size * 1.3 + 12
    if (needed <= available || size <= 12) break
    size = typeSize(size - 2 / 3)
  }
  const rowHeight = Math.min(available, Math.max(needed + 8, Math.min(87, available)))
  return { grid, widths, rowHeight, size, align }
}

export const builds: SlideLayout[] = ['bullets', 'compare', 'steps', 'metrics', 'closing']
export function revealCount(slide: Slide, parts: Piece[]) {
  if (!slide.build || !builds.includes(slide.layout)) return 1
  const count = Math.max(1, ...parts.map((p) => p.step || 0))
  return Math.ceil(count / (slide.build === 'pairs' ? 2 : 1))
}
export function reveal(parts: Piece[], slide: Slide, step?: number) {
  if (!step || !slide.build || !builds.includes(slide.layout)) return parts
  const limit = step * (slide.build === 'pairs' ? 2 : 1)
  return parts.filter((p) => !p.step || p.step <= limit)
}

export const seriesColors: Record<SlideTheme, string[]> = {
  ...designSeries,
  campus: ['#174974', '#BB4C32', '#28817D', '#8F6A21'],
  business: ['#006452', '#63921F', '#375A96', '#B55443'],
  iris: ['#5542C4', '#AC5323', '#147A70', '#AC4378'],
  ocean: ['#1957AE', '#087C87', '#DA783C', '#9254AF'],
  forest: ['#176759', '#AD5538', '#536B9A', '#536F2A'],
  night: ['#A89CFF', '#61D7C9', '#FFBE77', '#FB88A8'],
}
export const onBrand = (theme: SlideTheme) =>
  theme === 'night' ? '#142139' : theme === 'launch' ? '#041D23' : '#FFFFFF'
export function labelDetail(line: string) {
  const split = line.search(/[|｜]/)
  return split < 0
    ? { label: line, detail: '' }
    : { label: line.slice(0, split).trim(), detail: line.slice(split + 1).trim() }
}
/** Keep prose punctuation when splitting a short heading from its explanation. */
export function splitPoint(line: string) {
  const parts = labelDetail(line)
  if (parts.detail && parts.label)
    return { ...parts, joiner: line.slice(parts.label.length, line.length - parts.detail.length) }
  const hit = line.match(/^([^:：]{1,19}?)(\s*[:：]\s*)(.+)$/)
  if (
    hit &&
    !/^(?:https?|mailto|ftp|[0-9 ]+)$/i.test(hit[1].trim()) &&
    hit[3].trim() &&
    !hit[3].startsWith('//')
  )
    return { label: hit[1].trim(), detail: hit[3].trim(), joiner: hit[2] }
  return { label: line, detail: '', joiner: undefined }
}
export function metric(line: string) {
  const parts = labelDetail(line)
  const match = parts.label.match(/^(.+?)(\s*[:：]\s*)(.+)$/)
  const pipe = parts.detail ? line.slice(parts.label.length, line.length - parts.detail.length) : undefined
  return match
    ? { label: match[1], value: match[3], detail: parts.detail, separator: match[2], pipe }
    : { label: '', value: parts.label, detail: parts.detail, separator: undefined, pipe }
}

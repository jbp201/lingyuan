import type { Slide, SlideLayout, SlideTheme } from '../model'
import type { ChartData, Grid } from './data'

export type Role = 'title' | 'line' | 'metric' | 'value' | 'detail' | 'source' | 'kicker'
export type CellStyle = { widths: number[]; size: number; rowHeight: number; grid: Grid }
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
  clipped?: boolean
  step?: number
  chart?: ChartData
  table?: CellStyle
}

export const ordinal = (n: number) => String(n).padStart(2, '0')
const width = (c: string) =>
  /[\s,.!il:;'|]/.test(c) ? 0.33 : /[MW@%]/.test(c) ? 0.95 : /[\x20-\x7E]/.test(c) ? 0.63 : 1.02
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
const glyph = /[a-zA-Z0-9_/-]{1,10}|./gu
export function wrapText(value: string, widthEm: number) {
  const lines: string[] = []
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    let line = '',
      used = 0
    for (const run of paragraph.match(glyph) || []) {
      const length = em(run)
      const tight = /^[，、。；！？：）》」”.,;:!?)]/.test(run)
      if (line && used + length > widthEm && (!tight || used + length > widthEm + 0.4)) {
        lines.push(line.trimEnd())
        line = ''
        used = 0
      }
      if (!line && !run.trim()) continue
      line += run
      used += length
    }
    lines.push(line.trimEnd())
  }
  return lines
}

export function fitText(value: string, w: number, h: number, requested: number) {
  let size = Math.max(12, Math.round(requested))
  let rows: string[] = []
  const sample = value.slice(0, 4500)
  while (true) {
    rows = wrapText(sample, Math.max(1, w / size - 0.23))
    if (rows.length * size * 1.27 <= h || size <= 13) break
    size = Math.max(
      13,
      size - Math.max(1, Math.round((rows.length * size * 1.27 - h) / Math.max(4, rows.length * 2))),
    )
  }
  if (rows.length >= 2 && !sample.includes('\n') && em(rows.at(-1)!) < 0.42 * em(rows[0])) {
    // Avoid orphaning the last one or two Han characters on a title line.
    const fitOne = Math.floor(w / (em(sample) + 0.24))
    if (fitOne >= size * 0.83) {
      size = fitOne
      rows = [sample]
    } else {
      const balanced = wrapText(sample, Math.ceil(em(sample) / rows.length) + 0.65)
      if (balanced.length === rows.length) rows = balanced
    }
  }
  const capacity = Math.max(1, Math.floor(h / (size * 1.27)))
  const clipped =
    rows.length > capacity || value.length > sample.length || rows.some((r) => em(r) > w / size + 0.4)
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
  const weights = counts.map((n) => Math.sqrt(Math.max(4, Math.min(n, 32))))
  const sum = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((item) => (w * item) / sum)
  const rowHeight = h / matrix.length
  let size = Math.min(26, Math.floor(rowHeight * 0.46))
  while (
    size > 13 &&
    matrix.some((row) =>
      row.some((t, i) => wrapText(t, (widths[i] - 25) / size).length * size * 1.28 > rowHeight - 10),
    )
  )
    size--
  return { grid, widths, rowHeight, size: Math.max(12, size) }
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
  campus: ['#174974', '#BB4C32', '#28817D', '#8F6A21'],
  business: ['#006452', '#63921F', '#375A96', '#B55443'],
  iris: ['#5542C4', '#AC5323', '#147A70', '#AC4378'],
  ocean: ['#1957AE', '#087C87', '#DA783C', '#9254AF'],
  forest: ['#176759', '#AD5538', '#536B9A', '#536F2A'],
  night: ['#A89CFF', '#61D7C9', '#FFBE77', '#FB88A8'],
}
export const onBrand = (theme: SlideTheme) => (theme === 'night' ? '#142139' : '#FFFFFF')
export function labelDetail(line: string) {
  const split = line.search(/[|｜]/)
  return split < 0
    ? { label: line, detail: '' }
    : { label: line.slice(0, split).trim(), detail: line.slice(split + 1).trim() }
}
export function metric(line: string) {
  const parts = labelDetail(line)
  const match = parts.label.match(/^(.+?)\s*[:：]\s*(.+)$/)
  return match
    ? { label: match[1], value: match[2], detail: parts.detail }
    : { label: '', value: parts.label, detail: parts.detail }
}

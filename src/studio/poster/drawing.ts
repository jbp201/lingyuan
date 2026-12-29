import { type Figure } from '../model'
import { type ChartData, type Grid } from '../slides/data'
import { type Palette } from './model'

/** Coordinates and font sizes are PostScript points from the upper left corner. */
export type Box = { x: number; y: number; w: number; h: number }
type Shape = { kind: 'rect' | 'circle'; color: string } & Box
type Line = { kind: 'line'; x: number; y: number; x2: number; y2: number; color: string; weight: number }
type Photo = { kind: 'image'; image: Figure } & Box
export type Align = 'left' | 'center' | 'right'
export type Words = {
  kind: 'text'
  rows: string[]
  size: number
  step: number
  bold: boolean
  align: Align
  color: string
} & Box
export type Paint = Shape | Line | Photo | Words
export type Chart = Box & {
  kind: 'chart'
  data: ChartData
  size: number
  valueLabels: boolean
  parts: Paint[]
}
export type Matrix = Box & {
  kind: 'table'
  grid: Grid
  widths: number[]
  heights: number[]
  size: number
  parts: Paint[]
}
export type Code = Box & { kind: 'qr'; side: number; parts: Shape[] }
export type Element = Paint | Chart | Matrix | Code
export type Group = Box & { id: string; items: Element[]; column?: number; overflow?: boolean }
export type Issue = { id: string; message: string; stop: boolean }
export interface PhotoInfo {
  id: string
  pixels: string
  density: number
  millimetres: string
}
export interface Plan {
  w: number
  h: number
  body: number
  columns: number
  first: number
  last: number
  groups: Group[]
  issues: Issue[]
  photos: PhotoInfo[]
  palette: Palette
  usage: number
}

export const rect = (x: number, y: number, w: number, h: number, color: string): Shape => ({
  kind: 'rect',
  x,
  y,
  w,
  h,
  color,
})
export const circle = (cx: number, cy: number, d: number, color: string): Shape => ({
  kind: 'circle',
  x: cx - d / 2,
  y: cy - d / 2,
  w: d,
  h: d,
  color,
})
export const line = (
  x: number,
  y: number,
  x2: number,
  y2: number,
  color: string,
  weight: number,
): Line => ({ kind: 'line', x, y, x2, y2, color, weight })

/** Conservative font-independent advances. The PDF exporter checks actual embedded font widths too. */
function em(ch: string) {
  if (ch === ' ') return 0.34
  if (/[ilI\.,:;!'|‵`]/.test(ch)) return 0.37
  if (/[mwMW@%&*]/.test(ch)) return 1.02
  if (/[a-z0-9]/.test(ch)) return 0.63
  if (/[A-Z]/.test(ch)) return 0.8
  if (ch.codePointAt(0)! < 128) return 0.58
  return 1.01
}
export function measure(text: string, size: number) {
  let width = 0
  for (const letter of text) width += em(letter)
  return width * size
}
const tokens =
  /\s+|[（《【「“‘(]?(?:[a-zA-Z0-9_]+(?:[./:-][a-zA-Z0-9_]+)*|.)(?:[，。！？：；、…）】》」”’),.?!:;\]%]{0,3})/gu
const clean = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').trim()
function oneParagraph(para: string, width: number, size: number, limit: number) {
  const rows: string[] = []
  let row = '',
    used = 0
  const append = (value: string, w: number) => {
    if (used + w > width && row) {
      rows.push(row.trimEnd())
      row = ''
      used = 0
    }
    if (!row && !value.trim()) return
    row += value
    used += w
  }
  for (const [word] of para.matchAll(tokens)) {
    const w = measure(word, size)
    if (w > width) {
      for (const ch of word) {
        append(ch, em(ch) * size)
        if (rows.length >= limit) break
      }
    } else append(word, w)
    if (rows.length >= limit) break
  }
  rows.push(row.trimEnd())
  return rows
}
export function wrap(text: string, width: number, size: number, limit = 90) {
  if (!text.trim()) return []
  const rows: string[] = []
  for (const para of clean(text).split('\n')) {
    const room = limit - rows.length
    let chunk = oneParagraph(para, width, size, room)
    // Avoid a last line consisting of only a character or number whenever the
    // existing number of lines can be retained. Preserve every hard line break.
    if (chunk.length > 1 && chunk.length <= room && measure(chunk.at(-1)!, size) < width * 0.26) {
      for (const factor of [0.93, 0.86, 0.79, 0.72]) {
        const next = oneParagraph(para, width * factor, size, chunk.length)
        if (next.length !== chunk.length) break
        chunk = next
        if (measure(next.at(-1)!, size) >= width * 0.26) break
      }
    }
    rows.push(...chunk)
    if (rows.length > limit) break
  }
  return rows
}
export function words(
  rows: string[],
  x: number,
  y: number,
  w: number,
  size: number,
  step: number,
  color: string,
  bold = false,
  align: Align = 'left',
): Words {
  return { kind: 'text', rows, x, y, w, h: step * rows.length, size, step, color, bold, align }
}
export const label = (
  text: string,
  x: number,
  centerY: number,
  w: number,
  size: number,
  color: string,
  bold = false,
  align: Align = 'left',
) => words([text], x, centerY - size * 0.65, w, size, size * 1.3, color, bold, align)
export function* flatten(group: Group): Generator<Paint> {
  for (const item of group.items) {
    if (item.kind === 'table' || item.kind === 'chart' || item.kind === 'qr') yield* item.parts
    else yield item
  }
}
export function centerX(text: Words, width: number) {
  return (
    text.x + (text.align === 'center' ? (text.w - width) / 2 : text.align === 'right' ? text.w - width : 0)
  )
}

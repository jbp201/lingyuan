import type { Slide } from '../../model'
import { em, fitText, type Piece, type Role } from '../typography'
import { titleFit } from './readability'
import { collections, type CollectionId } from './catalog'

export const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })
export type Area = ReturnType<typeof box>
export type TypeLine = {
  value?: string
  role?: Role
  px: number
  ink: string
  bold?: boolean
  gap?: number
  max?: number
  align?: Piece['align']
  step?: number
  joiner?: string
  column?: 1 | 2
  bullet?: boolean
  folio?: boolean
}

function minimum(role: Role | undefined) {
  if (role === 'title') return 32
  if (role === 'kicker') return 16
  if (role === 'source' || !role) return 13
  return 20
}

/** Theme pages emit the same native parts as the original layout. A failed
 * fit falls through to the standard layout before any content is published. */
export class Scene {
  readonly pieces: Piece[] = []
  readonly c: (typeof collections)[CollectionId]
  private valid = true
  constructor(
    readonly slide: Slide,
    readonly key: CollectionId,
    readonly page: number,
  ) {
    this.c = collections[key]
    this.paint(box(0, 0, 1280, 720), this.c.base)
  }
  paint(area: Area, color: string, step?: number) {
    const piece: Piece = { shape: 'rect', ...area, color, step }
    this.pieces.push(piece)
    return piece
  }
  private measure(style: TypeLine, width: number, height: number, factor = 1) {
    const value = style.value!
    const limit = (Math.min(height, style.max ?? height) - 2) * (style.role === 'title' ? 1.27 / 1.36 : 1)
    const numeric = style.role === 'value' ? (width - 4) / (em(value) + 0.65) : Infinity
    const px = Math.max(minimum(style.role), Math.min(numeric, style.px * factor))
    const initial = fitText(value, width - 4, limit, px)
    const measure = style.role === 'title' ? titleFit(value, width - 4, limit, initial) : initial
    const leading = style.role === 'title' ? 1.36 : 1.27
    return { ...measure, leading, height: Math.ceil(measure.rows.length * measure.size * leading) + 4 }
  }
  text(area: Area, style: TypeLine, fit?: ReturnType<Scene['measure']>) {
    if (!style.value) return
    const { size, rows, clipped, leading } = fit ?? this.measure(style, area.w, area.h)
    if (clipped || size + 0.01 < minimum(style.role)) this.valid = false
    const { value, role, bold, ink: color, align, step, joiner, column, bullet, folio } = style
    if (bullet) {
      const diameter = size * 0.305
      const middle = area.y + area.h / 2 - ((rows.length - 1) * size * 1.27) / 2
      this.pieces.push({
        shape: 'ellipse',
        x: area.x - 30,
        y: middle - diameter / 2,
        w: diameter,
        h: diameter,
        color: this.c.brand,
        marker: true,
        step,
      })
    }
    this.pieces.push({
      shape: 'text',
      ...area,
      value,
      role,
      size,
      rows,
      leading,
      clipped,
      bold,
      color,
      align,
      step,
      joiner,
      column,
      bullet,
      folio,
    })
  }

  /** Fit related paragraphs as one block without forcing a long title and a
   * short description into equal-height boxes. Gaps belong to the next item. */
  stack(area: Area, lines: TypeLine[], anchor = 0.5) {
    const visible = lines.filter((row) => row.value)
    if (!visible.length) return 0
    for (const factor of [1, 0.92, 0.84, 0.76, 0.68]) {
      const set = visible.map((line, i) => ({
        line,
        fit: this.measure(line, area.w, area.h, factor),
        gap: i ? Math.round((line.gap ?? 16) * factor) : 0,
      }))
      const used = set.reduce((sum, row) => sum + row.fit.height + row.gap, 0)
      if (used > area.h + 0.01 || set.some((row) => row.fit.clipped)) continue
      let top = area.y + (area.h - used) * anchor
      for (const { line, fit, gap } of set) {
        top += gap
        this.text(box(area.x, top, area.w, fit.height), line, fit)
        top += fit.height
      }
      return used
    }
    this.valid = false
    return 0
  }

  footer(ink = this.c.subtle, number = true) {
    this.text(box(72, 650, number ? 995 : 1136, 47), {
      value: this.slide.source,
      role: 'source',
      ink,
      px: 16,
    })
    if (number)
      this.text(box(1116, 650, 92, 47), {
        value: String(this.page),
        align: 'right',
        folio: true,
        px: 18,
        ink,
        bold: this.key === 'briefing',
      })
  }

  finish() {
    if (!this.valid) return
    const content: Area[] = []
    for (const piece of this.pieces) {
      const { x, y, w, h } = piece
      if (
        ![x, y, w, h].every(Number.isFinite) ||
        w <= 0 ||
        h <= 0 ||
        x < 0 ||
        y < 0 ||
        x + w > 1280.1 ||
        y + h > 720.1
      )
        return
      if (piece.shape === 'rect' || piece.shape === 'ellipse') continue
      const left = piece.bullet ? x - 38 : x
      for (const other of content)
        if (
          Math.min(x + w, other.x + other.w) - Math.max(left, other.x) > 0.1 &&
          Math.min(y + h, other.y + other.h) - Math.max(y, other.y) > 0.1
        )
          return
      content.push(box(left, y, x + w - left, h))
    }
    return this.pieces
  }
}

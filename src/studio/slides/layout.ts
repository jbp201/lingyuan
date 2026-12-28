import type { Slide, SlideTheme } from '../model'
import { fit } from '../media'
import { themes, barSeries, bodyLines } from './outline'

export interface Piece {
  x: number
  y: number
  w: number
  h: number
  color: string
  shape: 'rect' | 'ellipse' | 'text' | 'image'
  value?: string
  size?: number
  bold?: boolean
  role?: 'title' | 'line' | 'metric' | 'value'
}
const pageNumber = (n: number) => String(n).padStart(2, '0')

function fitText(value: string, w: number, h: number, requested: number) {
  const units = Array.from(value).reduce((sum, ch) => sum + (ch.charCodeAt(0) < 128 ? 0.56 : 1), 0)
  let size = requested
  while (size > 13 && Math.ceil((units * size) / w) * size * 1.3 > h) size--
  return size
}

/** One set of layout coordinates for the live canvas, thumbnails and editable Office shapes. */
export function slideLayout(slide: Slide, theme: SlideTheme, page: number, total: number): Piece[] {
  const c = themes[theme]
  const result: Piece[] = []
  const box = (x: number, y: number, w: number, h: number, color: string, ellipse = false) =>
    result.push({ shape: ellipse ? 'ellipse' : 'rect', x, y, w, h, color })
  const text = (
    value: string,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    color: string,
    role?: Piece['role'],
    bold = false,
  ) => {
    if (value)
      result.push({ shape: 'text', value, x, y, w, h, size: fitText(value, w, h, size), color, role, bold })
  }
  box(0, 0, 1280, 720, c.base)
  const lines = bodyLines(slide.body)
  if (slide.layout === 'cover') {
    box(846, 0, 434, 720, c.soft)
    box(913, 85, 298, 298, c.brand, true)
    box(996, 169, 132, 132, c.soft, true)
    box(913, 422, 298, 89, c.accent)
    box(913, 540, 181, 89, c.brand)
    box(85, 103, 88, 9, c.brand)
    text(slide.title, 85, 160, 704, 220, 65, c.ink, 'title', true)
    text(slide.body, 86, 399, 700, 164, 27, c.ink, 'line')
    text(pageNumber(page) + '   /   ' + pageNumber(total), 86, 633, 340, 35, 17, c.brand, undefined, true)
    return result
  }
  box(76, 58, 40, 8, c.brand)
  text(slide.title, 75, 85, 1128, 91, 47, c.ink, 'title', true)
  box(75, 633, 1130, 2, c.soft)
  box(75, 633, (1130 * page) / total, 3, c.brand)
  text(pageNumber(page) + '   /   ' + pageNumber(total), 1086, 651, 135, 30, 17, c.brand, undefined, true)
  if (slide.layout === 'image' && slide.image) {
    const maxWidth = slide.body.trim() ? 626 : 1120
    const size = fit(slide.image, maxWidth, 402)
    if (slide.body.trim()) box(76, 199, 628, 410, c.soft)
    result.push({
      shape: 'image',
      x: 76 + (maxWidth - size.width) / 2,
      y: 204 + (402 - size.height) / 2,
      w: size.width,
      h: size.height,
      color: c.base,
      value: slide.image.data,
    })
    text(slide.body, 750, 208, 453, 394, 29, c.ink, 'line')
  } else if (slide.layout === 'quote') {
    text('“', 79, 185, 140, 134, 95, c.brand, undefined, true)
    text(slide.body, 180, 253, 983, 283, 44, c.ink, 'line')
  } else if (slide.layout === 'compare') {
    const split = Math.ceil(lines.length / 2)
    for (let col = 0; col < 2; col++) {
      const x = 75 + col * 578
      box(x, 204, 548, 392, c.soft)
      box(x, 204, 548, 7, col ? c.accent : c.brand)
      const group = lines.slice(col * split, (col + 1) * split)
      text(group[0] ?? '', x + 33, 238, 482, 82, 31, c.brand, 'line', true)
      text(group.slice(1).join('\n'), x + 33, 345, 478, 209, 26, c.ink, 'line')
    }
  } else if (slide.layout === 'bars' && barSeries(slide.body).length === lines.length && lines.length) {
    const series = barSeries(slide.body)
    const step = 405 / series.length
    const mixed = series.some((item) => item.value < 0)
    const origin = mixed ? 670 : 332
    const span = mixed ? 337 : 675
    box(origin, 191, 2, 411, c.soft)
    series.forEach((metric, index) => {
      const y = 195 + index * step
      const width = span * metric.ratio
      text(metric.name, 75, y, 230, step, 26, c.ink, 'metric')
      if (width)
        box(
          metric.value < 0 ? origin - width : origin,
          y + step * 0.23,
          width,
          step * 0.54,
          metric.value < 0 ? c.accent : c.brand,
        )
      text(metric.value + metric.unit, 1032, y, 173, step, 25, c.ink, 'value', true)
    })
  } else {
    const step = 410 / Math.max(1, lines.length)
    lines.forEach((line, index) => {
      const y = 196 + step * index
      const size = Math.min(step * 0.46, 48)
      box(78, y + (step - size) / 2, size, size, c.soft, true)
      text(
        pageNumber(index + 1),
        78 + size * 0.23,
        y,
        size * 0.7,
        step,
        Math.min(18, size * 0.41),
        c.brand,
        undefined,
        true,
      )
      text(line, 157, y, 1018, step, 31, c.ink, 'line')
      if (index < lines.length - 1) box(157, y + step, 1025, 1, c.soft)
    })
  }
  return result
}

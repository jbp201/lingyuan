import type { Slide, SlideTheme } from '../model'
import { fit } from '../media'
import { themes, bodyLines } from './outline'
import { isData, parseData } from './data'
import {
  fitText,
  labelDetail,
  metric,
  onBrand,
  ordinal,
  typography,
  type Piece,
  type Role,
} from './typography'
export type { Piece } from './typography'

/** One 1280 × 720 coordinate system for projection, editor, thumbnails and native Office objects. */
export function slideLayout(slide: Slide, theme: SlideTheme, page: number, total: number): Piece[] {
  const effective = slide.theme || theme
  const c = themes[effective]
  const result: Piece[] = []
  const box = (x: number, y: number, w: number, h: number, color: string, step?: number) => {
    result.push({ shape: 'rect', x, y, w, h, color, step })
  }
  const dot = (x: number, y: number, diameter: number, color: string, step?: number) => {
    result.push({ shape: 'ellipse', x, y, w: diameter, h: diameter, color, step })
  }
  const text = (
    value: string,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    color: string,
    role?: Role,
    bold = false,
    step?: number,
    align: Piece['align'] = 'left',
  ) => {
    if (!value) return
    result.push({
      shape: 'text',
      value,
      x,
      y,
      w,
      h,
      color,
      role,
      bold,
      step,
      align,
      ...fitText(value, w, h, size),
    })
  }
  const { layout, title, body, source, kicker } = slide
  const inverted = onBrand(effective)
  const numbers = ordinal(page) + '   /   ' + ordinal(total)
  const lines = bodyLines(body)
  const caption = (ink: string) => {
    text(source || '', 72, 648, 984, 43, 17, ink, 'source')
    text(numbers, 1054, 648, 150, 43, 17, ink, undefined, true, undefined, 'right')
  }
  box(0, 0, 1280, 720, c.base)
  if (layout === 'cover') {
    const business = effective === 'business'
    const ink = business ? '#F3FBF4' : c.ink
    const accent = business ? c.accent : c.brand
    if (effective === 'campus') {
      // An arch cut from native circles and rectangles, kept editable in the exported deck.
      box(801, 0, 479, 720, c.brand)
      dot(988, 84, 166, '#DF8A64')
      box(853, 319, 382, 275, c.base)
      dot(853, 128, 382, c.base)
      box(925, 319, 238, 278, c.brand)
      dot(925, 200, 238, c.brand)
      box(944, 320, 200, 276, c.soft)
      dot(944, 220, 200, c.soft)
      box(956, 320, 176, 276, c.brand)
      dot(956, 232, 176, c.brand)
      dot(1006, 292, 76, '#DF8A64')
      for (let i = 0; i < 5; i++) box(840 - i * 12, 594 + i * 24, 408 + i * 24, 10, c.base)
      box(75, 83, 60, 6, c.accent)
    } else if (business) {
      box(0, 0, 1280, 720, '#083D36')
      box(817, 0, 463, 720, '#0B5045')
      for (let i = 0; i < 5; i++) {
        const x = 845 + i * 82,
          y = 448 - i * 70
        box(x, y, 58, 720 - y, i === 4 ? c.accent : i === 3 ? '#88C080' : '#006956')
        dot(x, y - 29, 58, i === 4 ? c.accent : i === 3 ? '#88C080' : '#006956')
      }
      box(75, 85, 72, 6, c.accent)
    } else {
      box(810, 0, 470, 720, c.soft)
      const foreground = effective === 'night' ? c.base : '#FFFFFF'
      for (const [i, size] of [362, 278, 194, 110].entries())
        dot(1045 - size / 2, 326 - size / 2, size, i % 2 ? c.soft : c.brand)
      box(858, 326, 374, 186, c.soft)
      for (let i = 0; i < 3; i++)
        box(865, 347 + i * 66, 360 - i * 42, 40, [c.brand, c.accent, foreground][i])
      box(75, 83, 58, 6, c.brand)
    }
    text(kicker || '', 76, 107, 663, 40, 20, accent, 'kicker', true)
    text(title, 73, 171, 686, 218, 66, ink, 'title', true)
    text(body, 77, 419, 658, 138, 27, ink, 'line')
    text(source || '', 76, 607, 660, 47, 18, accent, 'source')
    text(numbers, 75, 653, 160, 35, 16, accent, undefined, true)
    return result
  }
  if (layout === 'section') {
    box(0, 0, 1280, 720, c.brand)
    box(74, 95, 66, 6, c.accent)
    text(kicker || '', 75, 127, 805, 44, 24, inverted, 'kicker', true)
    text(title, 70, 196, 800, 202, 66, inverted, 'title', true)
    text(body, 75, 431, 780, 134, 27, inverted, 'line')
    dot(903, 196, 303, c.soft)
    text(ordinal(page), 903, 201, 303, 284, 136, c.ink, undefined, true, undefined, 'center')
    caption(inverted)
    return result
  }
  if (layout === 'closing') {
    box(0, 0, 466, 720, c.brand)
    box(64, 92, 61, 6, c.accent)
    text(kicker || '', 65, 124, 342, 53, 20, inverted, 'kicker', true)
    text(title, 62, 204, 352, 244, 50, inverted, 'title', true)
    text(source || '', 65, 565, 346, 80, 16, inverted, 'source')
    const step = 542 / Math.max(1, lines.length)
    lines.forEach((line, i) => {
      const y = 67 + i * step
      const split = labelDetail(line)
      text(ordinal(i + 1), 534, y, 65, step, 24, c.brand, undefined, true, i + 1)
      if (split.detail) {
        text(split.label, 611, y + step * 0.13, 586, step * 0.34, 30, c.ink, 'line', true, i + 1)
        text(split.detail, 611, y + step * 0.48, 590, step * 0.39, 22, c.ink, 'detail', false, i + 1)
      } else text(line, 611, y + 10, 587, step - 20, 31, c.ink, 'line', true, i + 1)
      if (i) box(534, y, 665, 2, c.soft, i + 1)
    })
    text(numbers, 1050, 647, 150, 43, 17, c.brand, undefined, true, undefined, 'right')
    return result
  }
  const head = 72
  box(head, 51, 34, 5, c.accent)
  if (kicker) text(kicker, 121, 36, 945, 37, 18, c.brand, 'kicker', true)
  text(title, 70, 83, 1140, 80, 46, c.ink, 'title', true)
  box(72, 635, 1134, 2, c.soft)
  box(72, 635, (1134 * page) / Math.max(1, total), 3, c.brand)
  caption(c.brand)
  const x = 73,
    y = 189,
    w = 1134,
    h = 414
  if (layout === 'equation') {
    const [expression = '', ...detail] = body.split(/\r?\n/)
    const note = detail.join('\n')
    const formulaY = note ? 196 : 207,
      formulaH = note ? 263 : 352
    box(x, formulaY, w, formulaH, c.soft)
    box(x, formulaY, 6, formulaH, c.brand)
    const coefficient = /\\begin\{/.test(expression) ? 34 : 44
    text(
      expression,
      x + 30,
      formulaY + 15,
      w - 60,
      formulaH - 30,
      coefficient,
      c.ink,
      'line',
      false,
      undefined,
      'center',
    )
    if (note) text(note, x + 20, 487, w - 40, 114, 25, c.ink, 'line', false, undefined, 'center')
    return result
  }
  if (layout === 'image' && slide.image) {
    const hasText = !!body.trim()
    const maxWidth = hasText ? 653 : w
    const size = fit(slide.image, maxWidth - 14, h - 14)
    if (hasText) box(x, y, maxWidth, h, c.soft)
    result.push({
      shape: 'image',
      x: x + (maxWidth - size.width) / 2,
      y: y + (h - size.height) / 2,
      w: size.width,
      h: size.height,
      color: c.base,
      value: slide.image.data,
    })
    if (hasText) text(body, 780, y + 7, 425, h - 14, 28, c.ink, 'line')
    return result
  }
  if (layout === 'quote') {
    box(74, 214, 8, 343, c.accent)
    text(body, 135, 211, 1018, 345, 44, c.ink, 'line')
    return result
  }
  if (layout === 'compare') {
    const split = Math.ceil(lines.length / 2)
    for (let i = 0; i < 2; i++) {
      const left = x + i * 586
      const group = lines.slice(i * split, (i + 1) * split)
      const bg = i ? c.soft : c.brand,
        ink = i ? c.ink : inverted
      box(left, y, 548, h, bg, i + 1)
      box(left + 38, y + 42, 43, 5, i ? c.brand : c.accent, i + 1)
      text(group[0] || '', left + 36, y + 70, 478, 94, 35, ink, 'line', true, i + 1)
      text(group.slice(1).join('\n'), left + 37, y + 186, 474, 191, 25, ink, 'line', false, i + 1)
    }
    return result
  }
  if ((layout === 'steps' || layout === 'metrics') && lines.length > 8) {
    text('条目超出单页容量，请先使用「自动排版」拆分。', x, y, w, h, 28, c.ink)
    return result
  }
  if (layout === 'steps' && lines.length) {
    const width = w / lines.length
    lines.forEach((line, i) => {
      const at = x + i * width,
        cx = at + width / 2
      const entry = labelDetail(line)
      if (i && width > 68) box(cx - width + 34, 270, width - 68, 4, c.brand, i + 1)
      dot(cx - 34, 238, 68, c.brand, i + 1)
      text(ordinal(i + 1), cx - 32, 240, 64, 64, 22, inverted, undefined, true, i + 1, 'center')
      text(entry.label, at + 14, 329, width - 28, 88, 29, c.ink, 'line', true, i + 1, 'center')
      text(entry.detail, at + 15, 426, width - 30, 124, 21, c.ink, 'detail', false, i + 1, 'center')
    })
    return result
  }
  if (layout === 'metrics' && lines.length) {
    const gap = 18,
      width = (w - (lines.length - 1) * gap) / lines.length
    lines.forEach((line, i) => {
      const left = x + i * (width + gap),
        item = metric(line)
      const bg = i ? c.soft : c.brand,
        ink = i ? c.ink : inverted
      box(left, 213, width, 362, bg, i + 1)
      box(left + 30, 256, 39, 5, i ? c.brand : c.accent, i + 1)
      text(item.label, left + 29, 281, width - 58, 53, 25, ink, 'metric', true, i + 1)
      text(item.value, left + 26, 337, width - 52, 111, 64, ink, 'value', true, i + 1)
      text(item.detail, left + 30, 464, width - 60, 78, 21, ink, 'detail', false, i + 1)
    })
    return result
  }
  if (isData(layout)) {
    const parsed = parseData(body, layout)
    if (parsed.grid) {
      if (parsed.grid.rows.length > 24 || parsed.grid.header.length > 10) {
        text('数据超出单页容量，请先使用「自动排版」拆分。', x, y, w, h, 28, c.ink)
        return result
      }
      if (parsed.chart) result.push({ shape: 'chart', x, y, w, h, color: c.ink, chart: parsed.chart })
      else result.push({ shape: 'table', x, y, w, h, color: c.ink, table: typography(parsed.grid, w, h) })
      return result
    }
  }
  const step = h / Math.max(lines.length, 1)
  lines.forEach((line, i) => {
    const at = y + i * step
    text(ordinal(i + 1), x, at, 58, step, 22, c.brand, undefined, true, i + 1)
    text(line, x + 78, at + 2, w - 78, step - 4, Math.min(33, step * 0.51), c.ink, 'line', false, i + 1)
    if (i) box(x + 78, at, w - 78, 1.6, c.soft, i + 1)
  })
  return result
}

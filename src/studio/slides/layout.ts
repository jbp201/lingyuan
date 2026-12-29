import type { Slide, SlideTheme } from '../model'
import { fit } from '../media'
import { themes, bodyLines } from './format'
import { themedPage } from './themes/layout'
import { photoShade } from './themes/catalog'
import { isData, parseData } from './data'
import {
  em,
  fitText,
  metric,
  onBrand,
  ordinal,
  splitPoint,
  typography,
  typeSize,
  type Piece,
  type Role,
} from './typography'
export type { Piece } from './typography'

type Detail = Pick<Piece, 'align' | 'column' | 'folio' | 'bullet' | 'joiner'>
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** Physical slide size is 13⅓ × 7½ inches. Every renderer consumes the same
 * scene in 96 dpi coordinates, including the chosen line breaks and styles. */
export function slideLayout(slide: Slide, theme: SlideTheme, page: number, _total: number): Piece[] {
  const effective = slide.theme || theme
  const designed = themedPage(slide, effective, page)
  if (designed) return designed
  const c = themes[effective]
  const result: Piece[] = []
  const box = (x: number, y: number, w: number, h: number, color: string, step?: number) => {
    result.push({ shape: 'rect', x, y, w: Math.min(w, 1280 - x), h: Math.min(h, 720 - y), color, step })
  }
  const dot = (x: number, y: number, diameter: number, color: string, step?: number, marker?: boolean) => {
    result.push({ shape: 'ellipse', x, y, w: diameter, h: diameter, color, step, marker })
  }
  const text = (
    value: string | undefined,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    color: string,
    role?: Role,
    bold = false,
    step?: number,
    extra: Detail = {},
  ) => {
    if (!value) return
    const piece: Piece = {
      shape: 'text',
      x,
      y,
      w,
      h,
      value,
      color,
      role,
      bold,
      step,
      ...extra,
      ...fitText(value, w, h, size),
    }
    result.push(piece)
    return piece
  }
  const height = (value: string | undefined, w: number, max: number, size: number) => {
    if (!value) return 0
    const match = fitText(value, w, max, size)
    return Math.min(max, Math.ceil(match.size * match.rows.length * 1.27) + 2)
  }
  const picture = (x: number, y: number, w: number, h: number, crop = false) => {
    if (!slide.image) return
    if (crop) {
      const scale = Math.max(w / slide.image.width, h / slide.image.height)
      const dx = Math.max(0, (1 - w / (scale * slide.image.width)) / 2)
      const dy = Math.max(0, (1 - h / (scale * slide.image.height)) / 2)
      result.push({
        shape: 'image',
        x,
        y,
        w,
        h,
        color: c.base,
        value: slide.image.data,
        crop: { x: dx, y: dy },
      })
      return
    }
    const size = fit(slide.image, w, h)
    result.push({
      shape: 'image',
      x: x + (w - size.width) / 2,
      y: y + (h - size.height) / 2,
      w: size.width,
      h: size.height,
      color: c.base,
      value: slide.image.data,
    })
  }
  const { layout, title, body, subtitle, source, kicker } = slide
  const inverted = onBrand(effective)
  const lines = bodyLines(body)
  const x = 72,
    w = 1136
  const footer = (ink: string, display = true) => {
    text(source, x, 648, display ? 983 : w, 47, 14.67, ink, 'source')
    if (display)
      text(String(page), 1116, 648, 92, 47, 17.34, ink, undefined, false, undefined, {
        align: 'right',
        folio: true,
      })
  }
  box(0, 0, 1280, 720, c.base)
  if (
    layout === 'cover' ||
    layout === 'section' ||
    (layout === 'closing' && lines.length <= 1 && em(body) <= 112)
  ) {
    const chapter = layout !== 'cover'
    const centered = layout === 'closing' && em(title) <= 50
    const full = em(title) > 54 || em(body) + em(subtitle || '') > 119
    const shortImage = !!slide.image && !chapter
    const backdrop = shortImage && slide.coverArt === 'backdrop'
    const dark = chapter || (!shortImage && (effective === 'business' || full))
    const fill = dark ? (effective === 'business' ? '#083D36' : c.brand) : c.base
    const ink = backdrop ? '#FFFFFF' : dark ? inverted : c.ink
    const accent = backdrop ? '#E6F5FF' : dark ? inverted : c.brand
    let available = w
    if (dark) box(0, 0, 1280, 720, fill)
    if (backdrop) {
      picture(0, 0, 1280, 720, true)
      const shade = full ? 1280 : 660
      result.push({
        shape: 'rect',
        x: 0,
        y: 0,
        w: full ? 1280 : 1040,
        h: 720,
        color: photoShade(effective),
        opacity: 0.72,
        fade: full ? undefined : shade / 1040,
      })
      available = shade - x - 45
    } else if (shortImage && slide.image) {
      // Preserve the supplied artwork. A full-height portrait sits flush with
      // the edge, while landscape figures stay uncropped and undistorted.
      const width = clamp(Math.round((720 * slide.image.width) / slide.image.height), 510, full ? 542 : 704)
      const left = 1280 - width
      available = left - x - 45
      box(left, 0, width, 720, c.soft)
      picture(left, 0, width, 720, slide.coverArt === 'split')
    } else if (!full && !chapter) {
      available = 681
      if (effective === 'campus') {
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
      } else if (effective === 'business') {
        box(817, 0, 463, 720, '#0B5045')
        for (let i = 0; i < 5; i++) {
          const left = 845 + i * 82,
            top = 448 - i * 70,
            tint = i === 4 ? c.accent : i === 3 ? '#88C080' : '#006956'
          box(left, top, 58, 720 - top, tint)
          dot(left, top - 29, 58, tint)
        }
      } else {
        box(804, 0, 476, 720, c.soft)
        for (const [i, size] of [386, 301, 216, 131].entries())
          dot(1042 - size / 2, 327 - size / 2, size, i % 2 ? c.soft : c.brand)
        box(834, 327, 416, 228, c.soft)
        for (let i = 0; i < 3; i++)
          box(
            856,
            350 + i * 65,
            368 - i * 47,
            35,
            [c.brand, c.accent, effective === 'night' ? c.base : '#FFFFFF'][i],
          )
      }
    }
    const size = centered && !body ? 83 : chapter ? 64 : shortImage ? 65 : 72
    const k = height(kicker, available, 65, 21.34)
    const t = height(title, available, full ? 328 : 272, size)
    const s = height(subtitle, available, subtitle && body ? 105 : 155, 30.67)
    const b = height(body, available, subtitle ? 106 : 150, subtitle ? 24 : 29.34)
    const blockHeight = t + (k ? k + 27 : 0) + (s ? s + 25 : 0) + (b ? b + 24 : 0)
    const area = source ? 530 : 585
    let top = 57 + Math.max(0, (area - blockHeight) / 2)
    const ratio = Math.min(1, area / Math.max(blockHeight, 1))
    const put = (
      value: string | undefined,
      h: number,
      pt: number,
      color: string,
      role: Role,
      bold = false,
    ) => {
      if (!value) return
      text(
        value,
        x,
        top,
        available,
        h * ratio,
        pt,
        color,
        role,
        bold,
        undefined,
        centered ? { align: 'center' } : {},
      )
      top += h * ratio
    }
    if (k) {
      put(kicker, k, 21.34, accent, 'kicker', true)
      top += 27 * ratio
    }
    put(title, t, size, ink, 'title', true)
    if (s) {
      top += 25 * ratio
      put(subtitle, s, 30.67, ink, 'subtitle')
    }
    if (b) {
      top += 24 * ratio
      put(body, b, subtitle ? 24 : 29.34, ink, 'line')
    }
    if (chapter) footer(inverted)
    else text(source, x, 615, available, 64, 14.67, accent, 'source')
    return result
  }
  const rowList = (left: number, top: number, width: number, space: number, ordered: boolean) => {
    if (!lines.length) return
    const entries = lines.map(splitPoint)
    const labeled = entries.some((s) => s.detail) && entries.every((s) => !s.detail || em(s.label) <= 18)
    const lead = ordered ? 70 : labeled ? 0 : 42
    const labelW = labeled
      ? clamp(
          Math.max(...entries.map((s) => (s.detail ? em(s.label) : 0))) * 30 + 21,
          width * 0.22,
          width * 0.405,
        )
      : 0
    const textX = left + lead + (labeled ? labelW + 28 : 0)
    const contentW = width - (textX - left)
    const measure = (px: number) =>
      entries.map((s) => {
        const rhs = height(
          labeled ? s.detail || s.label : s.label + (s.detail ? (s.joiner || '｜') + s.detail : ''),
          labeled && !s.detail ? width - lead : contentW,
          space,
          px,
        )
        const lhs = labeled && s.detail ? height(s.label, labelW, space, px) : 0
        return Math.max(lhs, rhs, 30)
      })
    const brief = lines.length <= 4 && em(body) < 77
    let px = typeSize(ordered ? 29.34 : brief && width > 900 ? 37.34 : lines.length <= 3 ? 33.34 : 29.34)
    let sizes = measure(px)
    const gapMin = Math.min(18, space / Math.max(2, lines.length * 6))
    const used = () => sizes.reduce((a, b) => a + b, 0)
    while (px > 18 && used() + gapMin * (lines.length - 1) > space) {
      px = typeSize(px - 2)
      sizes = measure(px)
    }
    const gap =
      lines.length === 1 ? 0 : clamp((space - used()) / (lines.length - 1), 0, lines.length < 4 ? 58 : 42)
    const scale = Math.min(1, (space - gap * (lines.length - 1)) / used())
    const rendered = used() * scale + gap * (lines.length - 1)
    let at = top + Math.max(0, space - rendered) * 0.38
    entries.forEach((entry, i) => {
      const step = i + 1
      const rowH = sizes[i] * scale
      if (ordered) text(ordinal(step), left, at, 56, rowH, Math.min(px, 27), c.brand, undefined, true, step)
      if (labeled && !entry.detail) {
        text(entry.label, left + lead, at, width - lead, rowH, px, c.ink, 'line', false, step)
      } else if (labeled) {
        text(entry.label, left + lead, at, labelW, rowH, px, c.brand, 'line', true, step)
        text(entry.detail, textX, at, contentW, rowH, px, c.ink, 'detail', false, step, {
          joiner: entry.joiner,
        })
      } else {
        const bullet = !ordered && lines.length > 1
        const line = text(lines[i], textX, at, contentW, rowH, px, c.ink, 'line', false, step, { bullet })
        if (bullet && line?.size) {
          const d = line.size * 0.3
          const baseline = at + rowH / 2 - (((line.rows?.length || 1) - 1) * line.size * 1.27) / 2
          dot(textX - 31, baseline - d / 2, d, c.brand, step, true)
        }
      }
      at += rowH + gap
    })
  }

  // When the heading and framing sentence can stand alone, set them as
  // one left-hand headline and give the evidence its own reading column.
  if (
    layout === 'bullets' &&
    subtitle &&
    title &&
    lines.length >= 2 &&
    lines.length <= 4 &&
    em(subtitle) <= 36 &&
    em(title) <= 16 &&
    em(kicker || '') <= 20 &&
    em(body) <= 92 &&
    lines.every((line) => em(line) <= 34) &&
    !lines.every((line) => splitPoint(line).detail)
  ) {
    const width = 410
    const k = height(kicker, width, 56, 21.34)
    const t = height(title, width, 230, 56)
    const s = height(subtitle, width, 122, 26.67)
    const start = 332 - (k + t + s + (k ? 21 : 0) + 24) / 2
    const head = start + k + (k ? 21 : 0)
    text(kicker, x, start, width, k, 21.34, c.brand, 'kicker', true)
    text(title, x, head, width, t, 56, c.brand, 'title', true)
    text(subtitle, x, head + t + 24, width, s, 26.67, c.ink, 'subtitle')
    rowList(548, 104, 660, 493, false)
    footer(c.brand)
    return result
  }
  if (layout === 'closing' && em(title) <= 35 && em(subtitle || '') <= 60 && em(kicker || '') <= 36) {
    const side = 488
    box(0, 0, side, 720, c.brand)
    const tw = side - 123
    const k = height(kicker, tw, 55, 19.34)
    const t = height(title, tw, 252, 52)
    const s = height(subtitle, tw, 120, 23.34)
    const top = 98 + (474 - k - t - s) / 2
    text(kicker, 63, top, tw, k, 19.34, inverted, 'kicker', true)
    text(title, 60, top + k + (k ? 20 : 0), tw, t, 52, inverted, 'title', true)
    text(subtitle, 63, top + k + (k ? 20 : 0) + t + 20, tw, s, 23.34, inverted, 'subtitle')
    text(source, 63, 594, tw, 90, 14.67, inverted, 'source')
    rowList(558, 90, 650, 504, true)
    text(String(page), 1116, 648, 92, 47, 17.34, c.brand, undefined, false, undefined, {
      folio: true,
      align: 'right',
    })
    return result
  }

  let top = kicker ? 39 : 55
  if (kicker) {
    const h = height(kicker, w, 50, 18.67)
    text(kicker, x, top, w, h, 18.67, c.brand, 'kicker', true)
    top += h + 10
  }
  const titleHeight = height(title, w, em(title) > 80 ? 176 : em(title) > 32 ? 122 : 65, 46.67)
  text(title, x, top, w, titleHeight, 46.67, c.ink, 'title', true)
  top += titleHeight
  if (subtitle) {
    const h = height(subtitle, w, 96, 25.34)
    text(subtitle, x, top + 11, w, h, 25.34, c.ink, 'subtitle')
    top += h + 11
  }
  const y = Math.max(158, top + 36)
  const h = (source ? 622 : 632) - y
  footer(c.brand)
  if (layout === 'equation') {
    const [expression = '', ...rest] = body.split(/\r?\n/)
    const note = rest.join('\n')
    const area = note ? h * 0.67 : h
    box(x, y, w, area, c.soft)
    text(
      expression,
      x + 25,
      y + 13,
      w - 50,
      area - 26,
      /\\begin\{/.test(expression) ? 34 : 46.67,
      c.ink,
      'line',
      false,
      undefined,
      { align: 'center' },
    )
    if (note)
      text(note, x + 8, y + area + 9, w - 16, h - area - 9, 24, c.ink, 'line', false, undefined, {
        align: 'center',
      })
    return result
  }
  if (layout === 'image' && slide.image) {
    const hasText = !!body.trim()
    const picW = hasText ? Math.round(w * 0.565) : w
    picture(x, y, picW, h)
    if (hasText) text(body, x + picW + 51, y + 6, w - picW - 51, h - 12, 28, c.ink, 'line')
    return result
  }
  if (layout === 'quote' || (layout === 'bullets' && lines.length === 1 && em(body) < 82)) {
    const content = layout === 'quote' ? body : lines[0]
    const emphasis = layout === 'quote' && em(content) < 45 ? 56 : 46.67
    const block = height(content, w - 85, h - 56, emphasis)
    const at = y + (h - block) * 0.4
    box(x, at, 6, block, c.brand, 1)
    text(content, x + 53, at, w - 85, block, emphasis, c.ink, 'line', false, 1)
    return result
  }
  if (layout === 'compare' && lines.length > 1) {
    const split = Math.ceil(lines.length / 2)
    const explicit = body
      .split(/\n\s*\n/)
      .map(bodyLines)
      .filter((group) => group.length)
    const groups = explicit.length === 2 ? explicit : [lines.slice(0, split), lines.slice(split)]
    const sides = groups.map((group) => {
      const pair = splitPoint(group[0])
      return {
        lead: pair.label,
        joiner: pair.joiner,
        body: [pair.detail, ...group.slice(1)].filter(Boolean).join('\n'),
      }
    })
    const [a, b] = sides.map((side) => em(side.body))
    const gap = 74
    const width = (w - gap) * clamp(a + b ? (a + 36) / (a + b + 72) : 0.5, 0.435, 0.565)
    const widths = [width, w - gap - width]
    const hasText = !!(a + b)
    const titleH = Math.max(...sides.map((s, i) => height(s.lead, widths[i], h * 0.33, 35.34)))
    const bodySize = Math.max(a, b) > 115 ? 27.34 : 29.34
    const bodyH = Math.max(
      ...sides.map((s, i) => height(s.body, widths[i], Math.max(24, h - titleH - 50), bodySize)),
    )
    const leadY = y + clamp((h - titleH - bodyH - 39) * 0.39, Math.min(17, h * 0.04), 77)
    for (const [i, side] of sides.entries()) {
      const col = i === 0 ? 1 : 2
      const left = i ? x + width + gap : x
      const tw = widths[i]
      if (!hasText) {
        text(side.lead, left, y + 20, tw, h - 40, 39.34, c.ink, 'line', true, col, { column: col })
      } else {
        text(side.lead, left, leadY, tw, titleH, 35.34, c.ink, 'line', true, col, { column: col })
        const rule = leadY + titleH + 16
        box(left, rule, tw, 3, i ? seriesSecond(effective) : c.brand, col)
        const available = y + h - rule - 26
        const measure = height(side.body, tw, available, bodySize)
        text(
          side.body,
          left,
          rule + 23,
          tw,
          measure,
          bodySize,
          c.ink,
          side.joiner ? 'detail' : 'line',
          false,
          col,
          { column: col, joiner: side.joiner },
        )
      }
    }
    if (!hasText) box(x + width + gap / 2, y + 44, 2, h - 88, c.soft, 2)
    return result
  }
  if ((layout === 'steps' || layout === 'metrics') && lines.length > 8) {
    text('条目超出单页容量，请先使用「自动排版」拆分。', x, y, w, h, 28, c.ink)
    return result
  }
  if (layout === 'steps' && lines.length) {
    const entries = lines.map(splitPoint),
      each = w / entries.length
    if (entries.length > 4 || h < 300 || entries.some((e) => em(e.label) > 16 || em(e.detail) > 53)) {
      rowList(x, y, w, h, true)
      return result
    }
    const numberH = 68
    const tw = each - 32
    const labelH = Math.max(...entries.map((e) => height(e.label, tw, Math.min(101, h * 0.24), 30.67)))
    const details = Math.max(
      ...entries.map((e) => height(e.detail, tw, Math.max(32, h - 110 - labelH), 23.34)),
    )
    const start = y + Math.max(8, (h - numberH - labelH - (details ? 28 : 13) - details) * 0.4)
    const detailY = start + numberH + labelH + 28
    entries.forEach((entry, i) => {
      const left = x + i * each
      const step = i + 1
      text(ordinal(step), left, start, 86, numberH, 48, c.brand, undefined, true, step)
      if (step < entries.length) box(left + 88, start + numberH * 0.51, each - 113, 2, c.soft, step + 1)
      text(entry.label, left, start + numberH + 13, tw, labelH, 30.67, c.ink, 'line', true, step)
      const max = y + h - detailY
      const dh = height(entry.detail, tw, max, 23.34)
      text(entry.detail, left, detailY, tw, dh, 23.34, c.ink, 'detail', false, step, {
        joiner: entry.joiner,
      })
    })
    return result
  }
  if (layout === 'metrics' && lines.length) {
    const entries = lines.map(metric)
    if (
      entries.length > 4 ||
      h < 275 ||
      entries.some((e) => em(e.label) > 24 || em(e.value) > 24 || em(e.detail) > 94)
    ) {
      rowList(x, y, w, h, true)
      return result
    }
    const each = w / lines.length
    const tw = each - 38
    const n = entries.length
    const start = y + h * 0.125
    const labelH = Math.max(43, ...entries.map((e) => height(e.label, tw, h * 0.19, 25.34)))
    const numberH = Math.min(140, h * 0.34)
    entries.forEach((item, i) => {
      const left = x + i * each,
        step = i + 1
      const center = n === 1 ? { align: 'center' as const } : {}
      text(item.label, left, start, tw, labelH, 25.34, c.ink, 'metric', true, step, center)
      text(
        item.value,
        left,
        start + labelH + 4,
        tw,
        numberH,
        n === 1 ? 100 : n === 2 ? 84 : 68,
        c.brand,
        'value',
        true,
        step,
        { ...center, joiner: item.separator },
      )
      const detailY = start + labelH + numberH + 22
      const dh = height(item.detail, tw, y + h - detailY, 23.34)
      text(item.detail, left, detailY, tw, dh, 23.34, c.ink, 'detail', false, step, {
        ...center,
        joiner: item.pipe,
      })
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
      else {
        const table = typography(parsed.grid, w, h)
        const height = table.rowHeight * (parsed.grid.rows.length + 1)
        result.push({ shape: 'table', x, y: y + (h - height) * 0.31, w, h: height, color: c.ink, table })
      }
      return result
    }
  }
  rowList(x, y, w, h, false)
  return result
}

function seriesSecond(theme: SlideTheme) {
  return theme === 'business' ? '#659131' : theme === 'forest' ? '#AD6B14' : themes[theme].accent
}

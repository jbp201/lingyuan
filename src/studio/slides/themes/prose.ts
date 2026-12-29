import { bodyLines } from '../format'
import { em, ordinal, splitPoint } from '../typography'
import { type Scene, type Area, box } from './scene'

export function statement(scene: Scene, body: Area, value: string) {
  const { key, c } = scene
  const middle = key === 'launch' || key === 'journal'
  const size = em(value) > 77 ? 39 : em(value) > 34 ? 48 : 60
  scene.text(box(body.x + (middle ? 38 : 0), body.y, body.w - (middle ? 76 : 0), body.h), {
    role: 'line',
    value,
    px: size,
    ink: key === 'launch' ? c.brand : c.ink,
    align: middle ? 'center' : 'left',
    bold: em(value) < 53,
    step: 1,
  })
}

/** Plain lists remain native bullet paragraphs. Short labels and their
 * explanations stay separate, with the original punctuation in metadata. */
export function rows(scene: Scene, body: Area, lines: string[], ordered: boolean) {
  const { key, c } = scene
  const chalk = key === 'seminar' && scene.slide.layout === 'closing'
  const ink = chalk ? '#FFFEF7' : c.ink
  const sign = chalk ? c.field : key === 'journal' || key === 'briefing' ? c.accent : c.brand
  const entries = lines.map(splitPoint)
  const narrow = body.w < 850
  const count = entries.length
  const cap = count === 2 ? 192 : count === 3 ? 159 : 134
  const row = Math.min(body.h / count, cap)
  const start = body.y + (body.h - row * count) * 0.42
  const labelWidth = Math.max(...entries.map((e) => (e.detail ? em(e.label) : 0)))
  const labeled = entries.some((e) => e.detail)
  const stacked = narrow || labelWidth > 13
  const lead = ordered ? (narrow ? 73 : 88) : 0
  const term = Math.max(187, Math.min(356, labelWidth * 32 + 16))
  entries.forEach((entry, i) => {
    const step = i + 1
    const left = body.x + lead
    const width = body.w - lead
    const y = start + row * i
    const zone = box(left, y + 9, width, row - 18)
    if (i && (ordered || labeled || key === 'briefing'))
      scene.paint(box(body.x, y, body.w, 2), chalk ? '#376F64' : c.soft, step)
    if (ordered)
      scene.text(box(body.x, y + 9, lead - 17, row - 18), {
        value: ordinal(step),
        px: narrow ? 33 : 38,
        ink: sign,
        bold: true,
        step,
      })
    const color = chalk ? c.field : key === 'briefing' ? c.ink : c.brand
    if (entry.detail && stacked) {
      scene.stack(zone, [
        { value: entry.label, role: 'line', step, px: narrow ? 29 : 31, ink: color, bold: true },
        {
          value: entry.detail,
          role: 'detail',
          step,
          joiner: entry.joiner,
          px: narrow ? 23 : 25,
          ink,
          gap: 7,
        },
      ])
    } else if (entry.detail) {
      scene.text(box(left, zone.y, term, zone.h), {
        value: entry.label,
        role: 'line',
        px: 31,
        ink: color,
        bold: true,
        step,
      })
      scene.text(box(left + term + 31, zone.y, width - term - 31, zone.h), {
        value: entry.detail,
        role: 'detail',
        px: 29,
        ink,
        step,
        joiner: entry.joiner,
      })
    } else {
      const bullet = !ordered && !labeled && count > 1
      const inset = bullet ? 43 : 0
      scene.text(box(left + inset, zone.y, width - inset, zone.h), {
        value: entry.label,
        role: 'line',
        ink,
        px: narrow ? 30 : count <= 3 ? 36 : 31,
        step,
        bullet,
      })
    }
  })
}

export function comparison(scene: Scene, body: Area, lines: string[]) {
  const { c, key, slide: s } = scene
  const explicit = s.body
    .split(/\n\s*\n/)
    .map(bodyLines)
    .filter((group) => group.length)
  const split = Math.ceil(lines.length / 2)
  const groups = explicit.length === 2 ? explicit : [lines.slice(0, split), lines.slice(split)]
  const sides = groups.map((group) => {
    const { label, detail, joiner } = splitPoint(group[0])
    return { heading: label, detail: [detail, ...group.slice(1)].filter(Boolean).join('\n'), joiner }
  })
  const mid = key === 'launch' || key === 'seminar'
  const align = mid ? ('center' as const) : ('left' as const)
  const gap = 82
  const width = (body.w - gap) / 2
  const hasText = sides.some((side) => side.detail)
  const heading = hasText ? Math.min(109, body.h * 0.26) : body.h
  const simple = sides.every((side) => em(side.detail) < 36)
  const top = body.y + (simple && hasText ? body.h * 0.115 : 0)
  const cut = top + heading + 10
  if (!hasText || key === 'launch' || key === 'seminar')
    scene.paint(box(body.x + body.w / 2 - 1, body.y + 24, 2, body.h - 48), c.soft, 2)
  for (const [i, side] of sides.entries()) {
    const column = i === 0 ? 1 : 2
    const left = body.x + i * (width + gap)
    const ink = i ? c.accent : c.brand
    scene.text(box(left, top, width, heading), {
      value: side.heading,
      role: 'line',
      column,
      px: hasText ? 38 : 42,
      bold: true,
      ink,
      step: column,
      align,
    })
    if (!hasText) continue
    if (!mid) scene.paint(box(left, cut, width, 3), ink, column)
    scene.stack(
      box(left, cut + 25, width, body.y + body.h - cut - 25),
      [
        {
          value: side.detail,
          role: side.joiner ? 'detail' : 'line',
          column,
          joiner: side.joiner,
          px: simple ? 32 : 28,
          ink: c.ink,
          step: column,
          align,
        },
      ],
      0,
    )
  }
}

export function sequence(scene: Scene, body: Area, lines: string[]) {
  const { c, key } = scene
  const entries = lines.map(splitPoint)
  if (
    key === 'journal' ||
    key === 'briefing' ||
    lines.length < 2 ||
    lines.length > 4 ||
    body.h < 290 ||
    entries.some((e) => em(e.label) > 15 || em(e.detail) > 52)
  )
    return rows(scene, body, lines, true)
  const each = body.w / entries.length
  const width = each - 28
  const ascent = body.h > 355 ? 93 : 73
  const labelH = entries.some((e) => em(e.label) > width / 32 - 0.55) ? 82 : 48
  const anyDetail = entries.some((e) => e.detail)
  const top = body.y + (anyDetail ? 12 : (body.h - ascent - labelH - 18) * 0.38)
  for (const [i, entry] of entries.entries()) {
    const step = i + 1,
      x = body.x + each * i
    const mint = key === 'launch'
    if (mint && step < entries.length)
      scene.paint(box(x + 127, top + ascent * 0.56, each - 148, 2), c.soft, step + 1)
    scene.text(box(x, top, 120, ascent), {
      value: ordinal(step),
      px: mint ? 68 : 64,
      bold: true,
      ink: mint ? c.brand : c.accent,
      step,
    })
    if (!mint) scene.paint(box(x, top + ascent + 5, width, 3), c.brand, step)
    scene.text(box(x, top + ascent + 17, width, labelH), {
      role: 'line',
      value: entry.label,
      px: 31,
      bold: true,
      ink: c.ink,
      step,
    })
    const start = top + ascent + labelH + 28
    scene.stack(
      box(x, start, width, body.y + body.h - start),
      [
        {
          role: 'detail',
          value: entry.detail,
          joiner: entry.joiner,
          px: 24,
          ink: mint ? c.subtle : c.ink,
          step,
        },
      ],
      0,
    )
  }
}

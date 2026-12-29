import { type Scene, box } from './scene'
import { frame } from './frame'
import { splitPoint } from '../typography'
import { rows } from './prose'

/** A closing can contain a genuine list of commitments. Preserve its order,
 * reveal steps, labels and sources; never add a stock call to action. */
export function closing(scene: Scene, lines: string[]) {
  const { c, key, slide: s } = scene
  if (key === 'briefing') return rows(scene, frame(scene), lines, true)

  const product = key === 'launch'
  const chalk = key === 'seminar'
  const align = chalk ? ('left' as const) : ('center' as const)
  const band = product ? scene.paint(box(0, 0, 1280, 218), c.field) : undefined
  if (chalk) scene.paint(box(0, 0, 1280, 720), c.brand)
  const height = scene.stack(
    box(72, 42, 1136, 234),
    [
      {
        value: s.kicker,
        role: 'kicker',
        ink: product ? c.onField : chalk ? '#FFFFFF' : c.accent,
        px: 20,
        bold: true,
        max: 57,
        align,
      },
      {
        value: s.title,
        role: 'title',
        ink: product ? c.onField : chalk ? c.field : c.ink,
        px: 56,
        bold: true,
        gap: 10,
        align,
        max: 148,
      },
      {
        value: s.subtitle,
        role: 'subtitle',
        ink: product ? c.onField : chalk ? '#F0FCF7' : c.subtle,
        px: 25,
        gap: 11,
        align,
        max: 82,
      },
    ],
    0,
  )
  if (band) {
    band.h = height + 87
    const width = 1136 / lines.length
    const top = band.h + 28
    for (const [i, line] of lines.entries()) {
      const p = splitPoint(line)
      const x = 72 + i * width
      const step = i + 1
      if (i) scene.paint(box(x - 1, top + 28, 2, 570 - top), c.soft, step)
      scene.stack(
        box(x + 22, top, width - 44, 624 - top),
        [
          {
            role: 'line',
            value: p.label,
            ink: p.detail ? c.brand : c.ink,
            px: p.detail ? 33 : 30,
            bold: !!p.detail,
            align,
            step,
          },
          { role: 'detail', value: p.detail, joiner: p.joiner, ink: c.ink, px: 24, gap: 19, align, step },
        ],
        0.38,
      )
    }
  } else {
    scene.paint(
      chalk ? box(72, height + 66, 1136, 2) : box(484, height + 65, 312, 3),
      chalk ? '#8CAEA4' : c.accent,
    )
    const top = height + 87
    rows(scene, box(72, top, 1136, 634 - top), lines, true)
  }
  scene.footer(chalk ? '#E3F3EF' : c.subtle)
}

import { em } from '../typography'
import { box, type Scene } from './scene'

/** All footer labels are data supplied by the author. The only automatic
 * footer text is the same editable page-number field as the classic decks. */
export function frame(scene: Scene, rail = true) {
  const { c, key, slide: s } = scene
  if (
    key === 'briefing' &&
    rail &&
    em(s.title) <= 32 &&
    em(s.kicker || '') <= 24 &&
    em(s.subtitle || '') < 63 &&
    em(s.source || '') <= 64
  ) {
    const action = s.layout === 'closing'
    const background = action ? c.field : c.ink
    const ink = action ? c.onField : '#FFFFFF'
    scene.paint(box(0, 0, 408, 720), background)
    scene.stack(
      box(47, 64, 318, 510),
      [
        { value: s.kicker, role: 'kicker', ink: action ? ink : c.field, px: 21, bold: true, max: 82 },
        { value: s.title, role: 'title', ink, px: 51, bold: true, gap: 26, max: 239 },
        { value: s.subtitle, role: 'subtitle', ink, px: 23, gap: 24, max: 166 },
      ],
      0.46,
    )
    scene.text(box(48, 582, 315, 104), {
      value: s.source,
      role: 'source',
      ink: action ? ink : '#DCE6E6',
      px: 16,
    })
    scene.text(box(1116, 650, 92, 47), {
      value: String(scene.page),
      ink: c.ink,
      folio: true,
      align: 'right',
      px: 18,
      bold: true,
    })
    return box(462, 50, 754, 579)
  }

  const centered = key === 'launch'
  const band = key === 'seminar' ? scene.paint(box(0, 0, 1280, 182), c.field) : undefined
  const x = key === 'briefing' ? 94 : 72
  const y = band ? 29 : 39
  const align = centered ? ('center' as const) : ('left' as const)
  const height = scene.stack(
    box(x, y, 1208 - x, 217),
    [
      {
        value: s.kicker,
        role: 'kicker',
        ink: band ? c.onField : c.accent,
        px: 19,
        bold: true,
        align,
        max: 55,
      },
      {
        value: s.title,
        role: 'title',
        ink: c.ink,
        px: key === 'journal' ? 51 : 50,
        bold: true,
        align,
        max: 123,
        gap: 8,
      },
      {
        value: s.subtitle,
        role: 'subtitle',
        ink: band ? c.onField : c.subtle,
        px: 25,
        align,
        max: 82,
        gap: 11,
      },
    ],
    0,
  )
  const bottom = y + height
  let top = Math.max(144, bottom + 32)
  if (key === 'journal') {
    if (!s.subtitle && s.layout !== 'table') scene.paint(box(72, bottom + 18, 1136, 2), c.brand)
    top = bottom + 46
  }
  if (key === 'briefing') scene.paint(box(64, y + 6, 8, Math.max(4, height - 8)), c.field)
  if (band) {
    band.h = bottom + 26
    top = band.h + 28
  }
  scene.footer()
  return box(72, top, 1136, 629 - top)
}

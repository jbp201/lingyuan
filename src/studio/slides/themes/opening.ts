import { box, type Scene, type TypeLine } from './scene'

const paper = '#FFFFFF'
function cover(scene: Scene) {
  const { slide: s, c, key } = scene
  const centered = 'center' as const
  const extra = !!(s.subtitle || s.body)
  if (key === 'journal') {
    // A monograph title and its explanatory line occupy separate fields.
    const edge = extra ? 452 : 720
    scene.paint(box(0, 0, 1280, edge), c.brand)
    scene.paint(box(0, edge - 7, 1280, 7), '#D79B6E')
    scene.stack(box(94, 44, 1092, extra ? 352 : 572), [
      { value: s.kicker, role: 'kicker', px: 26, bold: true, ink: '#F2DCC4', align: centered, max: 86 },
      { value: s.title, role: 'title', px: 86, bold: true, ink: paper, align: centered, gap: 35 },
    ])
    if (extra)
      scene.stack(box(97, 473, 1086, s.source ? 162 : 214), [
        { value: s.subtitle, role: 'subtitle', px: 36, bold: true, ink: c.ink, align: centered },
        { value: s.body, role: 'line', px: s.subtitle ? 26 : 35, ink: c.ink, align: centered, gap: 12 },
      ])
    scene.footer(extra ? c.subtle : paper, false)
    return
  }
  if (key === 'briefing') {
    const right = extra ? 843 : 1280
    scene.paint(box(0, 0, 1280, 720), c.ink)
    scene.paint(box(0, 0, right, 720), c.field)
    scene.text(box(70, 52, right - 140, 63), {
      value: s.kicker,
      role: 'kicker',
      px: 24,
      bold: true,
      ink: c.onField,
    })
    scene.stack(
      box(67, 139, right - 135, 453),
      [{ value: s.title, role: 'title', px: 91, bold: true, ink: c.onField }],
      0.52,
    )
    scene.text(box(72, 606, right - 149, 69), { value: s.source, role: 'source', px: 16, ink: c.onField })
    if (extra)
      scene.stack(box(896, 68, 325, 586), [
        { value: s.subtitle, role: 'subtitle', px: 37, bold: true, ink: paper },
        {
          value: s.body,
          role: 'line',
          px: s.subtitle ? 25 : 36,
          ink: s.subtitle ? '#E0E7E6' : paper,
          gap: 28,
        },
      ])
    return
  }
  if (key === 'launch') {
    const wash = scene.paint(box(0, 0, 1280, 720), '#08706A')
    wash.opacity = 0.24
    wash.fade = 0.045
    scene.stack(box(88, 58, 1104, 568), [
      { value: s.kicker, role: 'kicker', px: 24, bold: true, ink: c.accent, align: centered, max: 75 },
      { value: s.title, role: 'title', px: 105, bold: true, ink: c.brand, align: centered, gap: 33 },
      { value: s.subtitle, role: 'subtitle', px: 38, ink: c.ink, align: centered, gap: 32 },
      {
        value: s.body,
        role: 'line',
        px: s.subtitle ? 25 : 35,
        ink: s.subtitle ? c.subtle : c.ink,
        align: centered,
        gap: 15,
      },
    ])
    scene.footer(c.subtle, false)
    return
  }
  scene.paint(box(0, 0, 1280, 720), c.field)
  if (extra) scene.paint(box(0, 464, 1280, 256), c.brand)
  scene.stack(box(78, 50, 1108, extra ? 362 : 548), [
    { value: s.kicker, role: 'kicker', px: 25, bold: true, ink: c.onField, max: 76 },
    { value: s.title, role: 'title', px: 93, bold: true, ink: c.onField, gap: 26 },
  ])
  if (extra)
    scene.stack(box(82, 496, 1094, s.source ? 139 : 194), [
      { value: s.subtitle, role: 'subtitle', px: 36, bold: true, ink: paper },
      { value: s.body, role: 'line', px: s.subtitle ? 26 : 35, ink: paper, gap: 14 },
    ])
  scene.footer(extra ? '#E5F9ED' : c.onField, false)
}

/** A divider and a short closing share a single typographic focus. A closing
 * with several commitments uses the body layout instead. */
export function opening(scene: Scene) {
  const { slide: s, c, key } = scene
  if (s.layout === 'cover') return cover(scene)
  const journal = key === 'journal',
    briefing = key === 'briefing',
    launch = key === 'launch'
  const field = journal ? c.base : briefing ? c.ink : launch ? c.field : c.brand
  const pen = journal ? c.ink : launch ? c.onField : paper
  const accent = journal ? c.accent : briefing ? c.field : launch ? pen : c.field
  const align: TypeLine['align'] = journal || launch ? 'center' : 'left'
  scene.paint(box(0, 0, 1280, 720), field)
  if (briefing) scene.paint(box(0, 0, 34, 720), c.field)
  const left = briefing ? 112 : 90
  scene.stack(box(left, 60, 1280 - left - 90, 554), [
    { value: s.kicker, role: 'kicker', px: 24, bold: true, ink: accent, align, max: 82 },
    { value: s.title, role: 'title', px: 80, bold: true, ink: pen, align, gap: 28 },
    { value: s.subtitle, role: 'subtitle', px: 32, ink: pen, align, gap: 25 },
    {
      value: s.body,
      role: 'line',
      px: 29,
      ink: pen,
      align,
      gap: 18,
      step: s.layout === 'closing' ? 1 : undefined,
    },
  ])
  scene.footer(pen)
}

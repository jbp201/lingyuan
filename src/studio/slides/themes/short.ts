import { em, splitPoint } from '../typography'
import { box, type Scene } from './scene'
import { rows } from './prose'

/** A short, self-contained statement gives a sparse outline its own focal
 * point. The supporting points remain independent, editable paragraphs. */
export function shortStatement(scene: Scene, lines: string[]) {
  const { key, c, slide: s } = scene
  if (
    !s.subtitle ||
    s.kicker ||
    em(s.title) > 21 ||
    em(s.subtitle) > 34 ||
    lines.length < 2 ||
    lines.length > 4 ||
    lines.some((line) => em(line) > 25 || splitPoint(line).detail)
  )
    return false
  if (key === 'launch') {
    scene.stack(box(83, 61, 1114, 277), [
      { value: s.title, role: 'title', px: 50, ink: c.brand, bold: true, align: 'center' },
      { value: s.subtitle, role: 'subtitle', px: 56, ink: c.ink, align: 'center', gap: 31 },
    ])
    const each = 1136 / lines.length
    lines.forEach((line, i) => {
      const x = 72 + each * i
      if (i) scene.paint(box(x - 1, 384, 2, 158), c.soft, i + 1)
      scene.text(box(x + 12, 358, each - 24, 208), {
        role: 'line',
        value: line,
        ink: c.accent,
        px: 30,
        align: 'center',
        step: i + 1,
      })
    })
  } else if (key === 'briefing') {
    scene.paint(box(0, 0, 1280, 262), c.ink)
    scene.text(box(72, 50, 433, 162), { value: s.title, role: 'title', ink: '#FFFFFF', px: 47, bold: true })
    scene.text(box(574, 38, 620, 185), {
      value: s.subtitle,
      role: 'subtitle',
      ink: c.field,
      px: 45,
      bold: true,
    })
    rows(scene, box(72, 277, 1136, 350), lines, false)
  } else {
    const lesson = key === 'seminar'
    if (lesson) scene.paint(box(0, 0, 564, 720), c.field)
    else scene.paint(box(562, 104, 2, 488), c.soft)
    scene.stack(box(70, 74, 442, 493), [
      { value: s.title, role: 'title', ink: lesson ? c.onField : c.brand, px: 50, bold: true },
      { value: s.subtitle, role: 'subtitle', ink: lesson ? c.ink : c.accent, px: 36, gap: 41 },
    ])
    rows(scene, box(617, 92, 589, 482), lines, false)
  }
  scene.footer(key === 'seminar' ? c.ink : c.subtle)
  return true
}

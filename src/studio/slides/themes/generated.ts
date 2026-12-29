import type { Slide } from '../../model'
import { bodyLines } from '../format'
import { em, splitPoint } from '../typography'

/** Conversational outlines sometimes use a complete blank paragraph between
 * every short line. Distinguish a leading statement from its supporting
 * lines without inventing labels or changing an authored table/column break. */
export function organiseGenerated(s: Slide) {
  if (s.layout === 'cover' && !s.kicker) {
    const parts = s.title.match(/^([^｜|]{2,18})\s*[｜|]\s*(.{3,42})$/)
    const lines = bodyLines(s.body)
    const sign = lines.at(-1)
    if (
      parts &&
      sign &&
      lines.length >= 2 &&
      sign.startsWith(parts[1].trim()) &&
      em(sign) <= 28 &&
      /[·•]/.test(sign)
    ) {
      s.kicker = sign
      s.title = parts[2].trim()
      s.body = lines.slice(0, -1).join('\n')
    }
  }
  if (!['bullets', 'steps', 'closing', 'metrics'].includes(s.layout)) return
  const lines = bodyLines(s.body)
  if (
    (s.layout === 'bullets' || s.layout === 'closing') &&
    !s.subtitle &&
    lines.length >= 3 &&
    lines.length <= 5 &&
    /\n\s*\n/.test(s.body) &&
    lines.every((line) => em(line) <= 32 && !splitPoint(line).detail) &&
    em(lines[0]) >= 8 &&
    lines.slice(1).every((line) => em(line) <= em(lines[0]) + 5)
  ) {
    s.subtitle = lines.shift()
  }
  s.body = lines.join('\n')
}

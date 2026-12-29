import type { Piece } from '../typography'
import { collections, fontFace, hasDesign } from './catalog'

const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main'

/** Also expose the actual chart palette and East Asian type family in
 * Office's theme controls, so a newly inserted item belongs to the deck. */
export function officeTheme(doc: Document, id: string) {
  if (!hasDesign(id)) return
  const c = collections[id]
  const dark = id === 'launch'
  const slots: Record<string, string> = {
    dk1: dark ? c.base : c.ink,
    lt1: dark ? c.ink : c.base,
    dk2: dark ? c.soft : c.subtle,
    lt2: dark ? c.subtle : c.soft,
    accent1: c.series[0],
    accent2: c.series[1],
    accent3: c.series[2],
    accent4: c.series[3],
    accent5: { journal: '#C98B50', briefing: c.field, launch: '#F3927B', seminar: c.field }[id],
    accent6: { journal: '#467696', briefing: '#536E86', launch: '#D8EBEC', seminar: '#488979' }[id],
    hlink: c.brand,
    folHlink: c.accent,
  }
  const label = '灵元 · ' + c.label
  doc.documentElement.setAttribute('name', label)
  const scheme = doc.getElementsByTagNameNS(drawing, 'clrScheme')[0]
  if (scheme) {
    scheme.setAttribute('name', label)
    for (const child of Array.from(scheme.children)) {
      const color = slots[child.localName]
      if (!color) continue
      const next = doc.createElementNS(drawing, 'a:srgbClr')
      next.setAttribute('val', color.slice(1))
      child.replaceChildren(next)
    }
  }
  const families = doc.getElementsByTagNameNS(drawing, 'fontScheme')[0]
  if (!families) return
  families.setAttribute('name', label)
  for (const parent of Array.from(families.children)) {
    if (!['majorFont', 'minorFont'].includes(parent.localName)) continue
    for (const node of Array.from(parent.children)) {
      if (node.localName === 'ea' || node.localName === 'latin' || node.getAttribute('script') === 'Hans')
        node.setAttribute('typeface', fontFace(id))
    }
  }
}

/** For dark scenes Office must start new text in its light slot. Actual
 * exported runs retain their per-page colours and custom page themes. */
export function darkSceneMapping(doc: Document, id: string, items: Piece[]) {
  if (!hasDesign(id)) return
  let dark = false
  for (const part of items) {
    if (
      part.shape !== 'rect' ||
      part.x > 640 ||
      part.x + part.w < 640 ||
      part.y > 360 ||
      part.y + part.h < 360
    )
      continue
    const color = Number.parseInt(part.color.slice(1), 16)
    if (part.opacity !== undefined && part.opacity < 0.5) continue
    dark = (color >> 16) * 0.213 + ((color >> 8) & 255) * 0.715 + (color & 255) * 0.072 < 115
  }
  const override = doc.getElementsByTagNameNS(presentation, 'clrMapOvr')[0]
  if (!dark || !override) return
  const map = doc.createElementNS(drawing, 'a:overrideClrMapping')
  const slots: Record<string, string> = {
    bg1: 'dk1',
    tx1: 'lt1',
    bg2: 'dk2',
    tx2: 'lt2',
    hlink: 'hlink',
    folHlink: 'folHlink',
  }
  for (let i = 1; i <= 6; i++) slots['accent' + i] = 'accent' + i
  for (const [key, value] of Object.entries(slots)) map.setAttribute(key, value)
  override.replaceChildren(map)
}

import type { Motion } from './player'

// Compare real SVG layout and computed styles after a timeline seek.
// This intentionally says nothing about occlusion or individual pixels.
export type Trace = { seen: number; values: string[] }
const same = (n: number) => Math.round(n * 1000) / 1000
const hidden = 'defs,clipPath,mask,marker,pattern,symbol,filter'
const shapes = 'path,circle,ellipse,line,rect,polyline,polygon,use,text,tspan'
export function trace({ root, doc }: Motion): Trace | undefined {
  try {
    const nodes = root.querySelectorAll<SVGGraphicsElement>(shapes)
    const win = doc.defaultView
    const screen = root.getBoundingClientRect()
    const normal = root.getScreenCTM()?.inverse()
    if (!win || !normal || !screen.width || !screen.height || nodes.length > 1000) return
    const opacity = new Map<Element, number>()
    function alpha(el: Element, depth = 0): number {
      const known = opacity.get(el)
      if (known !== undefined) return known
      if (depth > 48) return 0
      const s = win!.getComputedStyle(el)
      const a =
        s.display === 'none'
          ? 0
          : Number(s.opacity) * (el.parentElement && el !== root ? alpha(el.parentElement, depth + 1) : 1)
      opacity.set(el, a)
      return a
    }
    let seen = 0
    const values = Array.from(nodes, (node) => {
      if (node.closest(hidden)) return ''
      const a = alpha(node)
      const s = win.getComputedStyle(node)
      if (a <= 0 || s.visibility !== 'visible') return ''
      const rect = node.getBoundingClientRect()
      if (
        (!rect.width && !rect.height) ||
        rect.right < screen.left ||
        rect.bottom < screen.top ||
        rect.top > screen.bottom ||
        rect.left > screen.right
      )
        return ''
      const m = node.getScreenCTM()
      if (!m) return ''
      const p = normal.multiply(m)
      const box = node.getBBox()
      const d = s.getPropertyValue('d')
      seen++

      const geometry = [p.a, p.b, p.c, p.d, p.e, p.f, box.x, box.y, box.width, box.height, a].map(same)
      return [
        ...geometry,
        s.fill,
        s.fillOpacity,
        s.stroke,
        s.strokeOpacity,
        s.strokeWidth,
        s.strokeDashoffset,
        s.strokeDasharray,
        d.length,
        d.slice(0, 220),
        s.getPropertyValue('rx'),
        s.getPropertyValue('ry'),
      ].join('|')
    })
    return { seen, values }
  } catch {
    return
  }
}

export function variation(frames: Array<Trace | undefined>) {
  const reference = frames[0]
  if (
    !reference ||
    frames.length < 2 ||
    frames.some((f) => !f || f.values.length !== reference.values.length)
  )
    return
  if (frames.every((f) => !f?.seen)) return
  let n = 0
  for (let i = 0; i < reference.values.length; i++) {
    if (frames.some((f) => f?.values[i] !== reference.values[i])) n++
  }
  return n
}

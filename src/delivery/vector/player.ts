import { svgNamespace } from '../vector-check'
// No scripts, navigation, requests, forms, external images or plug-ins. The
// outer page uses the timeline APIs on this isolated, non-interactive view.
export const blank =
  "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-src 'none'\"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style></head><body data-ly-drawing></body></html>"

export function controllable(root?: SVGSVGElement) {
  if (!root || typeof SVGSVGElement === 'undefined') return false
  if (
    !root.hasAttribute('viewBox') &&
    !['width', 'height'].every((k) => /^\d+(?:\.\d+)?(?:px)?$/u.test(root.getAttribute(k) ?? ''))
  )
    return false
  const elements = root.querySelectorAll('*')
  if (elements.length > 6000) return false
  for (const el of [root, ...elements]) {
    if (
      el.namespaceURI !== svgNamespace ||
      /^(?:script|foreignObject|a|iframe|object|image|feImage|audio|video|handler|discard)$/iu.test(
        el.localName,
      )
    )
      return false
    if (el.localName === 'style' && /@import|@font-face|url\(\s*['"]?[^#'"\s]/iu.test(el.textContent || ''))
      return false
    for (const attr of el.attributes) {
      if (/^on|^(?:base|tabindex|accesskey|autofocus)$/iu.test(attr.localName)) return false
      if (attr.localName === 'href' && !/^#[^\s]+$/u.test(attr.value)) return false
      if (attr.localName === 'attributeName' && /href|^on|base|style|tabindex|accesskey/iu.test(attr.value))
        return false
    }
  }
  return true
}

export type Motion = { root: SVGSVGElement; doc: Document; held: WeakSet<Animation>; tracks: Animation[] }
export function pictureRatio(root: SVGSVGElement | undefined) {
  if (!root) return 1.5
  const box = root.viewBox?.baseVal
  if (box?.width > 0 && box.height > 0) return box.width / box.height
  const width = parseFloat(root.getAttribute('width') ?? '')
  const height = parseFloat(root.getAttribute('height') ?? '')
  return Number.isFinite(width / height) && width > 0 && height > 0 ? width / height : 1.5
}

export function createPlayer(frame: HTMLIFrameElement, source: SVGSVGElement): Motion | undefined {
  const doc = frame.contentDocument
  if (
    !doc?.body?.hasAttribute('data-ly-drawing') ||
    frame.sandbox.length !== 1 ||
    !frame.sandbox.contains('allow-same-origin') ||
    !controllable(source)
  )
    return
  const root = doc.importNode(source, true)
  if (!root.hasAttribute('viewBox'))
    root.setAttribute(
      'viewBox',
      '0 0 ' + parseFloat(root.getAttribute('width')!) + ' ' + parseFloat(root.getAttribute('height')!),
    )
  for (const [key, value] of [
    ['width', '100%'],
    ['height', '100%'],
    ['display', 'block'],
    ['overflow', 'hidden'],
  ])
    root.style.setProperty(key, value, 'important')
  doc.body.replaceChildren(root)
  root.getBoundingClientRect()
  // Finite CSS animations without a fill mode disappear from getAnimations()
  // after finishing. Keep their original objects for a later rewind or seek.
  const tracks = doc.getAnimations()
  const held = new WeakSet(tracks.filter((a) => a.playState === 'paused'))
  return { root, doc, held, tracks }
}

export function setPlayback(motion: Motion, play: boolean, seek?: number) {
  const { root, doc, held } = motion
  if (!play) root.pauseAnimations()
  if (seek !== undefined) root.setCurrentTime(seek)
  for (const a of new Set([...motion.tracks, ...doc.getAnimations()])) {
    if (held.has(a)) continue
    if (!play) a.pause()
    if (seek !== undefined) a.currentTime = seek * 1000
    if (play && a.playState === 'paused') {
      const end = a.effect?.getComputedTiming().endTime
      if (typeof end !== 'number' || typeof a.currentTime !== 'number' || a.currentTime < end) a.play()
    }
  }
  if (play) root.unpauseAnimations()
  return Math.max(0, root.getCurrentTime())
}

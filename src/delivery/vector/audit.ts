import { clock } from './time'

export type Spot = { line: number; from: number; to: number }
export type Finding = {
  type: 'repeat' | 'missing' | 'time' | 'event' | 'position'
  label: string
  note: string
  spot?: Spot
}
export type Review = { items: Finding[]; total: number; tracks: number; limited: boolean }

// Align by document order and qualified name, not substring search. Skip
// comments, processing instructions, CDATA and quoted angle brackets.
// Use the supplied source, even when the display copy has XML repairs.
function locations(text: string, nodes: Element[]) {
  const tags =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/[^>]*>|<([^\s<>/]+)(?:[^<>"']|"[^"]*"|'[^']*')*>/gu
  const byNode = new Map<Element, Spot & { end: number }>()
  let line = 1,
    last = 0,
    i = 0
  for (const m of text.matchAll(tags)) {
    if (!m[1]) continue
    const node = nodes[i++]
    if (!node || node.nodeName !== m[1]) return
    const from = m.index!
    for (let p = last; p < from; p++) {
      if (text[p] === '\n' || (text[p] === '\r' && text[p + 1] !== '\n')) line++
    }
    last = from
    byNode.set(node, { line, from, to: from + m[1].length + 1, end: from + m[0].length })
  }
  return nodes.length === i ? byNode : undefined
}
function focus(text: string, tag: (Spot & { end: number }) | undefined, attribute: string) {
  if (!tag) return
  const attrs = text.slice(tag.to, tag.end)
  for (const m of attrs.matchAll(/(?:^|\s)([^\s"'=<>/]+)\s*=\s*(?:"[^"]*"|'[^']*')/gu)) {
    if (m[1] !== attribute) continue
    const offset = m.index! + m[0].indexOf(m[1])
    const from = tag.to + offset
    const line = tag.line + (attrs.slice(0, offset).match(/\r\n?|\n/g)?.length ?? 0)
    return { line, from, to: m[0].length <= 128 ? tag.to + m.index! + m[0].length : from + m[1].length }
  }
  return { line: tag.line, from: tag.from, to: tag.to }
}
const idText = (id: string) => (id.length <= 58 && !/[\p{C}]/u.test(id) ? ' #' + id : '')
const timing = /^(?:animate|animateTransform|animateMotion|animateColor|set)$/u
const paints = /^(?:fill|stroke|filter|clip-path|mask|marker|marker-start|marker-mid|marker-end|style)$/u
const depends =
  /^(?:use|mpath|textPath|linearGradient|radialGradient|pattern|filter|animate|animateTransform|animateMotion|set)$/u

// A replacing scale on the same group as a translation scales about the
// coordinate origin. Point to the scale without rewriting the author's SVG.
function dropsTranslation(node: Element) {
  if (
    node.localName !== 'animateTransform' ||
    node.getAttribute('attributeName')?.trim() !== 'transform' ||
    node.getAttribute('type')?.trim() !== 'scale' ||
    node.getAttribute('additive')?.trim() === 'sum' ||
    node.hasAttribute('href') ||
    node.hasAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
    !(node.hasAttribute('values') || node.hasAttribute('from'))
  )
    return false
  const transform = node.parentElement?.getAttribute('transform')?.trim()
  const translation = transform?.match(/^translate\s*\(([^()]+)\)$/u)
  if (!translation) return false
  const offsets = translation[1]
    .trim()
    .split(/[\s,]+/u)
    .map(Number)
  return offsets.length <= 2 && offsets.every(Number.isFinite) && offsets.some((n) => n !== 0)
}

export function inspect(root: SVGSVGElement, text: string): Review {
  const out: Review = { items: [], total: 0, tracks: 0, limited: false }
  const nodes = [root, ...root.querySelectorAll('*')]
  if (nodes.length > 6000) {
    out.limited = true
    return out
  }
  const spots = locations(text, nodes)
  const ids = new Set<string>()
  function add(node: Element, type: Finding['type'], label: string, note: string, attribute?: string) {
    out.total++
    if (out.items.length < 16) {
      const name =
        attribute ??
        (type === 'repeat'
          ? 'id'
          : type === 'time'
            ? 'dur'
            : type === 'event'
              ? 'begin'
              : node.hasAttribute('href')
                ? 'href'
                : 'xlink:href')
      out.items.push({ type, label, note, spot: focus(text, spots?.get(node), name) })
    }
  }
  for (const node of nodes) {
    const id = node.getAttribute('id')
    if (!id) continue
    if (ids.has(id))
      add(node, 'repeat', '重复标识' + idText(id), '给同名元素分配不同的 id，并检查各处引用指向。')
    ids.add(id)
  }
  for (const node of nodes) {
    if (node.namespaceURI !== root.namespaceURI) continue
    const name = node.localName
    const seen = new Set<string>()
    function check(id: string, attribute?: string) {
      if (!id || id.includes('\\') || seen.has(id)) return
      seen.add(id)
      let decoded = id
      try {
        decoded = decodeURIComponent(id)
      } catch {
        return
      }
      if (!ids.has(id) && !ids.has(decoded))
        add(
          node,
          'missing',
          name + ' 未找到目标' + idText(id),
          '核对本地片段名、大小写和目标元素是否存在。',
          attribute,
        )
    }
    if (depends.test(name)) {
      const href = (
        node.getAttribute('href') ?? node.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
      )?.trim()
      if (name === 'use' && (!href || href === '#') && !node.querySelector('[attributeName="href"]'))
        add(node, 'missing', 'use 没有目标', '指定有效的 href 或 xlink:href。')
      else if (href?.startsWith('#')) check(href.slice(1))
    }

    for (const attr of node.attributes) {
      if (!paints.test(attr.localName) || attr.namespaceURI) continue
      const value = attr.value
      if (attr.localName === 'style' && /\/\*|--|content\s*:/iu.test(value)) continue
      for (const m of value.matchAll(/\burl\(\s*(['"]?)#([^'"\s()]+)\1\s*\)/giu)) check(m[2], attr.name)
    }
    if (timing.test(name)) {
      out.tracks++
      if (dropsTranslation(node))
        add(
          node,
          'position',
          '缩放可能让图形跳回原点',
          '缩放会替换这组图形的平移。要保留位置，把平移放到外层，或在缩放动画上加 additive="sum"。',
          'type',
        )
      if (name !== 'set' && clock(node.getAttribute('dur')) === 0)
        add(node, 'time', name + ' 的时长为零', '若需要连续过渡，请给 dur 设置正时长。')
      const starts = node
        .getAttribute('begin')
        ?.split(';')
        .map((s) => s.trim())
      if (
        starts?.length &&
        starts.every((s) =>
          /^(?:indefinite|(?:[\w.-]+\.)?(?:click|dblclick|mousedown|mouseup|mouseover|mouseout|pointerdown|focusin|touchstart))$/.test(
            s,
          ),
        )
      )
        add(
          node,
          'event',
          name + ' 等待触发',
          '隔离预览不触发点击或脚本。若需自动播放，可增加明确的开始时间。',
        )
    }
  }
  return out
}

export function advice(review: Review) {
  const kinds = Array.from(new Set(review.items.map((i) => i.type)))
  const titles = {
    missing: '本地引用可能缺失',
    repeat: '有重复 id',
    event: '部分动画等待事件',
    time: '部分过渡时长为零',
    position: '缩放可能改变图形位置',
  }
  return kinds.length
    ? '本机检查提示' + kinds.map((k) => titles[k]).join('、') + '，可在预览中点「检查」核对。'
    : ''
}

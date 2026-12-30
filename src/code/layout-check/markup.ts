import { htmlLanguage } from '@codemirror/lang-html'
import { maxElements, type Projection, type Block } from './contract'

type Node = ReturnType<typeof htmlLanguage.parser.parse>['topNode']

// Only structural, text and accessibility attributes. A URL is never a
// layout attribute. Only a direct local stylesheet may ask the host for text.
const tags = new Set(
  (
    'a abbr address article aside b bdi bdo blockquote br button caption cite code col colgroup ' +
    'dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 ' +
    'header hgroup hr i img input ins kbd label legend li main mark menu meter nav ol optgroup option ' +
    'output p picture pre progress q rp rt ruby s samp search section select small span strong sub summary ' +
    'sup table tbody td textarea tfoot th thead time tr u ul var wbr svg'
  ).split(' '),
)
const omit = new Set(
  (
    'noscript template meta base title iframe object embed frame frameset applet ' +
    'portal audio video canvas source track math map area param noembed noframes xmp plaintext'
  ).split(' '),
)
const attrs = new Set(
  (
    'id class style lang dir hidden inert title role aria-label aria-labelledby aria-hidden aria-expanded ' +
    'for alt colspan rowspan width height size rows cols start reversed disabled readonly checked selected ' +
    'required multiple open data-state data-active data-open'
  ).split(' '),
)
const fieldTypes = new Set(
  'button checkbox color date datetime-local email file hidden image month number password radio range reset search submit tel text time url week'.split(
    ' ',
  ),
)
const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ensp: '\u2002',
  emsp: '\u2003',
  copy: '©',
  hellip: '…',
  mdash: '—',
}

export function projectHTML(text: string): Projection {
  const out: Projection = {
    html: [],
    body: [],
    children: [],
    styles: [],
    positions: [],
    scripts: 0,
    media: 0,
    partial: false,
    content: false,
  }
  let visited = 0,
    props = 0
  const tooMuch = () => Error('结构过多')
  const lines = [0]
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines.push(i + 1)
  function location(from: number, tag: string) {
    let lo = 0,
      hi = lines.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (lines[mid] <= from) lo = mid
      else hi = mid
    }
    return { tag, line: lo + 1, column: from - lines[lo] + 1, length: tag.length }
  }
  function decode(raw: string) {
    return raw.replace(/&(#(?:x[a-f0-9]{1,6}|\d{1,7})|[a-z]{2,24});/gi, (all, key: string) => {
      if (key[0] === '#') {
        const point = key[1]?.toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1))
        if (point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff))
          return String.fromCodePoint(point)
      } else if (Object.hasOwn(entities, key)) return entities[key]
      out.partial = true
      return all
    })
  }
  function attributes(open: Node, tag: string) {
    const map = new Map<string, string>()
    for (const item of open.getChildren('Attribute')) {
      if (++props > 18000) throw tooMuch()
      const name = item.getChild('AttributeName')
      if (!name) continue
      const key = text.slice(name.from, name.to).toLowerCase()
      if (
        !attrs.has(key) &&
        !(tag === 'link' && ['rel', 'href', 'media'].includes(key)) &&
        !(tag === 'style' && ['media', 'type'].includes(key)) &&
        !(tag === 'input' && ['type', 'value'].includes(key))
      )
        continue
      const value = item.getChild('AttributeValue') ?? item.getChild('UnquotedAttributeValue')
      const raw = value ? text.slice(value.from, value.to).replace(/^["']|["']$/g, '') : ''
      if (map.has(key)) {
        out.partial = true
        continue
      }
      // Inputs are never populated with a saved form value. Only a boolean
      // stand-in for the label of input[type=button|submit|reset] can survive.
      map.set(key, key === 'value' ? (raw.trim() ? '名称' : '') : decode(raw))
    }
    if (tag === 'input') {
      const type = map.get('type')?.toLowerCase() ?? 'text'
      if (map.has('type')) map.set('type', fieldTypes.has(type) && type !== 'password' ? type : 'text')
      if (!['button', 'submit', 'reset'].includes(type)) map.delete('value')
    }
    return map
  }
  function collect(node: Node, parent: (Block | string)[], depth: number, inHead = false) {
    if (depth > 70 || ++visited > 16000) throw tooMuch()
    if (node.type.isError) {
      out.partial = true
      return
    }
    if (node.name === 'Text' || node.name === 'CharacterReference' || node.name === 'EntityReference') {
      if (inHead) return
      const raw = text.slice(node.from, node.to)
      const value = node.name === 'Text' ? raw : decode(raw)
      if (value.trim()) out.content = true
      parent.push(value)
      return
    }
    if (node.name !== 'Element') return
    const open = node.getChild('OpenTag') ?? node.getChild('SelfClosingTag')
    const token = open?.getChild('TagName')
    if (!open || !token) {
      out.partial = true
      return
    }
    const tag = text.slice(token.from, token.to).toLowerCase()
    if (tag === 'script') {
      out.scripts++
      return
    }
    if (omit.has(tag)) {
      if (tag === 'base') out.partial = true
      if (['iframe', 'object', 'embed', 'canvas', 'audio', 'video', 'math', 'frame'].includes(tag))
        out.media++
      return
    }
    const map = attributes(open, tag)
    if (tag === 'link' || tag === 'style') {
      if (map.has('disabled')) return
      if (tag === 'link' && map.get('rel')?.trim().toLowerCase() !== 'stylesheet') return
      if (tag === 'style' && map.get('type') && map.get('type')?.toLowerCase() !== 'text/css') return
      if (out.styles.length >= 96) throw tooMuch()
      const media = map.get('media')
      if (tag === 'link') out.styles.push({ href: map.get('href') ?? '', media })
      else
        out.styles.push({
          text: text.slice(open.to, node.getChild('CloseTag')?.from ?? node.to),
          media,
          from: open.to,
        })
      return
    }
    const children = (target: (Block | string)[], head: boolean) => {
      for (let child = node.firstChild; child; child = child.nextSibling)
        if (!['OpenTag', 'SelfClosingTag', 'CloseTag'].includes(child.name))
          collect(child, target, depth + 1, head)
    }
    if (tag === 'html' || tag === 'head' || tag === 'body') {
      if (tag !== 'head') out[tag] = [...map]
      children(parent, tag === 'head')
      return
    }
    if (inHead) {
      out.partial = true
      return
    }
    if (out.positions.length >= maxElements) throw tooMuch()
    if (['img', 'svg', 'picture'].includes(tag)) out.media++
    if (
      ['img', 'svg', 'button', 'textarea', 'input', 'select'].includes(tag) &&
      map.get('type') !== 'hidden'
    )
      out.content = true
    // Preserve wrappers for custom elements but never instantiate them.
    const display = tags.has(tag) ? tag : 'span'
    if (display !== tag) out.partial = true
    const index = out.positions.push(location(token.from, tag === display ? tag : 'element')) - 1
    if (map.has('style')) {
      for (const item of open.getChildren('Attribute')) {
        const name = item.getChild('AttributeName')
        if (!name || text.slice(name.from, name.to).toLowerCase() !== 'style') continue
        const value = item.getChild('AttributeValue') ?? item.getChild('UnquotedAttributeValue')
        if (value) {
          const quoted = /["']/.test(text[value.from])
          const from = value.from + Number(quoted),
            to = value.to - Number(quoted)
          // Entity expansion can change offsets. Only literal ranges are safe
          // to highlight in the original HTML source.
          if (text.slice(from, to) === map.get('style')) out.positions[index].inline = [from, to]
        }
        break
      }
    }
    const entry: Block = { tag: display, index, attrs: [...map], children: [] }
    if (tag === 'input') entry.attrs.sort((a, b) => Number(b[0] === 'type') - Number(a[0] === 'type'))
    parent.push(entry)
    if (tag === 'svg') {
      // Preserve a static icon's title for the enclosing button check. Omit
      // vector geometry, references, animation and every SVG child otherwise.
      const hasTitle = node.getChildren('Element').some((child) => {
        const start = child.getChild('OpenTag'),
          key = start?.getChild('TagName')
        return (
          start &&
          key &&
          text.slice(key.from, key.to).toLowerCase() === 'title' &&
          text.slice(start.to, child.getChild('CloseTag')?.from ?? child.to).trim()
        )
      })
      if (hasTitle) entry.children.push('图标')
    } else if (tag !== 'textarea') children(entry.children, false)
  }
  const root = htmlLanguage.parser.parse(text).topNode
  for (let node = root.firstChild; node; node = node.nextSibling) collect(node, out.children, 0)
  return out
}

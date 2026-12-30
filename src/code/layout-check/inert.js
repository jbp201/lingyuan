// Fixed app-owned code running in the preview's opaque frame. It receives one
// structured layout, not an HTML string, selectors to inspect or a command API.
function inertLayout(token, scanPreview) {
  const policy = document.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content =
    "default-src 'none'; script-src 'none'; worker-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; img-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; style-src 'unsafe-inline'"
  document.head.append(policy)
  const channel = new MessageChannel()
  const port = channel.port1
  const allowed = new Set(
    (
      'display visibility position top bottom left right float clear direction box-sizing aspect-ratio ' +
      'overflow-x overflow-y overflow-wrap overflow-clip-margin scrollbar-gutter ' +
      'width min-width max-width height min-height max-height inline-size min-inline-size max-inline-size ' +
      'block-size min-block-size max-block-size border-spacing border-collapse table-layout vertical-align ' +
      'font-size font-family font-weight font-style font-stretch font-kerning line-height letter-spacing ' +
      'word-spacing white-space white-space-collapse text-wrap text-wrap-mode text-wrap-style ' +
      'word-break line-break hyphens tab-size text-align text-indent text-transform text-orientation ' +
      'writing-mode transform transform-origin translate scale rotate object-fit list-style-position ' +
      'flex-basis flex-direction flex-grow flex-shrink flex-wrap order justify-items justify-self justify-content ' +
      'align-items align-content align-self gap row-gap column-gap column-count column-width column-fill ' +
      'grid-template-rows grid-template-columns grid-template-areas grid-auto-rows grid-auto-columns grid-auto-flow ' +
      'grid-column-start grid-column-end grid-row-start grid-row-end contain container-type container-name'
    ).split(' '),
  )
  const sides =
    /^(?:(?:margin|padding|inset)-(?:top|right|bottom|left|(?:inline|block)-(?:start|end))|border-(?:top|right|bottom|left|(?:inline|block)-(?:start|end))-(?:width|style))$/
  const attributes = new Set(
    (
      'id class style lang dir hidden inert title role aria-label aria-labelledby aria-hidden aria-expanded ' +
      'for alt colspan rowspan width height size rows cols start reversed disabled readonly checked selected ' +
      'required multiple open data-state data-active data-open type value'
    ).split(' '),
  )
  let partial = false,
    rules = 0,
    declarations = 0
  function style(input, output) {
    for (let i = 0; i < input.length; i++) {
      if (++declarations > 16000) throw Error()
      const name = input.item(i)
      if (!allowed.has(name) && !sides.test(name) && !/^--[\p{L}\p{N}_-]{1,80}$/u.test(name)) continue
      const value = input.getPropertyValue(name)
      if (
        value.length > 1200 ||
        /\\|url\s*\(|image-set\s*\(|paint\s*\(|attr\s*\(|expression\s*\(|repeat\s*\(\s*\d{4,}|[{}@]/i.test(
          value,
        )
      ) {
        partial = true
        continue
      }
      output.setProperty(name, value, input.getPropertyPriority(name))
    }
  }
  function media(condition) {
    if (!condition) return true
    if (condition.length > 500) {
      partial = true
      return false
    }
    return matchMedia(condition).matches
  }
  // Parse into detached, never-adopted sheets (constructable stylesheets do
  // not load @import). Only accepted geometric declarations reach the page.
  function styles(list, out, depth) {
    if (depth > 10) {
      partial = true
      return
    }
    for (const rule of list) {
      if (++rules > 1600) throw Error()
      if (rule instanceof CSSMediaRule) {
        if (media(rule.conditionText)) styles(rule.cssRules, out, depth + 1)
      } else if (rule instanceof CSSSupportsRule) {
        if (CSS.supports(rule.conditionText)) styles(rule.cssRules, out, depth + 1)
      } else if (rule instanceof CSSStyleRule) {
        const name = rule.selectorText
        if (rule.cssRules?.length) partial = true
        if (!name || name.length > 360 || /:has\s*\(|[{}@]|\\|url\s*\(/i.test(name)) {
          partial = true
          continue
        }
        let target
        try {
          const at = out.insertRule(name + '{}', out.cssRules.length)
          target = out.cssRules[at].style
        } catch {
          partial = true
          continue
        }
        style(rule.style, target)
      } else if (rule.constructor.name === 'CSSLayerBlockRule') {
        partial = true
        styles(rule.cssRules, out, depth + 1)
      } else if (!(rule instanceof CSSKeyframesRule)) partial = true
    }
  }
  function props(element, entries) {
    for (const [name, value] of entries) {
      if (!attributes.has(name)) continue
      if (name === 'style') {
        const source = document.createElement('span').style
        source.cssText = value
        style(source, element.style)
      } else if (name === 'value') {
        if (element.localName === 'input' && ['button', 'submit', 'reset'].includes(element.type))
          element.setAttribute(name, value)
      } else if (name === 'type') {
        if (element.localName === 'input') element.setAttribute(name, value)
      } else element.setAttribute(name, value)
    }
  }
  const ids = new WeakMap()
  const svg = 'http://www.w3.org/2000/svg'
  const containers = new Set(
    (
      'a abbr address article aside b bdi bdo blockquote br button caption cite code col colgroup ' +
      'dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 ' +
      'header hgroup hr i img input ins kbd label legend li main mark menu meter nav ol optgroup option ' +
      'output p picture pre progress q rp rt ruby s samp search section select small span strong sub summary ' +
      'sup table tbody td textarea tfoot th thead time tr u ul var wbr svg'
    ).split(' '),
  )
  function append(parent, children) {
    for (const item of children) {
      if (typeof item === 'string') {
        Node.prototype.appendChild.call(parent, document.createTextNode(item))
        continue
      }
      if (!containers.has(item.tag)) throw Error()
      const node =
        item.tag === 'svg' ? document.createElementNS(svg, 'svg') : document.createElement(item.tag)
      ids.set(node, String(item.index))
      if (item.tag === 'input' || item.tag === 'form') node.setAttribute('autocomplete', 'off')
      props(node, item.attrs)
      if (item.tag === 'svg') {
        if (item.children.length) {
          const title = document.createElementNS(svg, 'title')
          title.textContent = '图标'
          node.append(title)
        }
      } else append(node, item.children)
      Node.prototype.appendChild.call(parent, node)
    }
  }
  function measure(page) {
    const sheet = new CSSStyleSheet()
    if (typeof sheet.replaceSync !== 'function' || !('adoptedStyleSheets' in document)) throw Error()
    for (const entry of page.styles) {
      if (!media(entry.media)) continue
      if (/@import\b/i.test(entry.text)) partial = true
      const raw = new CSSStyleSheet()
      raw.replaceSync(entry.text)
      styles(raw.cssRules, sheet, 0)
    }
    document.adoptedStyleSheets = [sheet]
    props(document.documentElement, page.html)
    props(document.body, page.body)
    document.body.replaceChildren()
    // Assemble once while detached, with no form values, links, navigation,
    // event handlers, external resources or user-defined element constructors.
    const content = document.createDocumentFragment()
    append(content, page.children)
    document.body.append(content)
    let sequence = 0
    const report = scanPreview((element) => ({
      tag: element.localName,
      node: ++sequence,
      id: ids.get(element),
      classes: [],
    }))
    return { kind: 'findings', report, partial }
  }
  port.onmessage = ({ data }) => {
    port.onmessage = null
    try {
      port.postMessage(measure(data))
    } catch {
      port.postMessage({ kind: 'failed' })
    } finally {
      port.close()
    }
  }
  parent.postMessage({ kind: 'lingyuan:layout-ready', token }, '*', [channel.port2])
}

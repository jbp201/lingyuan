// Loaded as text through the existing local script path. Runs entirely in
// the opaque frame before project scripts. Keep the port private. Never send
// HTML, text nodes, form values, resource URLs, files or executable requests.
function observePreview(token, styleKeys) {
  const boot = document.currentScript
  boot.addEventListener('load', () => boot.remove(), { once: true })
  const channel = new MessageChannel()
  const port = channel.port1
  const send = port.postMessage.bind(port)
  const clip = (value, limit = 100) => String(value || '').slice(0, limit)
  const tag = (element) => clip(element.localName, 80).toLowerCase()
  const parentOf = (element) => element.parentElement || element.getRootNode().host
  const box = (element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  }
  const originals = new WeakMap()
  const counts = new Map()
  const tree = document.createTreeWalker(document, NodeFilter.SHOW_ELEMENT)
  let indexed = 0
  for (let element; (element = tree.nextNode()) && ++indexed <= 12000;) {
    const name = tag(element)
    if (['script', 'meta', 'base', 'style', 'link'].includes(name)) continue
    const order = counts.get(name) || 0
    originals.set(element, {
      tag: name,
      order,
      id: clip(element.id),
      inline: element.getAttribute('style'),
    })
    counts.set(name, order + 1)
  }
  const reference = (element) => {
    const current = {
      tag: tag(element),
      id: clip(element.id),
      classes: Array.from(element.classList)
        .slice(0, 5)
        .map((name) => clip(name)),
    }
    // The same id or class on a replacement node does not prove identity.
    // Only an object that existed before scripts ran gets a direct location.
    if (indexed > 12000) return current
    let node = element
    for (let i = 0; node && i < 100; i++) {
      const entry = originals.get(node)
      if (entry) {
        current.origin = {
          tag: entry.tag,
          order: entry.order,
          id: entry.id,
          count: counts.get(entry.tag),
          direct: node === element,
        }
        break
      }
      node = parentOf(node)
    }
    return current
  }

  // Keep original CSSOM identities. Changed/inserted rules can be described,
  // but cannot be assumed to have a matching source location.
  const styles = new WeakMap()
  const owners = document.querySelectorAll('style')
  let budget = 12000
  function rulesFor(sheet, active, visit, depth = 0) {
    if (!sheet || depth > 24 || budget <= 0) return
    try {
      if (
        active &&
        (sheet.disabled || (sheet.media?.mediaText && !matchMedia(sheet.media.mediaText).matches))
      )
        return
      for (const rule of sheet.cssRules) {
        if (--budget < 0) break
        if (rule instanceof CSSStyleRule) {
          visit(rule)
          // Nested selectors need their parent's matching context.
          if (active) continue
        }
        if (!rule.cssRules || rule instanceof CSSKeyframesRule) continue
        if (active) {
          if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue
          if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue
          if (!['CSSSupportsRule', 'CSSMediaRule', 'CSSLayerBlockRule'].includes(rule.constructor.name))
            continue
        }
        rulesFor(rule, active, visit, depth + 1)
      }
    } catch {
      /* A stylesheet can be unavailable. */
    }
  }
  if (owners.length <= 800) {
    for (let owner = 0; owner < owners.length && budget > 0; owner++) {
      const records = []
      rulesFor(owners[owner].sheet, false, (rule) => records.push(rule))
      records.forEach((rule, order) =>
        styles.set(rule, {
          selector: rule.selectorText,
          declarations: rule.style.cssText,
          owner,
          order,
          count: records.length,
        }),
      )
    }
  }
  const limitedStyles = budget <= 0 || owners.length > 800
  function matching(element) {
    const rules = []
    let limited = limitedStyles
    budget = 12000
    const match = (rule) => {
      const selector = rule.selectorText
      if (selector.length > 260 || rule.cssRules?.length) limited = true
      if (selector.length > 260) return
      try {
        if (!element.matches(selector)) return
      } catch {
        return
      }
      const entry = styles.get(rule)
      const changed = !entry || entry.selector !== selector || entry.declarations !== rule.style.cssText
      if (rules.length === 32) {
        rules.shift()
        limited = true
      }
      rules.push({
        selector,
        owner: entry?.owner ?? -1,
        order: entry?.order ?? -1,
        owners: Math.min(owners.length, 800),
        count: entry?.count ?? 0,
        changed,
      })
    }
    let index = 0
    for (const sheet of document.styleSheets) {
      if (++index > 800 || budget <= 0) {
        limited = true
        break
      }
      rulesFor(sheet, true, match)
    }
    return { rules: rules.reverse(), limited: limited || budget <= 0 }
  }

  // Remember the order of the bootstrap's own local blob loads. Unknown
  // scripts and asynchronous rejections never supply a host filename.
  const sources = new Map()
  const imports = new MutationObserver((changes) => {
    for (const change of changes)
      for (const node of change.addedNodes) {
        if (
          node instanceof HTMLScriptElement &&
          node.src.startsWith('blob:') &&
          node.onload &&
          node.onload === node.onerror &&
          sources.size < 1000
        )
          sources.set(node.src, sources.size)
      }
  })
  imports.observe(document.body, { childList: true })
  let errors = 0
  function runtime(value, script = -1, line = 0, column = 0) {
    if (errors++ >= 40) return
    send({ kind: 'runtime', error: { text: clip(value, 1000), script, line, column } })
  }
  addEventListener(
    'error',
    (e) => {
      if (e.message) runtime(e.message, sources.get(e.filename) ?? -1, e.lineno, e.colno)
    },
    true,
  )
  addEventListener('unhandledrejection', (e) => runtime(e.reason))

  // Only the local pass reads label text. Return booleans through issue
  // codes and opaque ids that expire as soon as a fresh scan starts.
  const nonblank = (value) => !!value?.trim()
  function ariaName(element) {
    if (nonblank(element.getAttribute('aria-label'))) return true
    const labels = element.getAttribute('aria-labelledby')
    return !!labels
      ?.split(/\s+/)
      .slice(0, 20)
      .some((id) => nonblank(document.getElementById(id)?.textContent))
  }
  function named(element) {
    if (ariaName(element) || nonblank(element.getAttribute('title'))) return true
    if (element.labels && Array.from(element.labels).some((label) => nonblank(label.innerText))) return true
    if (tag(element) === 'input') {
      if (element.type === 'image') return nonblank(element.getAttribute('alt'))
      if (['reset', 'submit'].includes(element.type) && !element.hasAttribute('value')) return true
      return ['button', 'reset', 'submit'].includes(element.type) && nonblank(element.getAttribute('value'))
    }
    if (element.matches('select,textarea')) return false
    return (
      nonblank(element.innerText) ||
      nonblank(element.querySelector('svg title')?.textContent) ||
      Array.from(element.querySelectorAll('img[alt]')).some((img) => nonblank(img.getAttribute('alt')))
    )
  }
  const nodes = new Map()
  let issueId = 0
  function scan() {
    const layout = document.documentElement.clientWidth
    const scrollWidth = document.documentElement.scrollWidth
    const overflow = scrollWidth > layout + 1
    // TreeWalker visits parents before children. Carry the outer bounds
    // forward once, so one wide wrapper doesn't flag all its descendants.
    const bounds = new WeakMap()
    const root = { left: 0, right: layout, clips: false }
    const items = []
    nodes.clear()
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
    let visited = 0,
      total = 0,
      textBudget = 300,
      childBudget = 5000
    function add(element, code, width = 0, textOverflow = false) {
      total++
      if (items.length >= 80) return
      const node = ++issueId
      nodes.set(node, element)
      items.push({ ...reference(element), node, code, width: Math.round(width), textOverflow })
    }
    // A preformatted line can stick out of an otherwise correctly sized
    // block. Measure direct text boxes without serializing their contents.
    function checkText(element, parent) {
      if (element.scrollWidth <= element.clientWidth + 1 || textBudget < 0 || childBudget < 0) return
      const range = document.createRange()
      for (let node = element.firstChild; node; node = node.nextSibling) {
        if (--childBudget < 0) return
        if (node.nodeType !== Node.TEXT_NODE) continue
        if (--textBudget < 0) return
        range.selectNodeContents(node)
        const rect = range.getBoundingClientRect()
        if (
          rect.width > 1 &&
          (rect.right + scrollX > parent.right + 1 || rect.left + scrollX < parent.left - 1)
        ) {
          add(element, 'overflow', rect.width, true)
          return
        }
      }
    }
    for (let element; (element = walk.nextNode()) && ++visited <= 5000;) {
      const parent = bounds.get(element.parentElement) || root
      if (!element.getClientRects().length) {
        if (overflow) bounds.set(element, parent)
        continue
      }
      if (overflow) {
        if (parent.clips || !(element instanceof HTMLElement)) bounds.set(element, parent)
        else {
          const rect = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          const fixed = style.position === 'fixed'
          const clips = fixed || style.overflowX !== 'visible'
          const left = rect.left + scrollX,
            right = rect.right + scrollX
          if (!fixed && rect.width > 0 && (right > parent.right + 1 || left < parent.left - 1))
            add(element, 'overflow', rect.width)
          else if (!clips) checkText(element, parent)
          bounds.set(element, {
            left: Math.min(left, parent.left),
            right: Math.max(right, parent.right),
            clips,
          })
        }
      }
      if (
        !element.matches('img,button,[role="button"],input,select,textarea') ||
        element.closest('[hidden],[inert],[aria-hidden="true"]') ||
        getComputedStyle(element).visibility !== 'visible'
      )
        continue
      if (
        element.matches('img:not([alt]):not([role="presentation"]):not([role="none"])') &&
        !ariaName(element)
      )
        add(element, 'alt')
      if (
        element.matches(
          'button,[role="button"],input:is([type=button],[type=submit],[type=reset],[type=image])',
        )
      ) {
        if (!named(element)) add(element, 'button')
      } else if (element.matches('input:not([type=hidden]),select,textarea') && !named(element))
        add(element, 'field')
    }
    send({
      kind: 'findings',
      report: {
        width: innerWidth,
        height: innerHeight,
        layout,
        scrollWidth,
        visited: Math.min(5000, visited),
        total,
        limited: visited > 5000 || items.length < total || textBudget < 0 || childBudget < 0,
        items,
      },
    })
  }

  let picking = false,
    selected,
    issue,
    hover,
    frame = 0,
    last,
    timer
  const redraw = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (selected && !selected.isConnected) {
        clearInterval(timer)
        resize.disconnect()
        selected = undefined
        send({ kind: 'removed' })
      }
      const element = (picking && hover) || selected
      const rect = element ? box(element) : null
      const key = rect ? [rect.x, rect.y, rect.width, rect.height].join(',') : ''
      if (key !== last) {
        last = key
        send({ kind: 'outline', rect })
      }
    })
  }
  const resize = new ResizeObserver(redraw)
  const track = () => {
    clearInterval(timer)
    resize.disconnect()
    if (selected) {
      resize.observe(selected)
      // Also follow transforms and layout shifts without observing page text.
      timer = setInterval(redraw, 120)
    }
    redraw()
  }
  function inspect(element, id, refresh = false) {
    if (!element?.isConnected) {
      send({ kind: 'missing' })
      return
    }
    if (!refresh) {
      picking = false
      hover = undefined
    }
    selected = element
    issue = id
    const computed = getComputedStyle(element),
      styles = {}
    for (const name of styleKeys) styles[name] = clip(computed.getPropertyValue(name), 160)
    const inline = element.getAttribute('style')
    const original = originals.get(element)?.inline ?? null
    const parentNode = parentOf(element)
    const selection = {
      ...reference(element),
      parent: parentNode ? tag(parentNode) : '',
      rect: box(element),
      styles,
      ...matching(element),
      issue,
      inline: original !== inline ? 'runtime' : inline === null ? 'none' : 'original',
    }
    send({ kind: 'selection', selection, refresh })
    track()
  }
  addEventListener('scroll', redraw, true)
  addEventListener('resize', redraw)
  addEventListener(
    'pointermove',
    (e) => {
      if (!picking || !e.isTrusted) return
      hover = e.target
      redraw()
    },
    true,
  )
  addEventListener(
    'pointerout',
    (e) => {
      if (picking && !e.relatedTarget) {
        hover = undefined
        redraw()
      }
    },
    true,
  )
  addEventListener(
    'keydown',
    (e) => {
      if (!picking || e.key !== 'Escape') return
      e.stopImmediatePropagation()
      e.preventDefault()
      picking = false
      hover = undefined
      redraw()
      send({ kind: 'cancel' })
    },
    true,
  )
  for (const type of [
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'touchstart',
    'touchend',
    'click',
    'auxclick',
  ]) {
    addEventListener(
      type,
      (e) => {
        if (!picking || !e.isTrusted) return
        e.stopImmediatePropagation()
        if (!type.startsWith('touch') && e.cancelable) e.preventDefault()
        // Disabled controls receive pointer events but commonly suppress clicks.
        if (type === 'pointerup' && e.target instanceof Element && e.target.matches(':disabled'))
          inspect(e.target)
        if (type === 'click' && e.target instanceof Element) inspect(e.target)
      },
      { capture: true, passive: type.startsWith('touch') },
    )
  }
  port.onmessage = ({ data }) => {
    switch (data?.kind) {
      case 'pick':
        picking = data.enabled === true
        hover = undefined
        redraw()
        break
      case 'focus': {
        const element = nodes.get(data.id)
        if (element?.isConnected)
          element.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' })
        inspect(element, data.id)
        break
      }
      case 'parent':
        if (selected?.isConnected) inspect(parentOf(selected))
        else send({ kind: 'missing' })
        break
      case 'scan':
        scan()
        break
      case 'clear':
        picking = false
        selected = hover = undefined
        track()
        break
      case 'refresh':
        if (selected?.isConnected) inspect(selected, issue, true)
        else redraw()
        break
    }
  }
  parent.postMessage({ kind: 'lingyuan:preview-ready', token }, '*', [channel.port2])
}

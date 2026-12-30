// Shared by the interactive preview and the offline, static layout checker.
// Always called inside the isolated frame. Positions are local to that frame.
function scanPreview(reference) {
  const tag = (element) => element.localName.toLowerCase()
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
  const layout = document.documentElement.clientWidth
  const scrollWidth = document.documentElement.scrollWidth
  const overflow = scrollWidth > layout + 1
  // TreeWalker visits parents before children. Carry the outer bounds
  // forward once, so one wide wrapper doesn't flag all its descendants.
  const bounds = new WeakMap()
  const root = { left: 0, right: layout, clips: false }
  const items = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
  let visited = 0,
    total = 0,
    textBudget = 300,
    childBudget = 5000
  function add(element, code, width = 0, textOverflow = false) {
    total++
    if (items.length >= 80) return
    items.push({ ...reference(element), code, width: Math.round(width), textOverflow })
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
  return {
    width: innerWidth,
    height: innerHeight,
    layout,
    scrollWidth,
    visited: Math.min(5000, visited),
    total,
    limited: visited > 5000 || items.length < total || textBudget < 0 || childBudget < 0,
    items,
  }
}

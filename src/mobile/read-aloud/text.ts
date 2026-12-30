const skip = [
  'pre',
  'code',
  'kbd',
  'samp',
  'script',
  'style',
  'svg',
  'math',
  'canvas',
  'img',
  'video',
  'audio',
  'picture',
  'button',
  'input',
  'textarea',
  'select',
  'summary',
  'dialog',
  'details',
  'del',
  'sup',
  '[hidden]',
  '[aria-hidden="true"]',
  '[role="button"]',
  '[inert]',
  '.code-example',
  '.katex',
  '.katex-error',
  '.katex-display',
  '.ly-table-actions',
  '.footnotes',
].join(',')
const blocks = new Set([
  'P',
  'LI',
  'DIV',
  'BR',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'TR',
  'HR',
])

function suppressed(element: Element) {
  if (element.matches(skip)) return true
  const style = getComputedStyle(element)
  return style.display === 'none' || style.visibility !== 'visible' || style.opacity === '0'
}

// Read only a single rendered Markdown body. Never use the message card's aggregated
// text, a source URL, the raw Markdown fallback, or the entry's context/attachment data.
export function replyBody(anchor: HTMLElement, entry: string) {
  const card = anchor.closest<HTMLElement>('section.agent-msg[data-ly-turn-id]')
  if (!card || card.dataset.lyTurnId !== entry) return
  const bodies = card.querySelectorAll<HTMLElement>(
    ':scope > .markdown, :scope > details.ly-raw-delivery[open] > .markdown',
  )
  if (bodies.length !== 1) return
  const body = bodies[0]
  if ((body.dataset.lyProse && body.dataset.lyProse !== entry) || !body.childElementCount) return
  return body
}

export function visible(body: HTMLElement) {
  return (
    body.isConnected &&
    body.getClientRects().length > 0 &&
    !body.closest('details:not([open]),[hidden],[aria-hidden="true"],[inert]') &&
    !suppressed(body)
  )
}

function rendered(body: HTMLElement) {
  const values: string[] = []
  function visit(element: Element) {
    if (suppressed(element)) return
    const tag = element.tagName
    const block = blocks.has(tag)
    if (block) values.push('\n')
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) values.push(node.nodeValue || '')
      else if (node.nodeType === Node.ELEMENT_NODE) visit(node as Element)
    }
    if (block) values.push('\n')
    if (tag === 'TD' || tag === 'TH') values.push('，')
  }
  visit(body)
  return values.join('')
}

// Short sentence boundaries also bound replay on engines without word timing.
// Iterate Unicode code points to avoid handing the native bridge half a surrogate.
export function sentences(body: HTMLElement): string[] {
  if (!visible(body)) return []
  const lines = rendered(body)
    .replace(/(?:https?:\/\/|www\.)[^\s<>"'，。！？；、）》】]+/giu, '')
    .replace(/\[D\d{1,3}\]/g, '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u200b\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .split(/\n+/)
  const result: string[] = []
  for (const line of lines) {
    const value = line.replace(/\s+/g, ' ').trim().replace(/，$/u, '')
    let part = ''
    const flush = () => {
      if (/[\p{L}\p{N}]/u.test(part)) result.push(part.trim())
      part = ''
    }
    for (const char of value) {
      if (part.length + char.length > 96) flush()
      part += char
      if (
        /[。！？!?；;]/u.test(char) ||
        (part.length > 40 && /[，、,:：]/u.test(char)) ||
        (part.length > 68 && char === ' ')
      )
        flush()
    }
    flush()
  }
  return result
}

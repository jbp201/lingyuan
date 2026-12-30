import type { TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'

export type Span = { text: string; at: number }

/** Use text offsets in the actual DOM runs, not text.indexOf(selected). Two occurrences
 * of the same sentence must remain distinguishable, including across PDF line breaks. */
function boundary(node: Node, offset: number) {
  const element = node instanceof Element ? node : node.parentElement
  const run = element?.closest<HTMLElement>('[data-lyrd-offset]')
  if (!run) return
  const before = document.createRange()
  before.selectNodeContents(run)
  before.setEnd(node, offset)
  return Number(run.dataset.lyrdOffset) + before.toString().length
}
export function selectedText(root: HTMLElement, text: string): Span | undefined {
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const start = boundary(range.startContainer, range.startOffset)
  const end = boundary(range.endContainer, range.endOffset)
  if (start != null && end != null) {
    const at = Math.max(0, start)
    const original = text.slice(at, end)
    const value = original.trim()
    if (value) return { text: value, at: at + original.length - original.trimStart().length }
  }
  const selected = range.toString().trim()
  const at = text.indexOf(selected)
  if (selected && at >= 0 && text.lastIndexOf(selected) === at) return { text: selected, at }
}

export function center(root: HTMLElement, element: Element) {
  const frame = root.getBoundingClientRect(),
    target = element.getBoundingClientRect()
  root.scrollTop += target.top - frame.top - frame.height * 0.32
  root.scrollLeft += target.left - frame.left + (target.width - frame.width) / 2
}

export function positionText(
  host: HTMLElement,
  layer: TextLayer,
  page: { offsets: number[] },
  focus?: Span,
) {
  for (const mark of host.querySelectorAll('mark')) {
    const parent = mark.parentElement
    if (parent) parent.textContent = parent.textContent
  }
  for (const [i, div] of layer.textDivs.entries()) {
    const at = page.offsets[i]
    if (at === undefined) continue
    div.dataset.lyrdOffset = String(at)
    if (!focus || at >= focus.at + focus.text.length) continue
    const text = div.textContent ?? ''
    if (at + text.length <= focus.at) continue
    const a = Math.max(0, focus.at - at)
    const b = Math.min(text.length, focus.at + focus.text.length - at)
    const mark = document.createElement('mark')
    mark.textContent = text.slice(a, b)
    div.replaceChildren(text.slice(0, a), mark, text.slice(b))
  }
  return host.querySelector('mark')
}

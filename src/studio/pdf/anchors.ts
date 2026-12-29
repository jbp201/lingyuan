import type { PdfMark } from '../model'

export type TextAnchor = NonNullable<PdfMark['textAnchor']>
export function offsets(text: string, quote: string) {
  const found: number[] = []
  if (quote) for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) found.push(at)
  return found
}

/** Never guess which occurrence an older annotation referred to. Also never silently
 * move an anchored quotation between native and OCR text after a source edit. */
export function markPosition(
  text: string,
  layer: TextAnchor['layer'],
  mark: Pick<PdfMark, 'textAnchor' | 'quote'>,
) {
  if (!mark.quote.trim()) return -1
  const anchor = mark.textAnchor
  if (anchor)
    return anchor.layer === layer &&
      Number.isSafeInteger(anchor.offset) &&
      anchor.offset >= 0 &&
      text.startsWith(mark.quote, anchor.offset)
      ? anchor.offset
      : -1
  const first = text.indexOf(mark.quote)
  return first !== -1 && text.lastIndexOf(mark.quote) === first ? first : -1
}

type ActiveSpan = { start: number; end: number; marks: PdfMark[]; focus: boolean }
/** Partition overlapping annotations into disjoint runs, keeping the DOM text exactly
 * the same as the original. This also keeps subsequent selections addressable. */
export function highlights(
  text: string,
  layer: TextAnchor['layer'],
  marks: PdfMark[],
  focus?: { at: number; text: string },
) {
  type Event = { starts: PdfMark[]; ends: PdfMark[] }
  const events = new Map<number, Event>()
  function edge(at: number) {
    if (!events.has(at)) events.set(at, { starts: [], ends: [] })
    return events.get(at)!
  }
  for (const mark of marks) {
    const at = markPosition(text, layer, mark)
    if (at < 0) continue
    edge(at).starts.push(mark)
    edge(at + mark.quote.length).ends.push(mark)
  }
  const active = focus && focus.at >= 0 && text.startsWith(focus.text, focus.at) ? focus : undefined
  if (active) {
    edge(active.at)
    edge(active.at + active.text.length)
  }
  edge(text.length)
  const parts: ActiveSpan[] = []
  const selected = new Set<PdfMark>()
  let start = 0
  for (const [end, event] of [...events].sort(([a], [b]) => a - b)) {
    if (end > start)
      parts.push({
        start,
        end,
        marks: [...selected],
        focus: !!active && start >= active.at && start < active.at + active.text.length,
      })
    for (const m of event.ends) selected.delete(m)
    for (const m of event.starts) selected.add(m)
    start = end
  }
  return parts
}

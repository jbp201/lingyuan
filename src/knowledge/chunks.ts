import type { StudioLocator } from '../studio/contract'
import type { KnowledgeHit } from './contract'

export type Passage = Pick<KnowledgeHit, 'quote' | 'label' | 'locator' | 'url' | 'kind' | 'pdfAnchor'>
export type PassageInfo = Omit<Passage, 'quote'>

const punctuation = /[。！？；.!?;]\s*|\n+/g
function nextEnd(text: string, from: number, limit: number) {
  if (from + limit >= text.length) return text.length
  const start = from + Math.floor(limit * 0.58)
  const slice = text.slice(start, from + limit)
  let end = 0
  for (const match of slice.matchAll(punctuation)) end = match.index! + match[0].length
  if (!end) end = slice.lastIndexOf(' ')
  let stop = end > 0 ? start + end : from + limit
  if (/[\uD800-\uDBFF]/.test(text[stop - 1])) stop--
  return stop
}

/** Each physical source boundary stays intact. Offsets always point to the original UTF-16 string. */
export function splitText(text: string, info: PassageInfo, base?: number): Passage[] {
  const output: Passage[] = []
  const limit = /\p{Script=Han}/u.test(text) ? 550 : 930
  let from = 0
  while (from < text.length) {
    const stop = nextEnd(text, from, limit)
    const raw = text.slice(from, stop)
    const quote = raw.trim()
    if (quote) {
      const locator: StudioLocator | undefined =
        base === undefined
          ? info.locator
          : { ...info.locator, offset: base + from + raw.indexOf(quote), length: quote.length }
      output.push({ ...info, quote, locator })
    }
    if (stop === text.length) break
    // Keep a small overlap across long, unpunctuated paragraphs.
    const overlap = /[\n。；;！!？?]\s*$/.test(raw) ? 0 : Math.min(55, Math.floor((stop - from) / 5))
    from = stop - overlap
    if (/[\uDC00-\uDFFF]/.test(text[from])) from++
  }
  return output
}

export function fromManuscript(text: string, note: boolean): Passage[] {
  const pieces: Passage[] = []
  let start = 0
  let title = ''
  let ordinal = 0
  let inCode = false
  const orphanHeadings: Passage[] = []
  const flush = (end: number) => {
    const body = text.slice(start, end)
    if (!body.trim()) return
    const label = title || (note ? '笔记正文' : '文稿正文')
    for (const chunk of splitText(body, { label, kind: 'text' }, start)) {
      pieces.push({ ...chunk, label: label + ' · 段 ' + ++ordinal })
    }
  }
  const headings = /^([ \t]{0,3})(#{1,6})[ \t]+(.+)$|^```[^\n]*$|^第[ \t]*\d+[ \t]*页[ \t]*$/gm
  for (const match of text.matchAll(headings)) {
    if (match[0].startsWith('```')) {
      inCode = !inCode
      continue
    }
    if (inCode) continue
    flush(match.index!)
    const heading = (match[3] || match[0]).trim()
    title = heading.slice(0, 100)
    start = match.index! + match[0].length
    if (!pieces.length && heading) {
      const offset = match.index! + match[0].indexOf(heading)
      orphanHeadings.push(...splitText(heading, { label: '标题', kind: 'text' }, offset))
    }
  }
  flush(text.length)
  // Titles identify sections and remain searchable, but do not outrank actual evidence.
  return pieces.length ? pieces : orphanHeadings
}

export function hitId(sourceId: string, ordinal: number, revision: string) {
  return sourceId + '#' + revision + '#' + ordinal
}

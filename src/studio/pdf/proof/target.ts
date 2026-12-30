import type { KnowledgeHit } from '../../../knowledge/contract'
import type { Thread } from '../../../core/types'
import type { StudioLocator } from '../../contract'
import type { Span } from './runs'

export type Target = NonNullable<StudioLocator['pdfTarget']>
export type Route = NonNullable<Target['back']>
export type Layer = 'pdf' | 'ocr'
export type Quote = Span & { page: number; layer: Layer }

export function localThread(t: Thread | undefined): t is Thread {
  return (
    !!t &&
    !t.origin &&
    !t.originNode &&
    !t.remoteSpace &&
    !t.sourceUnavailable &&
    !t.needsShare &&
    !t.entries.some((e) => e.contextForeign) &&
    !t.archived
  )
}

/** Called at navigation time, never in the indexer. Do not trust any
 * embedded back-link: only the visible, local conversation can supply it. */
export function sourceLocator(
  hit: KnowledgeHit,
  selection?: string,
  chat?: { owner: string; thread?: Thread; range?: { start: number; end: number } },
): StudioLocator | undefined {
  if (hit.source.kind !== 'pdf') return hit.locator
  const page = hit.locator?.page
  if (!page || !Number.isSafeInteger(page) || page < 1) return
  const layer = hit.kind === 'text' ? 'pdf' : hit.kind === 'ocr' ? 'ocr' : 'annotation'
  if (layer === 'annotation') return { page, pdfTarget: { layer } }
  const thread = chat?.thread
  const range = chat?.range
  const selected = range && fromTextArea({ text: hit.quote, page, at: 0, layer }, range.start, range.end)
  const back =
    chat && localThread(thread)
      ? { owner: chat.owner, thread: thread.id, created: thread.created }
      : undefined
  return {
    page,
    offset: hit.pdfAnchor?.offset,
    length: hit.quote.length,
    pdfTarget: {
      layer,
      quote: hit.quote,
      selection: selected?.text ?? selection,
      selectionOffset: selected?.at,
      pageStamp: hit.pdfAnchor?.stamp,
      back,
    },
  }
}

export const atLocation = (q: Quote): StudioLocator => ({
  page: q.page,
  offset: q.at,
  length: q.text.length,
  pdfTarget: { layer: q.layer, quote: q.text },
})
export function subquote(source: Quote, start: number, end: number): Quote | undefined {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > source.text.length ||
    end <= start
  )
    return
  const raw = source.text.slice(start, end)
  const text = raw.trim()
  if (!text || /[\p{Cs}]/u.test(text)) return
  return { ...source, text, at: source.at + start + raw.length - raw.trimStart().length }
}

/** DOM textarea selections count a CRLF pair as one character. */
export function fromTextArea(source: Quote, start: number, end: number) {
  if (start === end || start < 0 || end > source.text.length || start > end) return
  const index = (at: number) => {
    if (!source.text.includes('\r')) return at
    let n = 0
    for (let i = 0; i < at; i++, n++) if (source.text[n] === '\r' && source.text[n + 1] === '\n') n++
    return n
  }
  return subquote(source, index(start), index(end))
}

export function around(body: string, q: Quote) {
  const reduce = (value: string) =>
    value
      .replace(/\s+/g, ' ')
      .replace(/[\p{Cs}]/gu, '')
      .trim()
  const end = q.at + q.text.length
  return {
    left: (q.at > 48 ? '…' : '') + reduce(body.slice(Math.max(0, q.at - 48), q.at)),
    right: reduce(body.slice(end, end + 48)) + (end + 48 < body.length ? '…' : ''),
  }
}

export type Resolution =
  | { state: 'idle' | 'checking' }
  | { state: 'warning'; reason: string; stored?: string }
  | { state: 'multiple'; choices: Quote[] }
  | { state: 'located'; quote: Quote; exact: boolean }

const positions = (body: string, text: string) => {
  const result: number[] = []
  for (let at = body.indexOf(text); at >= 0 && result.length <= 150; at = body.indexOf(text, at + 1))
    result.push(at)
  return result
}

/** A supplied position is authoritative only in combination with its
 * original text and layer. Never repair a mismatch by finding a lookalike. */
export function locate(
  locator: StudioLocator,
  page: number,
  total: number,
  body: string,
  fileStamp?: string,
  pageStamp?: string,
): Resolution {
  const proof = locator.pdfTarget
  if (!proof) return { state: 'idle' }
  const { quote, selection, layer } = proof
  const warning = (reason: string): Resolution => ({ state: 'warning', reason, stored: selection ?? quote })
  if (!locator.page || !Number.isSafeInteger(locator.page) || locator.page < 1 || locator.page > total)
    return warning('记录的页码不在当前 PDF 内，未定位原句。')
  if (page !== locator.page) return { state: 'idle' }
  if (layer === 'annotation')
    return { state: 'warning', reason: '这是个人标注，请在笔记中核对，不能作为原文定位。' }
  if (proof.fileStamp !== undefined && proof.fileStamp !== fileStamp)
    return warning('文件版本不一致，未定位原句。')
  if (!body)
    return warning(
      layer === 'ocr' ? '本页没有保存对应的 OCR 文字，请对照原页。' : '本页缺少原始文字层，未定位原句。',
    )
  if (proof.pageStamp !== undefined && proof.pageStamp !== pageStamp)
    return warning('这一页的文字已变化，未自动匹配其他位置。')
  const text = selection ?? quote
  if (
    !quote?.trim() ||
    !text?.trim() ||
    !quote.includes(text) ||
    !['pdf', 'ocr'].includes(layer) ||
    (locator.length !== undefined && locator.length !== quote.length)
  )
    return warning('摘录和所选原句不一致，请重新核对。')
  const fixed = locator.offset
  if (fixed !== undefined && (!Number.isSafeInteger(fixed) || fixed < 0 || !body.startsWith(quote, fixed)))
    return warning('原位置与摘录不符，未跳到其他同句。')
  const starts = fixed === undefined ? positions(body, quote) : [fixed]
  if (!starts.length) return warning('当前页找不到完全相同的文字，请核对原件和页码。')
  const offset = proof.selectionOffset
  if (
    offset !== undefined &&
    (!Number.isSafeInteger(offset) || offset < 0 || !quote.startsWith(text, offset))
  )
    return warning('所选片段已经变化，请重新核对。')
  const within = offset !== undefined ? [offset] : selection === undefined ? [0] : positions(quote, text)
  const unique = new Set<number>()
  for (const start of starts)
    for (const shift of within) {
      unique.add(start + shift)
      if (unique.size > 150) return warning('相同片段过多，请查找更长的原句。')
    }
  const choices = [...unique].sort((a, b) => a - b).map((at) => ({ at, text, page, layer }))
  if (choices.length !== 1) return { state: 'multiple', choices }
  return { state: 'located', quote: choices[0], exact: fixed !== undefined }
}

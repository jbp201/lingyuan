import type { PageRect, PdfNotes } from '../model'
import { markPosition, type TextAnchor } from '../pdf/anchors'
import { check, readPage, stampOf, type Page, type Reader } from './documents'
import { id, maxText, type Clip, type Excerpt, type Layer } from './model'

export interface Annotation {
  key: string
  page: number
  quote: string
  textAnchor?: TextAnchor
  note: string
  region?: PageRect
  type: '页笔记' | '文字摘录' | '框选批注'
}

export function annotations(notes: PdfNotes): Annotation[] {
  const items: Annotation[] = []
  for (const [key, value] of Object.entries(notes.notes)) {
    const page = Number(key)
    if (Number.isInteger(page) && page > 0 && value.trim())
      items.push({ key: 'note:' + key, page, quote: '', note: value, type: '页笔记' })
  }
  for (const mark of notes.marks ?? [])
    items.push({
      key: 'mark:' + mark.id,
      page: mark.page,
      quote: mark.quote,
      textAnchor: mark.textAnchor,
      note: mark.comment,
      region: mark.rect,
      type: mark.rect ? '框选批注' : '文字摘录',
    })
  return items.sort((a, b) => a.page - b.page)
}

export const textOf = (page: Page, layer: Layer) => (layer === 'pdf' ? page.original : page.ocr)
export const defaultLayer = (page: Page): Layer => (!page.original && page.ocr ? 'ocr' : 'pdf')

export function excerptMatches(page: Page, quote: Pick<Excerpt, 'at' | 'layer' | 'text'>) {
  return (
    quote.at >= 0 &&
    !!quote.text.trim() &&
    textOf(page, quote.layer).slice(quote.at, quote.at + quote.text.length) === quote.text
  )
}
export async function excerpt(
  page: Page,
  layer: Layer,
  at: number,
  text: string,
  reviewed: boolean,
): Promise<Excerpt> {
  if (text.length > maxText) throw new Error(`请只选取原文中的必要片段，每段不超过 ${maxText} 个字符。`)
  if (!excerptMatches(page, { layer, at, text }))
    throw new Error('摘录必须来自本页连续文字。请重新选择原句。')
  return {
    text,
    layer,
    at,
    pageStamp: await stampOf(textOf(page, layer)),
    checked: reviewed ? Date.now() : undefined,
  }
}
export const blank = (reader: Reader, page: number, topic: string): Clip => ({
  id: id(),
  file: reader.id,
  title: reader.title,
  page,
  printed: '',
  stamp: reader.stamp,
  topic,
  role: 'unassigned',
  note: '',
})

/** An old mark can have been hand-edited. Only attach an *unreviewed* quote when the
 * exact string has a single location. Page notes and comments always stay personal. */
export async function importAnnotations(
  reader: Reader,
  items: Annotation[],
  topic: string,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const clips: Clip[] = []
  let page: Page | undefined
  for (const [i, item] of items.entries()) {
    check(signal)
    progress(i + 1)
    if (item.page > reader.pdf.numPages || item.page < 1)
      throw new Error(`原件没有第 ${item.page} 页，请重新勾选。`)
    if (item.quote.length > maxText || item.note.length > maxText)
      throw new Error(`第 ${item.page} 页有超过 ${maxText} 个字符的笔记或摘录，请单独分段整理。`)
    const clip: Clip = {
      ...blank(reader, item.page, topic),
      imported: item.key,
      region: item.region,
      note: item.note,
    }
    if (item.quote.trim()) {
      if (page?.number !== item.page) page = await readPage(reader, item.page, signal)
      for (const layer of item.textAnchor ? [item.textAnchor.layer] : (['pdf', 'ocr'] as Layer[])) {
        const body = textOf(page, layer)
        if (!body.includes(item.quote)) continue
        const at = markPosition(body, layer, item)
        if (at !== -1) clip.quote = await excerpt(page, layer, at, item.quote, false)
        break
      }
      if (!clip.quote) clip.unplaced = item.quote
    }
    clips.push(clip)
  }
  check(signal)
  return clips
}

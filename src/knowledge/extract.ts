import type { Note } from '../core/types'
import type { CitationStyle, PdfNotes, Source, Work, Workbook } from '../studio/model'
import { reference, sourceUrl } from '../studio/research/citations'
import { loadAttachment } from '../studio/library'
import { columnName } from '../studio/sheets/delimited'
import { fromManuscript, splitText, type Passage } from './chunks'
import type { KnowledgeProps } from './contract'
import { check, pause } from './freshness'

export interface IndexOptions {
  scope: string
  signal?: AbortSignal
  progress?: (message: string) => void
  /** Deliberate opt-in. Only blank pages are rendered for local OCR. */
  recognizeText?: KnowledgeProps['recognizeText']
  topicId?: string
}
export interface Extraction {
  parts: Passage[]
  pages?: number
  unreadablePages?: number
}

const maxChars = 3_000_000
function checkLength(length: number) {
  if (length > maxChars) throw new Error('单份来源超过 300 万字，请按章节或工作表拆分后再建立索引。')
}

function publicLink(raw?: string) {
  if (!raw || !/^https?:\/\//i.test(raw)) return
  try {
    const url = new URL(raw)
    if (!url.username && !url.password) return url.href
  } catch {
    // A note's source can be a plain description rather than a URL.
  }
}

export function extractNote(note: Note): Extraction {
  checkLength(note.content.length)
  const url = publicLink(note.source)
  const parts = fromManuscript(note.content, true)
  return { parts: url ? parts.map((item) => ({ ...item, url })) : parts }
}

function records(items: Source[], style: CitationStyle, collection: boolean) {
  const parts: Passage[] = []
  let chars = 0
  for (const [i, source] of items.entries()) {
    const url = publicLink(sourceUrl(source))
    const locator = collection ? { sourceKey: source.key } : undefined
    const flag =
      source.flag === 'withdrawn' ? ' · 撤稿标记' : source.flag === 'correction' ? ' · 更正标记' : ''
    const label = (collection ? '题录 ' : '参考文献 ') + (i + 1) + flag
    const content = [reference(source, style, i + 1), source.abstract].filter(Boolean).join('\n')
    chars += content.length + (source.notes?.length || 0)
    checkLength(chars)
    parts.push(...splitText(content, { label, locator, url, kind: 'record' }))
    if (source.notes?.trim())
      parts.push(
        ...splitText(source.notes, { label: label + ' · 阅读笔记', locator, url, kind: 'annotation' }),
      )
  }
  return parts
}

async function spreadsheet(book: Workbook, options: IndexOptions): Promise<Extraction> {
  const { calculator, displayCell } = await import('../studio/sheets/formula')
  const calc = calculator(book)
  const parts: Passage[] = []
  let chars = 0
  for (const [index, sheet] of book.sheets.entries()) {
    const header = sheet.rows[0] || []
    for (const [row, cells] of sheet.rows.entries()) {
      if (row % 200 === 0) {
        options.progress?.(sheet.name + ' · 第 ' + (row + 1) + ' / ' + sheet.rows.length + ' 行')
        await pause(options.signal)
      }
      const fields: string[] = []
      for (const [col, raw] of cells.entries()) {
        if (!raw.trim()) continue
        // Preserve exact identifiers and leading zeroes outside formatted measurements.
        const value =
          raw.startsWith('=') || sheet.percentFormats?.[columnName(col) + (row + 1)]
            ? displayCell(sheet, row, col, calc(row, col, index).value)
            : raw.replace(/^'/, '')
        const title = row > 0 ? header[col]?.trim() : ''
        // No assumptions about whether row 1 actually contains headings.
        const hint =
          title && title.length < 80 && !title.startsWith('=') && /\p{L}/u.test(title)
            ? '（首行：' + title + '）'
            : ''
        fields.push(columnName(col) + hint + '＝' + value)
      }
      if (!fields.length) continue
      const line = fields.join('　|　')
      chars += line.length
      checkLength(chars)
      parts.push(
        ...splitText(line, {
          kind: 'data',
          label: sheet.name + ' · 第 ' + (row + 1) + ' 行',
          locator: { sheet: index + 1, row: row + 1 },
        }),
      )
    }
  }
  return { parts }
}

async function pdf(id: string, content: PdfNotes, options: IndexOptions): Promise<Extraction> {
  const { signal, scope, recognizeText, progress } = options
  const { openPdf, pageText, rasterPage } = await import('../studio/pdf/pdf')
  const { stampOf } = await import('../studio/reading/documents')
  check(signal)
  const job = openPdf(await loadAttachment(id, scope))
  const parts: Passage[] = []
  let chars = 0,
    unreadablePages = 0
  const marks = new Map<number, NonNullable<PdfNotes['marks']>>()
  for (const mark of content.marks || []) {
    if (!marks.has(mark.page)) marks.set(mark.page, [])
    marks.get(mark.page)!.push(mark)
  }
  try {
    const doc = await job.promise
    for (let page = 1; page <= doc.numPages; page++) {
      check(signal)
      const locator = { page },
        label = '第 ' + page + ' 页'
      progress?.('提取正文 · ' + page + ' / ' + doc.numPages + ' 页')
      let text = await pageText(doc, page).catch(() => '')
      let ocr = false
      if (!text.trim()) {
        text = content.ocr?.[page]?.trim() || ''
        if (!text && recognizeText) {
          check(signal)
          progress?.('本机识别 · ' + page + ' / ' + doc.numPages + ' 页')
          try {
            const image = await rasterPage(doc, page)
            check(signal)
            text = (await recognizeText(image)).trim()
          } catch {
            check(signal)
          }
        }
        ocr = !!text
      }
      if (!text) unreadablePages++
      const add = (value: string, suffix: string, kind: Passage['kind'], stamp?: string, base = 0) => {
        chars += value.length
        checkLength(chars)
        const passages = splitText(
          value,
          { label: label + suffix, kind, locator },
          stamp ? base : undefined,
        )
        if (stamp)
          for (const part of passages) {
            // Keep the old locator identity: rebuilding an index must not
            // detach existing saved cards merely because offsets are available.
            part.pdfAnchor = { offset: part.locator!.offset!, stamp }
            part.locator = locator
          }
        parts.push(...passages)
      }
      if (text) {
        const body = ocr && content.ocr?.[page]?.trim() ? content.ocr[page] : text
        add(text, '', ocr ? 'ocr' : 'text', await stampOf(body), body.length - body.trimStart().length)
      }
      if (content.notes[page]) add(content.notes[page], ' · 页边笔记', 'annotation')
      for (const mark of marks.get(page) || []) {
        if (mark.quote && !text.includes(mark.quote)) add(mark.quote, ' · 摘录', 'annotation')
        if (mark.comment) add(mark.comment, ' · 个人批注', 'annotation')
      }
      const rendered = await doc.getPage(page).catch(() => null)
      rendered?.cleanup()
      if (page % 5 === 0) await pause(signal)
    }
    if (!parts.length && unreadablePages)
      throw new Error(
        recognizeText
          ? '未识别到可检索的正文。请在 PDF 阅读器核对页面或添加笔记。'
          : '没有检测到文字层。请在 PDF 阅读器识别页面，或启用本机 OCR 后重试。',
      )
    return { parts, pages: doc.numPages, unreadablePages }
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException')
      throw new Error('PDF 已加密，请在本地另存为无密码版本后再添加。')
    throw error
  } finally {
    await job.destroy()
  }
}

export async function extractWork(work: Work, options: IndexOptions): Promise<Extraction> {
  const c = work.content
  check(options.signal)
  switch (c.kind) {
    case 'document':
      checkLength(c.text.length)
      return { parts: fromManuscript(c.text, false).concat(records(c.references, c.citationStyle, false)) }
    case 'research':
      return { parts: records(c.sources, c.style, true) }
    case 'slides': {
      const parts: Passage[] = []
      let chars = 0
      for (const [index, slide] of c.slides.entries()) {
        const locator = { slide: index + 1 },
          label = '幻灯片 ' + (index + 1)
        chars += slide.title.length + slide.body.length + slide.notes.length
        checkLength(chars)
        parts.push(
          ...splitText([slide.title, slide.body].filter(Boolean).join('\n'), {
            label,
            kind: 'text',
            locator,
          }),
        )
        if (slide.notes)
          parts.push(
            ...splitText(slide.notes, { label: label + ' · 演讲备注', kind: 'annotation', locator }),
          )
      }
      return { parts, pages: c.slides.length }
    }
    case 'pdf':
      return pdf(work.id, c, options)
    case 'sheet':
      return spreadsheet(c, options)
  }
}

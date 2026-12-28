import { PDFDocument } from 'pdf-lib'
import { Book } from './paper'
import { blocksFor } from './markdown'
import { renderDocument } from './flow'
import { slidesFor, slideText, renderSlides } from './slides'
import type { Job, PdfBlock, PdfFormat, PdfInput, PdfOptions, PdfResult } from './contracts'

export type { PdfInput, PdfOptions, PdfResult, PdfBlock, PdfFormat, SheetOptions } from './contracts'
export { inputForStudio } from './studio'

function* documentText(title: string, blocks: PdfBlock[], format?: PdfFormat) {
  yield title
  if (format?.author) yield format.author
  if (format?.cover) {
    const cover = format.cover
    yield* [cover.title, cover.school, cover.category, cover.date]
    for (const row of cover.fields) yield* row
  }
  for (const entry of blocks) {
    if ('text' in entry) yield entry.text
    else if (entry.kind === 'list') yield* entry.items
    else if (entry.kind === 'table') {
      if (entry.label) yield entry.label
      for (const row of entry.rows) yield* row
    } else if (entry.kind === 'math') yield entry.tex
    else if (entry.kind === 'image' && entry.caption) yield entry.caption
  }
}

export async function exportPdf(input: PdfInput, options: PdfOptions = {}): Promise<PdfResult> {
  const notices = new Set(input.warnings ?? [])
  let yielded = performance.now()
  let phaseName = ''
  const job: Job = {
    check() {
      options.signal?.throwIfAborted()
    },
    warn(message) {
      notices.add(message)
    },
    async step(phase, done, total) {
      this.check()
      const elapsed = performance.now() - yielded
      if (elapsed >= 28 || done === total || phase !== phaseName) {
        phaseName = phase
        options.onProgress?.({ phase, done, total })
      }
      if (elapsed >= 28) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        yielded = performance.now()
        this.check()
      }
    },
  }
  await job.step('准备文档', 0, 1)
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle(input.title || '灵元')
  pdf.setProducer('Lingyuan PDF')
  pdf.setCreator('灵元')
  pdf.setLanguage('zh-CN')
  const book = new Book(pdf, job, options.signal)
  if (input.kind === 'slides') {
    const pages = slidesFor(input)
    await book.init(slideText(pages))
    await renderSlides(book, pages)
  } else {
    if (input.kind === 'markdown' && input.text.length > 900000)
      throw new Error('文稿过长，请按章节分批导出。')
    const blocks = input.kind === 'markdown' ? blocksFor(input, job) : input.blocks
    if (input.format?.author) pdf.setAuthor(input.format.author)
    await book.init(documentText(input.title, blocks, input.format))
    await renderDocument(book, input.title, blocks, input.format ?? {})
  }
  job.check()
  book.flush()
  await job.step('生成 PDF', 0, 1)
  const bytes = await pdf.save({ useObjectStreams: true, objectsPerTick: 18, addDefaultPage: false })
  job.check()
  await job.step('生成 PDF', 1, 1)
  return { bytes, pages: book.pages.length, warnings: [...notices] }
}

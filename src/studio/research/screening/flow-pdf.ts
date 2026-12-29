import { PDFDocument } from 'pdf-lib'
import { Book } from '../../../pdf-export/paper'
import type { Drawing } from './diagram'

export async function flowPdf(data: Drawing, signal: AbortSignal, update: (v: string) => void) {
  signal.throwIfAborted()
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle('文献筛选流程')
  pdf.setProducer('Lingyuan')
  pdf.setLanguage('zh-CN')
  const warnings = new Set<string>()
  let last = 0
  const book = new Book(
    pdf,
    {
      check: () => signal.throwIfAborted(),
      warn: (s) => warnings.add(s),
      async step(phase, count, total) {
        signal.throwIfAborted()
        if (performance.now() - last > 36) {
          update(phase + ' ' + count + '/' + total)
          await new Promise<void>((done) => setTimeout(done, 0))
          last = performance.now()
        }
      },
    },
    signal,
  )
  await book.init(data.items.flatMap((item) => (item.type === 'text' ? [item.value] : [])))
  const page = book.newPage(data.w, data.h)
  for (const item of data.items) {
    signal.throwIfAborted()
    if (item.type === 'rect') {
      page.rect(item.x, item.y, item.w, item.h, item.color)
      continue
    }
    if (!item.value) continue
    const actual = Math.min(item.size, item.w / Math.max(0.01, book.measure(item.value, 1)))
    const x = item.right ? item.x + item.w - book.measure(item.value, actual) : item.x
    page.text(item.value, x, item.y, actual, item.color, item.bold)
  }
  book.flush()
  update('正在生成流程图')
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false })
  signal.throwIfAborted()
  return { bytes, warnings: [...warnings] }
}

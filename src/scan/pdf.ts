import type { Paper, ScanBook } from './contract'
import { renderScan } from './images'
import { outputTitle } from './marks'

export type PdfOptions = { paper: Paper; compact: boolean; margin: boolean }

export async function buildPdf(
  scope: string,
  book: ScanBook,
  options: PdfOptions,
  signal: AbortSignal,
  step: (index: number) => void,
) {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.setTitle(outputTitle(book))
  doc.setCreator('灵元 · 随手扫描')
  doc.setProducer('灵元')
  for (const [index, page] of book.pages.entries()) {
    signal.throwIfAborted()
    step(index)
    const image = await renderScan(scope, page, options.compact ? 'compact' : 'print', signal)
    const jpg = await doc.embedJpg(await image.blob.arrayBuffer())
    const short = options.paper === 'letter' ? 612 : 595.28
    const long = options.paper === 'letter' ? 792 : 841.89
    const landscape = jpg.width > jpg.height
    const natural = options.paper === 'image'
    const w = natural ? (jpg.width * 72) / 200 : landscape ? long : short
    const h = natural ? (jpg.height * 72) / 200 : landscape ? short : long
    const border = options.margin ? Math.min(18, w * 0.04, h * 0.04) : 0
    const scale = Math.min((w - border * 2) / jpg.width, (h - border * 2) / jpg.height)
    const size = jpg.scale(scale)
    doc.addPage([w, h]).drawImage(jpg, { ...size, x: (w - size.width) / 2, y: (h - size.height) / 2 })
  }
  signal.throwIfAborted()
  const data = await doc.save({ objectsPerTick: 20, addDefaultPage: false })
  signal.throwIfAborted()
  return data
}

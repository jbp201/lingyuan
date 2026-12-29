import type { Paper, ScanBook } from './contract'
import { renderScan } from './images'
import { masked, outputTitle } from './marks'
import type { PlatformBridge } from '../platform/contracts'
import type { PdfStep, Review, SearchReport } from './searchable/status'

export type PdfOptions = {
  paper: Paper
  compact: boolean
  margin: boolean
  searchable?: boolean
  proofread?: boolean
}
export interface PdfActions {
  recognize?: PlatformBridge['recognizeLayout']
  refineHeadings?: boolean
  check: () => void
  review?: Review
  done?: (report: SearchReport) => void
}

export async function buildPdf(
  scope: string,
  book: ScanBook,
  options: PdfOptions,
  signal: AbortSignal,
  step: PdfStep,
  actions?: PdfActions,
) {
  const check = () => {
    signal.throwIfAborted()
    actions?.check()
  }
  check()
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create({ updateMetadata: false })
  const searchable = options.searchable && book.pages.some((page) => !masked(page))
  if (searchable && !actions?.recognize) throw new Error('当前设备无法生成可检索 PDF，请改用图片 PDF。')
  const layer =
    searchable && actions?.recognize
      ? new (await import('./searchable/layer')).SearchLayer(doc, book.pages.length, {
          read: actions.recognize,
          signal,
          check,
          step,
          review: actions.review,
          refineHeadings: actions.refineHeadings,
          proofread: options.proofread,
        })
      : undefined
  doc.setTitle(outputTitle(book))
  doc.setCreator('灵元 · 随手扫描')
  doc.setProducer('灵元')
  for (const [index, page] of book.pages.entries()) {
    check()
    step(index, book.pages.length, masked(page) ? '正在写入遮挡图像' : '正在整理页面')
    const image = await renderScan(scope, page, options.compact ? 'compact' : 'print', signal)
    const bytes = new Uint8Array(await image.blob.arrayBuffer())
    check()
    const jpg = await doc.embedJpg(bytes)
    const short = options.paper === 'letter' ? 612 : 595.28
    const long = options.paper === 'letter' ? 792 : 841.89
    const landscape = jpg.width > jpg.height
    const natural = options.paper === 'image'
    const w = natural ? (jpg.width * 72) / 200 : landscape ? long : short
    const h = natural ? (jpg.height * 72) / 200 : landscape ? short : long
    const border = options.margin ? Math.min(18, w * 0.04, h * 0.04) : 0
    const scale = Math.min((w - border * 2) / jpg.width, (h - border * 2) / jpg.height)
    const size = jpg.scale(scale)
    const position = { ...size, x: (w - size.width) / 2, y: (h - size.height) / 2 }
    const sheet = doc.addPage([w, h])
    sheet.drawImage(jpg, position)
    // The search pipeline never receives pixels or saved text from protected pages.
    if (layer) await layer.add(sheet, position, index, masked(page) ? null : bytes)
  }
  const report = await layer?.finish()
  check()
  step(book.pages.length - 1, book.pages.length, '正在打包 PDF')
  const data = await doc.save({ objectsPerTick: 20, addDefaultPage: false })
  check()
  if (report) actions?.done?.(report)
  return data
}

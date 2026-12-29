import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker
const resources = import.meta.glob<string>(
  [
    '../../../node_modules/pdfjs-dist/cmaps/*.bcmap',
    '../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
    '../../../node_modules/pdfjs-dist/wasm/*.{wasm,js}',
  ],
  { eager: true, import: 'default', query: '?url' },
)
const assetUrls = new Map(Object.entries(resources).map(([path, url]) => [path.split('/').at(-1), url]))

/** PDF.js requests named fonts, CMaps and image decoders. Only bundled asset URLs are eligible. */
class LocalPdfAssets {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = assetUrls.get(filename)
    if (!url) throw new Error('未打包的 PDF 字形资源')
    const response = await fetch(url)
    if (!response.ok) throw new Error('无法读取本机 PDF 字形资源')
    return new Uint8Array(await response.arrayBuffer())
  }
}

export function openPdf(bytes: Uint8Array, password?: string, transferOwnership = false) {
  return getDocument({
    data: transferOwnership ? bytes : bytes.slice(),
    password,
    disableWorkerRendering: true,
    useWorkerFetch: false,
    useSystemFonts: true,
    BinaryDataFactory: LocalPdfAssets,
    maxImageSize: 32_000_000,
  })
}

export type PageContent = Awaited<ReturnType<PDFPageProxy['getTextContent']>>

/** TextLayer indexes the string-bearing items only. Preserve the existing pageText
 * normalization so old annotations and knowledge index excerpts keep their offsets. */
export function pageMapping(text: PageContent, withOffsets = true) {
  let lastY = 0
  let result = ''
  const offsets: number[] = []
  for (const item of text.items) {
    if (!('str' in item)) continue
    const y = item.transform[5]
    if (lastY && Math.abs(lastY - y) > Math.max(3, item.height * 0.65) && !result.endsWith('\n'))
      result += '\n'
    if (withOffsets) offsets.push(result.length)
    result += item.str + (item.hasEOL ? '\n' : '')
    lastY = y
  }
  const trim = result.length - result.trimStart().length
  return { text: result.trim(), offsets: trim ? offsets.map((n) => n - trim) : offsets }
}

export async function pageText(doc: PDFDocumentProxy, pageNumber: number) {
  const page = await doc.getPage(pageNumber)
  return pageMapping(await page.getTextContent(), false).text
}

export async function rasterPage(doc: PDFDocumentProxy, pageNumber: number): Promise<Uint8Array> {
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: Math.min(3, 2300 / Math.max(base.width, base.height)) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  try {
    await page.render({ canvas, viewport }).promise
    const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94))
    if (!image) throw new Error('本页无法转换为识别用图像。')
    return new Uint8Array(await image.arrayBuffer())
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export async function pdfText(
  bytes: Uint8Array,
  limit: number,
  ocr?: Record<number, string>,
): Promise<string> {
  const job = openPdf(bytes)
  try {
    const doc = await job.promise
    let result = ''
    for (let n = 1; n <= doc.numPages && result.length < limit; n++) {
      const text = ocr?.[n] || (await pageText(doc, n))
      if (text) result += '\n\n第 ' + n + ' 页\n' + text
    }
    return result.trim().slice(0, limit)
  } finally {
    await job.destroy()
  }
}

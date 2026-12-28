import type { PDFImage } from 'pdf-lib'
import 'katex/dist/katex.min.css'
import type { Book } from './paper'
export interface Formula {
  image: PDFImage
  width: number
  height: number
  source: string
}
const cache = new WeakMap<Book, Map<string, Promise<Formula | undefined>>>()
const baseSize = 22

async function raster(
  book: Book,
  source: string,
  display: boolean,
  color: string,
): Promise<Formula | undefined> {
  const host = document.createElement('div')
  try {
    if (!source.trim() || source.length > 4000) throw new Error('公式为空或过长')
    const [{ default: katex }, css] = await Promise.all([import('katex'), book.mathStyle()])
    book.job.check()
    Object.assign(host.style, {
      position: 'fixed',
      left: '-40000px',
      top: '0',
      width: 'max-content',
      display: 'inline-block',
      boxSizing: 'border-box',
      padding: '4px',
      fontSize: baseSize + 'px',
      lineHeight: '1.25',
      color,
      whiteSpace: 'nowrap',
    })
    katex.render(source, host, {
      displayMode: display,
      trust: false,
      throwOnError: true,
      output: 'html',
      strict: 'ignore',
      maxExpand: 400,
      maxSize: 32,
    })
    const block = host.querySelector<HTMLElement>('.katex-display')
    if (block) block.style.margin = '0'
    document.body.append(host)
    host.getBoundingClientRect()
    await document.fonts.ready
    book.job.check()
    const w = Math.ceil(Math.max(host.scrollWidth, host.getBoundingClientRect().width)),
      h = Math.ceil(host.getBoundingClientRect().height)
    host.remove()
    if (!w || !h || w > 4500 || h > 2000) throw new Error('公式过大')
    host.style.position = 'static'
    const style = document.createElement('style')
    style.textContent = css
    host.prepend(style)
    const markup = new XMLSerializer().serializeToString(host)
    const sourceImage =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      w +
      '" height="' +
      h +
      '"><foreignObject x="0" y="0" width="100%" height="100%">' +
      markup +
      '</foreignObject></svg>'
    const image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sourceImage)
    await image.decode()
    book.job.check()
    const scale = Math.min(3, 4096 / w, 1800 / h, Math.sqrt(3_500_000 / (w * h)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(w * scale)
    canvas.height = Math.ceil(h * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法生成本机画布')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    // Some WebView releases decode foreignObject as entirely transparent.
    const alpha = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let visible = false
    for (let i = 3; i < alpha.length; i += 4)
      if (alpha[i]) {
        visible = true
        break
      }
    if (!visible) throw new Error('设备未绘制公式')
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (output) => (output ? resolve(output) : reject(new Error('公式图像编码失败'))),
        'image/png',
      ),
    )
    canvas.width = canvas.height = 1
    const embedded = await book.image(new Uint8Array(await blob.arrayBuffer()))
    book.job.check()
    return { image: embedded, source, width: w / baseSize, height: h / baseSize }
  } catch {
    book.job.check()
    book.job.warn('有公式无法在当前设备正确绘制，已保留可检索的原始公式。')
    return undefined
  } finally {
    host.remove()
  }
}
export function expression(book: Book, source: string, display: boolean, color: string) {
  let values = cache.get(book)
  if (!values) cache.set(book, (values = new Map()))
  const key = [color, display, source].join('\n')
  if (!values.has(key)) values.set(key, raster(book, source, display, color))
  return values.get(key)!
}

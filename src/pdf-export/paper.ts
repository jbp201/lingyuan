import { PDFDocument, PDFName, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { gunzipSync } from 'fflate'
import type { Job } from './contracts'

interface Slice {
  file: string
  ranges: [number, number][]
  sha256: string
}
interface Manifest {
  version: number
  math: string
  parts: Slice[]
}
type Glyph = { width: number; face?: number; encoded?: string; fallback?: PDFImage }
const code = (value: string) => value.codePointAt(0)!
const fmt = (n: number) => {
  if (!Number.isFinite(n)) throw new Error('PDF 排版遇到无效的尺寸。')
  return String(Math.round(n * 1000) / 1000)
}
const ink = (hex: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return '0.1 0.14 0.21'
  const color = parseInt(hex.slice(1), 16)
  return [color >> 16, (color >> 8) & 255, color & 255].map((n) => fmt(n / 255)).join(' ')
}
export const bodyInk = '#202637'
export const muted = '#647189'
export const accent = '#504ab8'

async function resource(name: string, signal?: AbortSignal) {
  const url = new URL('./pdf-fonts/' + name, document.baseURI)
  const response = await fetch(url, { mode: 'same-origin', credentials: 'omit', signal })
  if (!response.ok) throw new Error('未找到离线 PDF 字体。请重新安装或更新灵元。')
  return response
}
async function binary(name: string, expected: string, signal?: AbortSignal) {
  const bytes = await (await resource(name, signal)).arrayBuffer()
  const actual = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(actual), (n) => n.toString(16).padStart(2, '0')).join('')
  if (hex !== expected) throw new Error('本机 PDF 字体资源不完整，请重新安装或更新灵元。')
  return gunzipSync(new Uint8Array(bytes))
}

// The PNG decoder expands multiple channel buffers. Check dimensions before allocating
// them, including for small files whose contents expand into very large bitmaps.
function checkPng(data: string | Uint8Array) {
  const start = typeof data === 'string' ? data.indexOf(',') + 1 : 0
  const bytes =
    typeof data === 'string'
      ? Uint8Array.from(atob(data.slice(start, start + 32)), (x) => x.charCodeAt(0))
      : data
  if (bytes.byteLength < 24) throw new Error('PNG 图片不完整。')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(12) !== 0x49484452
  )
    throw new Error('PNG 图片格式错误。')
  const pixels = view.getUint32(16) * view.getUint32(20)
  if (!pixels || pixels > 6_000_000) throw new Error('PNG 插图尺寸异常或超过 600 万像素，请缩小后再导出。')
}

export class Book {
  readonly pages: Surface[] = []
  readonly fonts = new Map<number, PDFFont>()
  readonly #coverage = new Map<number, number>()
  readonly #glyphs = new Map<string, Glyph>()
  readonly #absent = new Set<string>()
  #images = new Map<string, Promise<PDFImage>>()
  #manifest!: Manifest
  #math?: Promise<string>
  constructor(
    readonly pdf: PDFDocument,
    readonly job: Job,
    readonly signal?: AbortSignal,
  ) {
    pdf.registerFontkit(fontkit)
  }
  async init(text: Iterable<string>, options?: { textLayerOnly?: boolean }) {
    const manifest = (this.#manifest = (await (
      await resource('index.json', this.signal)
    ).json()) as Manifest)
    if (manifest.version !== 1 || !manifest.parts.length) throw new Error('当前版本的离线字体不兼容。')
    manifest.parts.forEach((item, index) => {
      for (const [a, b] of item.ranges) for (let i = a; i <= b; i++) this.#coverage.set(i, index)
    })
    const needed = new Map<number, Set<string>>()
    const missing = new Set<string>()
    let count = 0
    const consider = (value: string) => {
      for (const symbol of value) {
        if (++count > 900000) throw new Error('内容较长，请按章节或工作表范围分批导出。')
        if (/[\p{Cc}\uFE0F\u200D]/u.test(symbol)) continue
        const id = this.#coverage.get(code(symbol))
        if (id === undefined) {
          missing.add(symbol)
          continue
        }
        let set = needed.get(id)
        if (!set) needed.set(id, (set = new Set()))
        set.add(symbol)
      }
    }
    if (options?.textLayerOnly) consider(' ')
    else
      consider(
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz 0123456789!?.,:;()[]{}<>+#-*/$%=~_|@^\\\'"•　–—…、。，：；“”·（）〔〕第页共图片表目录注释参考文献续分栏至行列空缺失项目数据示例',
      )
    for (const item of text) consider(item)
    let done = 0
    for (const [id, characters] of needed) {
      await this.job.step('加载本机字体', done++, needed.size)
      const slice = manifest.parts[id]
      if (!/^noto-\d{3}\.bin$/.test(slice.file)) throw new Error('字体分片名称无效。')
      const payload = await binary(slice.file, slice.sha256, this.signal)
      this.job.check()
      const font = await this.pdf.embedFont(payload, {
        subset: true,
        customName: 'LYNoto' + id,
        features: { liga: false, kern: false, clig: false },
      })
      this.fonts.set(id, font)
      const coverage = new Set(font.getCharacterSet())
      for (const value of characters) {
        if (!coverage.has(code(value))) {
          missing.add(value)
          continue
        }
        const width = font.widthOfTextAtSize(value, 1)
        const encoded = font.encodeText(value).toString().slice(1, -1)
        if (!encoded || !Number.isFinite(width) || (width <= 0 && value.trim())) {
          missing.add(value)
          continue
        }
        this.#glyphs.set(value, { face: id, width, encoded })
      }
    }
    // Invisible OCR layers never draw fallback images or substitute guessed glyphs.
    if (options?.textLayerOnly) return
    if (missing.size > 240)
      throw new Error('有较多字形未被本地字体覆盖。请分段导出或换用支持该文字的文档工具。')
    let at = 0
    for (const char of missing) {
      await this.job.step('处理特殊字符', at++, missing.size)
      if (!char.trim()) {
        this.#glyphs.set(char, { width: char === '　' ? 1 : 0.34 })
        continue
      }
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 104
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('当前设备不能绘制特殊字符。')
      ctx.fillStyle = bodyInk
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '80px "Microsoft YaHei","Noto Serif CJK SC",sans-serif'
      ctx.fillText(char, 52, 56, 100)
      this.#glyphs.set(char, { width: 1, fallback: await this.image(canvas.toDataURL('image/png')) })
    }
    if (missing.size)
      this.job.warn(
        '本机字体未覆盖 ' +
          missing.size +
          ' 种字符，已尝试使用系统字形转为图片。请核对显示，图片部分不能搜索。示例 ' +
          [...missing].slice(0, 8).join(' '),
      )
  }
  canEncode(char: string) {
    return !!this.#glyphs.get(char)?.encoded
  }
  glyph(char: string): Glyph {
    const result = this.#glyphs.get(char)
    if (result) return result
    if (/[\u200D\uFE0F]/u.test(char)) return { width: 0 }
    this.#absent.add(char)
    return this.#glyphs.get('?')!
  }
  measure(text: string, size: number) {
    let width = 0
    for (const ch of text) width += this.glyph(ch).width
    return width * size
  }
  newPage(width: number, height: number) {
    if (this.pages.length >= 400) throw new Error('PDF 超过 400 页，请缩小范围或按章节导出。')
    this.job.check()
    const page = new Surface(this, this.pdf.addPage([width, height]), width, height)
    this.pages.push(page)
    return page
  }
  mathStyle() {
    return (this.#math ??= binary('math.bin', this.#manifest.math, this.signal).then((bytes) =>
      new TextDecoder().decode(bytes),
    ))
  }
  async image(data: string | Uint8Array): Promise<PDFImage> {
    if (typeof data === 'string' && !/^data:image\/(?:png|jpeg|jpg);base64,/i.test(data))
      throw new Error('仅支持本机 PNG 和 JPEG 图片。')
    if (data.length > 22_000_000) throw new Error('插图过大，请缩小后再导出。')
    const cached = typeof data === 'string' ? this.#images.get(data) : undefined
    if (cached) return cached
    const png = typeof data === 'string' ? /^data:image\/png/i.test(data) : data[0] === 137
    if (png) checkPng(data)
    const job = (png ? this.pdf.embedPng(data) : this.pdf.embedJpg(data)).then(async (image) => {
      // pdf-lib discards the original pixel buffers after embedding.
      await image.embed()
      return image
    })
    if (typeof data === 'string') this.#images.set(data, job)
    return job
  }
  flush() {
    if (this.#absent.size)
      this.job.warn(
        '少量特殊标记无法编码，已使用问号代替。请核对 ' + [...this.#absent].slice(0, 6).join(' '),
      )
    for (const page of this.pages) page.flush()
  }
}

/** Top-left point coordinates. Store compressed content once per page, rather than retaining
 * an object per graphics operator. Only numeric coordinates and embedded glyph IDs go into streams. */
export class Surface {
  readonly #content: string[] = []
  readonly #fonts = new Set<number>()
  readonly #images = new Map<PDFImage, string>()
  constructor(
    readonly book: Book,
    readonly page: PDFPage,
    readonly width: number,
    readonly height: number,
  ) {}
  rect(x: number, top: number, w: number, h: number, fill: string, border?: string) {
    this.#content.push(
      'q ' +
        ink(fill) +
        ' rg ' +
        (border ? ink(border) + ' RG 0.5 w ' : '') +
        [x, this.height - top - h, w, h].map(fmt).join(' ') +
        ' re ' +
        (border ? 'B' : 'f') +
        ' Q',
    )
  }
  line(x1: number, y1: number, x2: number, y2: number, color: string, width = 1) {
    this.#content.push(
      'q ' +
        ink(color) +
        ' RG ' +
        fmt(width) +
        ' w ' +
        fmt(x1) +
        ' ' +
        fmt(this.height - y1) +
        ' m ' +
        fmt(x2) +
        ' ' +
        fmt(this.height - y2) +
        ' l S Q',
    )
  }
  ellipse(x: number, y: number, w: number, h: number, color: string) {
    const cx = x + w / 2,
      cy = this.height - y - h / 2,
      rx = w / 2,
      ry = h / 2,
      k = 0.55228475
    const v = (...n: number[]) => n.map(fmt).join(' ')
    this.#content.push(
      'q ' + ink(color) + ' rg ' + v(cx + rx, cy) + ' m',
      v(cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry) + ' c',
      v(cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy) + ' c',
      v(cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry) + ' c',
      v(cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy) + ' c f Q',
    )
  }
  image(image: PDFImage, x: number, top: number, w: number, h: number) {
    let key = this.#images.get(image)
    if (!key) {
      key = 'LYImage' + this.#images.size
      this.page.node.setXObject(PDFName.of(key), image.ref)
      this.#images.set(image, key)
    }
    this.#content.push(
      'q ' +
        fmt(w) +
        ' 0 0 ' +
        fmt(h) +
        ' ' +
        fmt(x) +
        ' ' +
        fmt(this.height - top - h) +
        ' cm /' +
        key +
        ' Do Q',
    )
  }
  text(
    text: string,
    x: number,
    top: number,
    size: number,
    color = bodyInk,
    bold = false,
    hidden = false,
    stretch = 1,
  ) {
    let id: number | undefined,
      buffer = '',
      left = x
    const rgb = ink(color)
    const commands = [
      'q ' +
        rgb +
        ' rg ' +
        (bold ? rgb + ' RG ' + fmt(size * 0.022) + ' w ' : '') +
        'BT ' +
        (hidden ? '3' : bold ? '2' : '0') +
        ' Tr',
    ]
    const flush = () => {
      if (buffer && id !== undefined) {
        if (!this.#fonts.has(id)) {
          this.page.node.setFontDictionary(PDFName.of('LY' + id), this.book.fonts.get(id)!.ref)
          this.#fonts.add(id)
        }
        commands.push(
          '/LY' +
            id +
            ' ' +
            fmt(size) +
            ' Tf ' +
            fmt(stretch) +
            ' 0 0 1 ' +
            fmt(left) +
            ' ' +
            fmt(this.height - top - size * 0.88) +
            ' Tm <' +
            buffer +
            '> Tj',
        )
      }
      buffer = ''
    }
    for (const char of text) {
      const glyph = this.book.glyph(char)
      if (glyph.face !== id) {
        flush()
        left = x
        id = glyph.face
      }
      if (glyph.fallback && !hidden) this.image(glyph.fallback, x, top, size, size)
      if (glyph.encoded) buffer += glyph.encoded
      x += glyph.width * size * stretch
    }
    flush()
    commands.push('ET Q')
    this.#content.push(commands.join('\n'))
    return x
  }
  flush() {
    if (!this.#content.length) return
    const ctx = this.book.pdf.context
    this.page.node.addContentStream(ctx.register(ctx.flateStream(this.#content.join('\n') + '\n')))
    this.#content.length = 0
  }
}

import { commitParts, readData, readParts } from '../../core/storage'
import { type Figure, uid } from '../model'
import { budget, isFigure } from '../media'
import { labels, limits, themes, type Block, type BlockType, type Poster, type ThemeName } from './model'

const signature = 'lingyuan.academic-poster'
const rootOf = (scope: string) => 'studio/poster/1/' + encodeURIComponent(scope)
export type Entry = {
  id: string
  paper: string
  alias?: string
  stamp: string
  updated: number
  title: string
  caption: string
}
export const list = (scope: string) => readData<Entry[]>(rootOf(scope), [])

function invalid(): never {
  throw new Error('海报源文件格式不正确或版本较新，请保留原件。')
}
function object(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : invalid()
}
function string(value: unknown, limit: number): string {
  return typeof value === 'string' &&
    value.length <= limit &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\p{Surrogate}]/u.test(value)
    ? value
    : invalid()
}
const choice = <T extends string>(value: unknown, options: T[]): T =>
  options.includes(value as T) ? (value as T) : invalid()
const bool = (value: unknown) => (typeof value === 'boolean' ? value : invalid())

/** Deserialize known fields only. An exchange file has no account, project or storage identifiers. */
export function unpack(raw: unknown): Poster {
  const archive = object(raw)
  if (archive.format !== signature || archive.version !== 1) invalid()
  const p = object(archive.poster)
  if (!Array.isArray(p.blocks) || p.blocks.length > limits.blocks) invalid()
  if (typeof p.size !== 'number' || !Number.isInteger(p.size) || p.size < 20 || p.size > 42) invalid()
  if (
    typeof p.titleSize !== 'number' ||
    !Number.isInteger(p.titleSize) ||
    p.titleSize < 50 ||
    p.titleSize > 96
  )
    invalid()
  const images: Figure[] = []
  const readImage = (value: unknown): Figure => {
    if (
      !isFigure(value) ||
      !Number.isInteger(value.height) ||
      !Number.isInteger(value.width) ||
      value.width * value.height > 6_000_000 ||
      !/^[\da-z+/]+={0,2}$/i.test(value.data.slice(value.data.indexOf(',') + 1))
    )
      invalid()
    const image = { data: value.data, width: value.width, height: value.height, format: value.format }
    budget(images, image)
    images.push(image)
    return image
  }
  const blocks = p.blocks.map((raw): Block => {
    const row = object(raw)
    const kind = choice(row.kind, Object.keys(labels) as BlockType[])
    if (
      typeof row.imageWidth !== 'number' ||
      !Number.isInteger(row.imageWidth) ||
      row.imageWidth < 20 ||
      row.imageWidth > 100
    )
      invalid()
    return {
      id: uid(),
      kind,
      heading: string(row.heading, limits.heading),
      body: kind === 'image' ? '' : string(row.body, limits.body),
      caption: string(row.caption, limits.caption),
      origin: string(row.origin, limits.origin),
      referenceSection: kind === 'text' && row.referenceSection === true ? true : undefined,
      image: kind === 'image' ? readImage(row.image) : undefined,
      placement: choice(row.placement, ['flow', 'next', 'full']),
      depth: choice(row.depth, ['small', 'medium', 'large']),
      imageWidth: row.imageWidth,
      emphasis: bool(row.emphasis),
      scale: choice(row.scale, ['small', 'normal', 'large']),
    }
  })
  return {
    format: choice(p.format, ['A0', 'A1']),
    direction: choice(p.direction, ['portrait', 'landscape']),
    columns: choice(p.columns, ['auto', '2', '3', '4']),
    theme: choice(p.theme, Object.keys(themes) as ThemeName[]),
    masthead: choice(p.masthead, ['banner', 'plain']),
    numbered: bool(p.numbered),
    ornament: bool(p.ornament),
    size: p.size,
    titleSize: p.titleSize,
    title: string(p.title, limits.title),
    subtitle: string(p.subtitle, limits.subtitle),
    venue: string(p.venue, limits.venue),
    byline: string(p.byline, limits.byline),
    lead: string(p.lead, limits.lead),
    footer: string(p.footer, limits.footer),
    qr: string(p.qr, limits.qr),
    badge: p.badge ? readImage(p.badge) : undefined,
    blocks,
    demo: bool(p.demo),
  }
}
export function pack(poster: Poster) {
  const picture = (image?: Figure) =>
    image && { width: image.width, height: image.height, data: image.data, format: image.format }
  const archive = {
    format: signature,
    version: 1,
    poster: {
      ...poster,
      badge: picture(poster.badge),
      blocks: poster.blocks.map(({ id: _id, image, ...rest }) => ({ ...rest, image: picture(image) })),
    },
  }
  unpack(archive)
  return archive
}
export const imagesOf = (poster: Poster) =>
  [poster.badge, ...poster.blocks.map((b) => b.image)].filter((x): x is Figure => !!x)
export function checkCapacity(p: Poster) {
  if (p.blocks.length > limits.blocks)
    throw new Error(`单张海报最多 ${limits.blocks} 个区块，请合并文字或减少选材。`)
  if (
    p.blocks.some(
      (b) =>
        b.heading.length > limits.heading ||
        b.body.length > limits.body ||
        b.caption.length > limits.caption ||
        b.origin.length > limits.origin,
    )
  )
    throw new Error('所选标题或正文过长，请缩小选区后重试。')
  const images: Figure[] = []
  for (const img of imagesOf(p)) {
    if (!isFigure(img) || img.width * img.height > 6_000_000)
      throw new Error('图片过大或格式有误，请选择较小的 PNG 或 JPEG。')
    budget(images, img)
    images.push(img)
  }
}
export async function openPoster(scope: string, entry: Entry) {
  const root = rootOf(scope)
  if (!(await list(scope)).some((row) => row.id === entry.id && row.stamp === entry.stamp))
    throw new Error('记录已在其他窗口更新或删除，请重新打开「本机海报」。')
  const archive = (await readParts(root, [entry.stamp])).get(entry.stamp)
  return unpack(archive)
}
async function exclusive<T>(scope: string, task: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request(rootOf(scope), task) : task()
}
export async function savePoster(
  scope: string,
  paper: string,
  poster: Poster,
  previous?: Entry,
  alias?: string,
) {
  checkCapacity(poster)
  const archive = pack(poster)
  return exclusive(scope, async () => {
    const entries = await list(scope)
    if (previous && !entries.some((e) => e.id === previous.id && e.stamp === previous.stamp))
      throw new Error('这份海报已在其他窗口保存或删除，请另存一份以保留当前修改。')
    const current: Entry = {
      id: previous?.id ?? uid(),
      paper: previous?.paper ?? paper,
      alias: alias?.trim() || previous?.alias,
      stamp: uid(),
      updated: Date.now(),
      title: poster.title.trim() || '未命名海报',
      caption:
        poster.format +
        (poster.direction === 'portrait' ? ' 竖版' : ' 横版') +
        ' · ' +
        poster.blocks.length +
        ' 个区块',
    }
    const next = [current, ...entries.filter((e) => e.id !== current.id)]
    const writes = new Map<string, unknown | null>([[current.stamp, archive]])
    if (previous) writes.set(previous.stamp, null)
    await commitParts(rootOf(scope), next, writes)
    return { current, entries: next }
  })
}
export async function deletePoster(scope: string, entry: Entry) {
  return exclusive(scope, async () => {
    const entries = await list(scope)
    if (!entries.some((e) => e.id === entry.id && e.stamp === entry.stamp))
      throw new Error('海报已更新，请重新打开列表后再删除。')
    const next = entries.filter((e) => e.id !== entry.id)
    await commitParts(rootOf(scope), next, new Map([[entry.stamp, null]]))
    return next
  })
}

/** Check the intrinsic dimensions in a supported raster container before decoding a local file. */
function dimensions(bytes: Uint8Array) {
  const high = (at: number) => bytes[at] * 256 + bytes[at + 1]
  if (
    bytes.length >= 24 &&
    high(0) === 0x8950 &&
    high(2) === 0x4e47 &&
    high(4) === 0x0d0a &&
    high(6) === 0x1a0a &&
    high(12) === 0x4948 &&
    high(14) === 0x4452
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    return { width: view.getUint32(16), height: view.getUint32(20), format: 'png' as const }
  }
  if (high(0) === 0xffd8) {
    let pos = 2
    while (pos + 8 < bytes.length && bytes[pos] === 255) {
      while (bytes[pos] === 255) pos++
      const type = bytes[pos++]
      const length = high(pos)
      if (type === 0xda || length < 2 || pos + length > bytes.length) break
      if (type === 0xc0 || type === 0xc1 || type === 0xc2)
        return { width: high(pos + 5), height: high(pos + 3), format: 'jpg' as const }
      pos += length
    }
  }
  throw new Error('请选择完整的 PNG 或 JPEG 图片。')
}
async function decode(bytes: Uint8Array, expected?: Figure) {
  const { width, height, format } = dimensions(bytes)
  if (!width || !height || width > 12000 || height > 12000 || width * height > 24_000_000)
    throw new Error('图片超过 2400 万像素或边长超过 12000，请先缩小。')
  if (expected && (format !== expected.format || width !== expected.width || height !== expected.height))
    throw new Error('海报图片与标记的尺寸不一致，请重新导出源文件。')
  return createImageBitmap(
    new Blob([new Uint8Array(bytes)], { type: format === 'png' ? 'image/png' : 'image/jpeg' }),
  )
}

export async function readPhoto(file: File): Promise<Figure> {
  if (file.size > 14 * 1024 * 1024) throw new Error('单张图片请控制在 14 MB 以内。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const bitmap = await decode(bytes)
  try {
    const { width: w, height: h } = bitmap
    const factor = Math.min(1, 4096 / Math.max(w, h), Math.sqrt(6_000_000 / (w * h)))
    const width = Math.max(1, Math.floor(w * factor)),
      height = Math.max(1, Math.floor(h * factor))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const layer = canvas.getContext('2d')
    if (!layer) throw new Error('无法在此设备处理图片。')
    layer.imageSmoothingQuality = 'high'
    layer.drawImage(bitmap, 0, 0, width, height)
    const format = bytes[0] === 137 ? 'png' : 'jpg'
    const data = canvas.toDataURL(format === 'png' ? 'image/png' : 'image/jpeg', 0.95)
    const image: Figure = { data, width, height, format }
    if (!isFigure(image)) throw new Error('图片占用较大，请转换为 JPEG 或缩小后重试。')
    return image
  } finally {
    bitmap.close()
  }
}
export async function readPoster(file: File) {
  if (file.size > 24 * 1024 * 1024) throw new Error('海报源文件不能超过 24 MB。')
  let raw: unknown
  try {
    raw = JSON.parse(await file.text())
  } catch {
    invalid()
  }
  const poster = unpack(raw)
  for (const img of imagesOf(poster)) {
    const binary = atob(img.data.slice(img.data.indexOf(',') + 1))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const bmp = await decode(bytes, img)
    try {
      if (bmp.width !== img.width || bmp.height !== img.height) invalid()
    } finally {
      bmp.close()
    }
  }
  return poster
}

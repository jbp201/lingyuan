import { platform } from '../../platform'
import type { Mask, Rotation, ScanPage } from '../contract'
import { rotate } from '../geometry'
import { renderScan } from '../images'
import { maskBox, masks } from '../marks'
import { initialGrid, normalize, overlaps, type Input } from './grid'
import { rulings, type Grid, type Rect } from './rulings'

export type TablePage = {
  image: Blob
  source: Input
  grid: Grid
  rotation: Rotation
  ruled: boolean
}
export function rotatedMask({ from: a, to: b }: Mask, turns: Rotation): Mask {
  const [from, , to] = rotate([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], turns)
  return { kind: 'mask', from, to }
}
const encode = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('无法生成识别图，请缩小裁切范围。'))),
      'image/png',
    )
  })

/** Work exclusively from the flattened, corrected scan. The scanner's original and its
 * saved text are never passed to the grid editor or used as an OCR fallback. */
export async function readTable(
  scope: string,
  page: ScanPage,
  rotation: Rotation,
  signal: AbortSignal,
  status: (text: string) => void,
): Promise<TablePage> {
  const recognize = platform.recognizeLayout
  if (!recognize) throw new Error('请在 Windows 或 Android 客户端打开本机识表。')
  status('正在校正扫描页')
  const scanned = await renderScan(scope, page, 'ocr', signal)
  signal.throwIfAborted()
  const bitmap = await createImageBitmap(scanned.blob)
  const canvas = document.createElement('canvas')
  const scale = Math.min(
    1,
    2500 / Math.max(bitmap.width, bitmap.height),
    Math.sqrt(5000000 / (bitmap.width * bitmap.height)),
  )
  const w = Math.max(1, Math.round(bitmap.width * scale)),
    h = Math.max(1, Math.round(bitmap.height * scale))
  const width = (canvas.width = rotation % 2 ? h : w)
  const height = (canvas.height = rotation % 2 ? w : h)
  let preview: Blob, bytes: Uint8Array, rules: Grid
  const regions = masks(page.marks).map((m) => rotatedMask(m, rotation))
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    try {
      if (!ctx) throw new Error('本机无法打开识表画布。')
      signal.throwIfAborted()
      ctx.translate(width / 2, height / 2)
      ctx.rotate((rotation * Math.PI) / 2)
      ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
    } finally {
      bitmap.close()
    }
    ctx.resetTransform()
    preview = rotation ? await encode(canvas) : scanned.blob
    signal.throwIfAborted()
    status('正在查找表格线')
    // Black redaction bars can look like borders. Keep them black in the visible preview
    // but clear their already redacted pixels from the recognition image.
    ctx.fillStyle = '#fff'
    for (const m of regions) {
      const b = maskBox(m, width, height)
      ctx.fillRect(b.left, b.top, b.right - b.left, b.bottom - b.top)
    }
    const pixels = ctx.getImageData(0, 0, width, height)
    rules = rulings(pixels)
    ctx.putImageData(pixels, 0, 0)
    bytes = new Uint8Array(await (await encode(canvas)).arrayBuffer())
  } finally {
    canvas.width = canvas.height = 0
  }
  signal.throwIfAborted()
  status('正在本机识别单元格')
  const layout = await recognize(bytes)
  signal.throwIfAborted()
  const source = normalize(
    layout,
    regions.map(({ from, to }) => ({ x0: from.x, y0: from.y, x1: to.x, y1: to.y })),
  )
  const grid = initialGrid(source, rules)
  return { image: preview, source, grid, rotation, ruled: rules.x.length > 1 || rules.y.length > 1 }
}

/** Retry an isolated cell on the visible flattened copy, leaving the draft intact. */
export async function readCell(page: TablePage, rect: Rect, signal: AbortSignal) {
  const read = platform.recognizeText
  if (!read || page.source.masks.some((m) => overlaps(m, rect))) throw new Error('此格无法单独识别。')
  const bitmap = await createImageBitmap(page.image)
  const canvas = document.createElement('canvas')
  let bytes: Uint8Array
  try {
    signal.throwIfAborted()
    const width = (rect.x1 - rect.x0) * bitmap.width
    const height = (rect.y1 - rect.y0) * bitmap.height
    if (Math.min(width, height) < 10) throw new Error('此格过小，请先调整分隔线。')
    const inset = Math.min(7, Math.max(1, Math.min(width, height) * 0.045))
    const scale = Math.min(3, 1400 / Math.max(width, height))
    const w = Math.max(1, Math.round((width - 2 * inset) * scale))
    const h = Math.max(1, Math.round((height - 2 * inset) * scale))
    canvas.width = w + 40
    canvas.height = h + 40
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('本机无法打开单元格图像。')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, w + 40, h + 40)
    ctx.drawImage(
      bitmap,
      rect.x0 * bitmap.width + inset,
      rect.y0 * bitmap.height + inset,
      width - 2 * inset,
      height - 2 * inset,
      20,
      20,
      w,
      h,
    )
    bytes = new Uint8Array(await (await encode(canvas)).arrayBuffer())
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
  signal.throwIfAborted()
  const text = await read(bytes)
  signal.throwIfAborted()
  return text
}

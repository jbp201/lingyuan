import type { Mask, Point, ScanMark } from '../scan/contract'
import { paintMarks } from '../scan/marks'
import { decodePhoto } from './album-source'
import { picture, type Picture } from './photo-images'

export type Region = { crop?: Mask; marks: ScanMark[] }
const edge = 3100
const pixels = 6_000_000

function surface(width: number, height: number, alpha = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha, willReadFrequently: alpha })
  if (!ctx) throw Error('图片缓冲区不足。请关闭其他应用后重试。')
  return ctx
}

function release(ctx: CanvasRenderingContext2D) {
  ctx.canvas.width = ctx.canvas.height = 0
}

function bounds(crop: Mask | undefined, w: number, h: number) {
  const left = crop ? Math.ceil(crop.from.x * w) : 0
  const top = crop ? Math.ceil(crop.from.y * h) : 0
  const right = crop ? Math.floor(crop.to.x * w) : w
  const bottom = crop ? Math.floor(crop.to.y * h) : h
  const width = right - left
  const height = bottom - top
  if (!(left >= 0 && top >= 0 && right <= w && bottom <= h && width >= 16 && height >= 16))
    throw Error('选区太小，请保留更大的范围。')
  const factor = Math.min(1, edge / Math.max(width, height), Math.sqrt(pixels / (width * height)))
  const dw = Math.floor(factor * width)
  const dh = Math.floor(factor * height)
  if (Math.min(dw, dh) < 16) throw Error('选区过窄，请扩大短边。')
  return { left, top, width, height, dw, dh }
}

function cover(
  ctx: CanvasRenderingContext2D,
  area: ReturnType<typeof bounds>,
  marks: ScanMark[],
  w: number,
  h: number,
) {
  if (!marks.length) return
  const { left, top, width, height, dw, dh } = area
  const point = (p: Point) => ({ x: (p.x * w - left) / width, y: (p.y * h - top) / height })
  const strokes = marks.map((m): ScanMark =>
    m.kind === 'mask'
      ? { kind: 'mask', from: point(m.from), to: point(m.to) }
      : {
          kind: 'ink',
          points: m.points.map(point),
          color: '#000',
          width: (m.width * Math.min(w, h) * Math.max(dw / width, dh / height) + 2) / Math.min(dw, dh),
        },
  )
  const layer = surface(dw, dh, true)
  try {
    paintMarks(layer, strokes)
    // Replace even partially covered antialiased pixels. Work in strips to avoid
    // a second full-size RGBA allocation on a phone.
    for (let y = 0; y < dh; y += 128) {
      const band = layer.getImageData(0, y, dw, Math.min(128, dh - y))
      const data = band.data
      for (let i = 3; i < data.length; i += 4) if (data[i]) data[i] = 255
      layer.putImageData(band, 0, y)
    }
    ctx.drawImage(layer.canvas, 0, 0)
  } finally {
    release(layer)
  }
}

function encode(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob?.size ? resolve(blob) : reject(Error('未能生成处理后的图片，请重试。'))),
      'image/png',
    ),
  )
}

/** Bake only the kept pixels into a fresh flat bitmap. The result has no edit
 * layers, original metadata, OCR text or pointer back to the gallery source. */
export async function bakeRegion(photo: Picture, region: Region, signal: AbortSignal): Promise<Picture> {
  if (!region.crop && !region.marks.length) throw Error('请先框选区域或遮挡内容。')
  const { bitmap } = await decodePhoto(photo.source, signal, false)
  const turn = photo.rotation
  const w = turn % 2 ? bitmap.height : bitmap.width
  const h = turn % 2 ? bitmap.width : bitmap.height
  let target: CanvasRenderingContext2D | undefined
  let file: File
  let released = false
  try {
    const area = bounds(region.crop, w, h)
    const { left, top, width, height, dw, dh } = area
    const x = turn === 0 ? left : turn === 1 ? top : turn === 2 ? w - left - width : h - top - height
    const y = turn === 0 ? top : turn === 1 ? w - left - width : turn === 2 ? h - top - height : left
    const ctx = (target = surface(dw, dh))
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, dw, dh)
    ctx.save()
    ctx.translate(dw / 2, dh / 2)
    ctx.rotate((turn * Math.PI) / 2)
    // No interpolation with pixels outside the selected or covered region.
    ctx.imageSmoothingEnabled = false
    const rw = turn % 2 ? dh : dw
    const rh = turn % 2 ? dw : dh
    ctx.drawImage(
      bitmap,
      x,
      y,
      turn % 2 ? height : width,
      turn % 2 ? width : height,
      -rw / 2,
      -rh / 2,
      rw,
      rh,
    )
    ctx.restore()
    bitmap.close()
    released = true
    signal.throwIfAborted()
    cover(ctx, area, region.marks, w, h)
    const flattened = await encode(ctx.canvas)
    signal.throwIfAborted()
    file = new File([flattened], '已处理照片.png', { type: 'image/png' })
  } finally {
    if (!released) bitmap.close()
    if (target) release(target)
  }
  const clean = await picture(file, signal)
  return {
    ...clean,
    cropped: !!region.crop || photo.cropped,
    masked: !!region.marks.length || photo.masked,
    selected: photo.selected,
  }
}

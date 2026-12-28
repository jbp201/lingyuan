import type { ProcessInput, Raster, Rotation, ScanPage } from './contract'
import { detectPaper } from './detect'
import { entire } from './geometry'
import { masks, paintMarks } from './marks'
import { processPage } from './raster'
import { partCount, sourceImage, storeSource } from './sources'

export const acceptedImages = 'image/jpeg,image/png,image/webp,image/bmp,image/avif,image/heic,image/heif'
const fileError = '无法解码图片，请选择完整的 JPG、PNG 或 WebP 图片。'

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('无法分配图像缓冲区，请关闭占用内存的其他应用再试。')
  return context
}

function resize(bitmap: ImageBitmap, rotation: Rotation, max: number) {
  const scale = Math.min(
    1,
    max / Math.max(bitmap.width, bitmap.height),
    Math.sqrt(6000000 / (bitmap.width * bitmap.height)),
  )
  const w = Math.max(2, Math.round(scale * bitmap.width)),
    h = Math.max(2, Math.round(scale * bitmap.height))
  const ctx = surface(rotation % 2 ? h : w, rotation % 2 ? w : h)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2)
  ctx.rotate((rotation * Math.PI) / 2)
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
  return ctx
}

function pixels(ctx: CanvasRenderingContext2D): Raster {
  const { width, height } = ctx.canvas
  return { width, height, pixels: ctx.getImageData(0, 0, width, height).data }
}

function release(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

function encode(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('导出图像失败，请尝试较小尺寸。'))),
      'image/jpeg',
      quality,
    )
  })
}

async function bitmapOf(blob: Blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(fileError)
  }
}

export async function importPage(
  scope: string,
  file: File,
  signal: AbortSignal,
  fromPdf = false,
): Promise<ScanPage> {
  if (file.size > 40 * 1024 * 1024) throw new Error('单张图片不能超过 40 MB。')
  if (
    !file.size ||
    (file.type &&
      !acceptedImages.split(',').includes(file.type) &&
      !/\.(?:jpe?g|png|webp|bmp|avif|heic|heif)$/i.test(file.name))
  )
    throw new Error(fileError)
  const bitmap = await bitmapOf(file)
  const id = crypto.randomUUID()
  let page: ScanPage
  try {
    if (bitmap.width < 16 || bitmap.height < 16) throw new Error('图片过小，无法作为扫描页。')
    let detected: ScanPage['detected']
    if (!fromPdf) {
      const small = resize(bitmap, 0, 320)
      detected = detectPaper(pixels(small))
      release(small.canvas)
    }
    const thumb = resize(bitmap, 0, 192)
    page = {
      id,
      name: file.name,
      type: file.type,
      parts: partCount(file),
      width: bitmap.width,
      height: bitmap.height,
      thumb: thumb.canvas.toDataURL('image/jpeg', 0.76),
      corners: detected ?? entire(),
      detected,
      rotation: 0,
      filter: 'original',
      text: '',
    }
    release(thumb.canvas)
  } finally {
    bitmap.close()
  }
  await storeSource(scope, page, file, signal)
  return page
}

async function workerRender(input: ProcessInput, signal: AbortSignal): Promise<Raster> {
  signal.throwIfAborted()
  if (typeof Worker === 'undefined') return processPage(input)
  let worker: Worker
  try {
    worker = new Worker(new URL('./processor.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return processPage(input)
  }
  return new Promise<Raster>((resolve, reject) => {
    let sent = false
    const finish = () => {
      worker.terminate()
      signal.removeEventListener('abort', stop)
    }
    const stop = () => {
      finish()
      reject(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
    worker.onmessage = (event: MessageEvent<Raster | 'ready'>) => {
      if (event.data === 'ready') {
        sent = true
        worker.postMessage(input, [input.pixels.buffer])
      } else {
        finish()
        resolve(event.data)
      }
    }
    worker.onerror = () => {
      finish()
      if (!sent) {
        try {
          resolve(processPage(input))
        } catch (error) {
          reject(error)
        }
      } else reject(new Error('页面校正失败，请调整四角后重试。'))
    }
  })
}
export interface RenderedImage {
  width: number
  height: number
  blob: Blob
}
export type RenderMode = 'crop' | 'preview' | 'print' | 'compact' | 'ocr' | 'thumbnail'
const limits: Record<RenderMode, number> = {
  thumbnail: 420,
  crop: 1600,
  preview: 1560,
  print: 3100,
  compact: 1700,
  ocr: 2760,
}

export async function renderScan(
  scope: string,
  page: ScanPage,
  mode: RenderMode,
  signal: AbortSignal,
): Promise<RenderedImage> {
  const source = await sourceImage(scope, page, signal)
  signal.throwIfAborted()
  const bitmap = await bitmapOf(source)
  let ctx: CanvasRenderingContext2D
  try {
    signal.throwIfAborted()
    ctx = resize(bitmap, page.rotation, limits[mode])
  } finally {
    bitmap.close()
  }
  try {
    if (mode !== 'crop' || page.marks?.length) {
      const input = { ...pixels(ctx), corners: page.corners, filter: page.filter, masks: masks(page.marks) }
      release(ctx.canvas)
      const out = await workerRender(input, signal)
      signal.throwIfAborted()
      ctx = surface(out.width, out.height)
      ctx.putImageData(new ImageData(out.pixels, out.width, out.height), 0, 0)
      if (page.marks?.length) paintMarks(ctx, page.marks)
    }
    signal.throwIfAborted()
    const blob = await encode(ctx.canvas, mode === 'compact' ? 0.8 : mode === 'ocr' ? 0.96 : 0.92)
    signal.throwIfAborted()
    return { width: ctx.canvas.width, height: ctx.canvas.height, blob }
  } finally {
    release(ctx.canvas)
  }
}

export async function thumbnail(scope: string, page: ScanPage, signal: AbortSignal) {
  const view = page.marks?.length
    ? page
    : { ...page, corners: entire(), rotation: 0 as const, filter: 'original' as const }
  const image = await renderScan(scope, view, 'thumbnail', signal)
  const bitmap = await bitmapOf(image.blob)
  try {
    signal.throwIfAborted()
    const thumb = resize(bitmap, 0, 192)
    const url = thumb.canvas.toDataURL('image/jpeg', 0.8)
    release(thumb.canvas)
    return url
  } finally {
    bitmap.close()
  }
}

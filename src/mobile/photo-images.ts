import { id } from '../core/app'
import { asMaterial } from '../core/material'
import type { Attachment } from '../core/types'
import { platform } from '../platform'

export const maxPhotos = 20
const MiB = 1024 * 1024
const imageBudget = 24 * MiB // The engine counts encoded image strings, including the data URI prefix.
const tooLarge = '草稿里的图片总量过大。请少选几张，或只加入核对文字。'

export type Picture = {
  id: string
  source: File
  rotation: number
  preview: Blob
  width: number
  height: number
  thumb: string
  selected: boolean
  words?: string
  issue?: string
  checked?: boolean
  edited?: boolean
}

function shrink(source: ImageBitmap | HTMLCanvasElement, rotation: number, limit: number) {
  const scale = Math.min(
    1,
    limit / Math.max(source.width, source.height),
    Math.sqrt(6_000_000 / (source.width * source.height)),
  )
  const w = Math.max(1, Math.round(source.width * scale))
  const h = Math.max(1, Math.round(source.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = rotation % 2 ? h : w
  canvas.height = rotation % 2 ? w : h
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw Error('图片缓冲区不足。请关闭其他应用后重试。')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotation * Math.PI) / 2)
  ctx.drawImage(source, -w / 2, -h / 2, w, h)
  return canvas
}

function encode(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob?.size ? resolve(blob) : reject(Error('处理图片失败，请改用较小的照片。'))),
      'image/jpeg',
      quality,
    ),
  )
}

// Decode one file at a time. Never expose its original filename or camera metadata to chat.
async function render<T>(
  source: File,
  rotation: number,
  limit: number,
  signal: AbortSignal,
  use: (canvas: HTMLCanvasElement) => Promise<T>,
) {
  signal.throwIfAborted()
  if (source.size > 50 * MiB) throw Error('单张图片不能超过 50 MB。')
  if (!source.size || source.type === 'image/svg+xml' || /\.svgz?$/i.test(source.name))
    throw Error('请选择完整的照片，例如 JPG 或 PNG。')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  } catch {
    throw Error('无法读取这张图片，请改用 JPG 或 PNG。')
  }
  let canvas: HTMLCanvasElement
  try {
    signal.throwIfAborted()
    canvas = shrink(bitmap, rotation, limit)
  } finally {
    bitmap.close()
  }
  try {
    const result = await use(canvas)
    signal.throwIfAborted()
    return result
  } finally {
    canvas.width = canvas.height = 0
  }
}

export function picture(source: File, signal: AbortSignal, rotation = 0): Promise<Picture> {
  return render(source, rotation, 1500, signal, async (canvas) => {
    const small = shrink(canvas, 0, 144)
    const thumb = small.toDataURL('image/jpeg', 0.8)
    small.width = small.height = 0
    const preview = await encode(canvas, 0.87)
    return {
      id: id(),
      source,
      rotation,
      preview,
      thumb,
      width: canvas.width,
      height: canvas.height,
      selected: true,
    }
  })
}

// Native OCR has no interrupt operation. Discard a stopped result and wait for it
// before starting another image, even when the user immediately resumes.
let reading = Promise.resolve()
export function readPicture(photo: Picture, signal: AbortSignal) {
  const task = reading.then(() => recognizePhoto(photo, signal))
  reading = task.then(
    () => {},
    () => {},
  )
  return task
}

async function recognizePhoto(photo: Picture, signal: AbortSignal) {
  signal.throwIfAborted()
  const recognize = platform.recognizeText
  if (!recognize) throw Error('此设备暂不支持本机识字。')
  const image = await render(photo.source, photo.rotation, 2760, signal, (canvas) => encode(canvas, 0.94))
  const bytes = new Uint8Array(await image.arrayBuffer())
  signal.throwIfAborted()
  const text = (await recognize(bytes)).trim()
  signal.throwIfAborted()
  if (!text) throw Error('未找到清晰文字，请调整方向或手动补写。')
  return text
}

export async function scanPicture(photo: Picture, index: number, signal: AbortSignal) {
  const blob = await render(photo.source, photo.rotation, 3100, signal, (canvas) => {
    if (Math.min(canvas.width, canvas.height) < 16) throw Error('照片尺寸太小，无法转成扫描页。')
    return encode(canvas, 0.95)
  })
  return new File([blob], '扫描页 ' + (index + 1) + '.jpg', { type: blob.type })
}

async function jpegWithin(canvas: HTMLCanvasElement, allowance: number) {
  const original = await encode(canvas, 0.92)
  if (original.size <= allowance) return original
  const scale = Math.min(1, Math.sqrt(allowance / original.size))
  const edge = Math.max(canvas.width, canvas.height)
  const small = shrink(canvas, 0, Math.max(960, edge * scale))
  try {
    const blob = await encode(small, 0.8)
    if (blob.size > allowance) throw Error(tooLarge)
    return blob
  } finally {
    small.width = small.height = 0
  }
}

export async function pictureMaterials(
  photos: Picture[],
  existing: Attachment[],
  signal: AbortSignal,
  step: (index: number) => void,
) {
  let remaining = imageBudget - existing.reduce((n, a) => n + (a.image?.length ?? 0), 0)
  const out: Attachment[] = []
  const names = new Set(existing.map((item) => item.name))
  let number = existing.filter((item) => item.image).length
  for (const [i, photo] of photos.entries()) {
    step(i)
    const perFile = Math.floor(remaining / (photos.length - i)) - 'data:image/jpeg;base64,'.length
    const maxBytes = Math.min(Math.floor(perFile / 4) * 3, 8 * MiB)
    if (maxBytes <= 0) throw Error(tooLarge)
    const blob = await render(photo.source, photo.rotation, 2400, signal, (c) => jpegWithin(c, maxBytes))
    let name = '对话照片.jpg'
    if (photos.length > 1 || number || names.has(name)) {
      do {
        name = '对话照片 ' + ++number + '.jpg'
      } while (names.has(name))
    }
    names.add(name)
    const material = await asMaterial(new File([blob], name, { type: blob.type }))
    signal.throwIfAborted()
    if (!material.image || material.image.length > remaining) throw Error(tooLarge)
    remaining -= material.image.length
    out.push(material)
  }
  return out
}

export function photoText(photos: Picture[]) {
  return photos
    .map((photo, i) => (photos.length > 1 ? '第 ' + (i + 1) + ' 张\n' : '') + (photo.words ?? ''))
    .join('\n\n')
}

export function textMaterial(photos: Picture[]): Attachment {
  if (!photos.length || photos.some((p) => !p.words?.trim()))
    throw Error('还有照片没有文字，请补写或取消选用。')
  const text = photoText(photos)
  if (text.length > 64000) throw Error('核对文字合计超过 64000 字符，请删减文字或少选几张。')
  return {
    id: id(),
    kind: 'file',
    name: photos.length === 1 ? '图片文字.txt' : '图片文字（' + photos.length + ' 张）.txt',
    text,
    size: new TextEncoder().encode(text).length,
    reuse: false,
  }
}

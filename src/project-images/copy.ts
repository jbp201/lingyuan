import { asMaterial } from '../core/material'
import type { Attachment } from '../core/types'
import type { Picture } from '../mobile/photo-images'
import { checkDimensions, inspectImage } from './format'
import { imageLimit, type ImageSnapshot } from './paths'
import type { BoundImage } from './access'

export type Loaded = { version: string; original: Picture; width: number; height: number }
const encodedLimit = 24 * 1024 * 1024
const invalid = () => Error('无法完整解码图片，请检查格式和尺寸。')
function encode(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob?.size ? resolve(blob) : reject(invalid())), type, quality),
  )
}
async function bitmap(source: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const value = await createImageBitmap(source, { imageOrientation: 'from-image' }).catch(() => {
    throw invalid()
  })
  if (signal.aborted) value.close()
  signal.throwIfAborted()
  return value
}

// A single flattened copy is used for the preview and the attachment.
// Prefer lossless text and edges on diagrams. Flatten alpha onto white to
// eliminate hidden RGB and keep the crop/cover display consistent.
async function pixels(file: File, signal: AbortSignal, expected?: ImageSnapshot) {
  const image = await bitmap(file, signal)
  const { width, height } = image
  const canvas = document.createElement('canvas')
  try {
    try {
      checkDimensions(width, height)
      if (
        expected &&
        !(
          (width === expected.width && height === expected.height) ||
          (height === expected.width && width === expected.height)
        )
      )
        throw invalid()
      const factor = Math.min(1, 2400 / Math.max(width, height), Math.sqrt(6_000_000 / (width * height)))
      canvas.width = Math.max(1, Math.floor(width * factor))
      canvas.height = Math.max(1, Math.floor(height * factor))
      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) throw invalid()
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    } finally {
      image.close()
    }
    signal.throwIfAborted()
    let copy =
      file.type === 'image/jpeg'
        ? await encode(canvas, 'image/jpeg', 0.94)
        : await encode(canvas, 'image/png')
    signal.throwIfAborted()
    if (copy.size > imageLimit) copy = await encode(canvas, 'image/jpeg', 0.9)
    signal.throwIfAborted()
    if (copy.size > imageLimit || (copy.type !== 'image/jpeg' && copy.type !== 'image/png'))
      throw Error('无法生成 8 MiB 以内的图片副本，请先缩小原图。')
    const photo: Picture = {
      id: crypto.randomUUID(),
      source: file,
      preview: copy,
      rotation: 0,
      width: canvas.width,
      height: canvas.height,
      thumb: '',
      selected: true,
    }
    return { width, height, photo }
  } finally {
    canvas.width = canvas.height = 0
  }
}
export async function loadImage(ticket: BoundImage, signal: AbortSignal): Promise<Loaded> {
  const snapshot = await ticket.read(signal)
  const { bytes } = snapshot
  if (!bytes || bytes.byteLength !== snapshot.size) throw invalid()
  const check = inspectImage(ticket.file.path, bytes)
  if (check.width !== snapshot.width || check.height !== snapshot.height || check.type !== snapshot.type)
    throw invalid()
  const source = new File([new Uint8Array(bytes)], '本机图片.' + check.type, {
    type: 'image/' + check.type,
  })
  const { width, height, photo } = await pixels(source, signal, snapshot)
  ticket.guard()
  return { width, height, original: photo, version: snapshot.version }
}
export async function processRegion(flat: Picture, signal: AbortSignal) {
  const { photo } = await pixels(flat.source, signal)
  return { ...photo, cropped: flat.cropped, masked: flat.masked }
}

export async function imageCopy(view: Picture, existing: Attachment[], signal: AbortSignal) {
  signal.throwIfAborted()
  if (existing.some((a) => a.analysis)) throw Error('本机分析表不能与普通图片混合，请单独发起。')
  if (existing.length >= 10) throw Error('每次最多加入 10 份材料，请先移除一项。')
  const { preview } = view
  const ext = preview.type === 'image/jpeg' ? '.jpg' : '.png'
  const stem = view.cropped ? '项目选区' : '项目图片'
  let name = stem + ext
  for (let i = 2; existing.some((a) => a.name === name); i++) name = stem + ' ' + i + ext
  const prepared = await asMaterial(new File([preview], name, { type: preview.type }))
  signal.throwIfAborted()
  if (
    !prepared.image ||
    existing.reduce((n, a) => n + (a.image?.length ?? 0), prepared.image.length) > encodedLimit
  )
    throw Error('草稿图片总量过大，请缩小选区或移除其他图片。')
  return { ...prepared, reuse: false }
}
export async function clipboardPNG(view: Picture, signal: AbortSignal) {
  if (view.preview.type === 'image/png') return view.preview
  const img = await bitmap(view.preview, signal)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw invalid()
    ctx.drawImage(img, 0, 0)
    const value = await encode(canvas, 'image/png')
    signal.throwIfAborted()
    return value
  } finally {
    img.close()
    canvas.width = canvas.height = 0
  }
}

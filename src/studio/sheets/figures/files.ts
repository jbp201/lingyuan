import type { Figure } from './svg'
import { perMM } from './svg'

export type Resolution = 300 | 600
export function dimensions(figure: Figure, dpi: Resolution) {
  const factor = dpi / (perMM * 25.4)
  const w = Math.round(figure.w * factor),
    h = Math.round(figure.h * factor)
  const large = w * h > 15500000 || Math.max(w, h) > 8192
  return { w, h, large }
}

function checksum(data: Uint8Array) {
  let sum = 0xffffffff
  for (const v of data) {
    sum ^= v
    for (let i = 0; i < 8; i++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0)
  }
  return (sum ^ 0xffffffff) >>> 0
}
/** Canvas usually marks PNG at 96 dpi. Replace its pHYs chunk so print
 * software recovers the chosen physical width and height. */
export function printDensity(bytes: Uint8Array, dpi: Resolution) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(12) !== 0x49484452)
    throw Error('无法识别生成的 PNG。')
  const chunk = new Uint8Array(21),
    meta = new DataView(chunk.buffer)
  meta.setUint32(0, 9)
  meta.setUint32(4, 0x70485973)
  const pixels = Math.round(dpi / 0.0254)
  meta.setUint32(8, pixels)
  meta.setUint32(12, pixels)
  meta.setUint8(16, 1)
  meta.setUint32(17, checksum(chunk.subarray(4, 17)))
  const output = new Uint8Array(bytes.length + chunk.length)
  output.set(bytes.subarray(0, 33))
  output.set(chunk, 33)
  let target = 54
  for (let i = 33; i < bytes.length;) {
    if (i + 12 > bytes.length) throw Error('PNG 文件不完整。')
    const next = i + 12 + view.getUint32(i)
    if (next > bytes.length) throw Error('PNG 图片数据不完整。')
    if (view.getUint32(i + 4) !== 0x70485973) {
      output.set(bytes.subarray(i, next), target)
      target += next - i
    }
    i = next
  }
  return output.subarray(0, target)
}
export const imageUrl = (xml: string) =>
  URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))

export async function png(figure: Figure, dpi: Resolution, signal: AbortSignal) {
  const { w, h, large } = dimensions(figure, dpi)
  if (large) throw Error('像素尺寸较大。请降低分辨率、改用较小图幅或另存 SVG。')
  signal.throwIfAborted()
  const source = figure.xml.replace(
    /width="[0-9.]+mm" height="[0-9.]+mm"/,
    'width="' + w + '" height="' + h + '"',
  )
  const url = imageUrl(source)
  const photo = new Image()
  const canvas = document.createElement('canvas')
  let stop: () => void
  try {
    await new Promise<void>((resolve, reject) => {
      stop = () => reject(signal.reason)
      signal.addEventListener('abort', stop, { once: true })
      photo.onload = () => resolve()
      photo.onerror = () => reject(new Error('无法在本机绘制 PNG，请另存 SVG。'))
      photo.src = url
    })
    signal.throwIfAborted()
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('当前设备无法分配画布，请降低分辨率。')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(photo, 0, 0, w, h)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((value) => {
        if (!value?.size) reject(new Error('PNG 生成失败，请降低分辨率。'))
        else resolve(value)
      }, 'image/png'),
    )
    signal.throwIfAborted()
    return printDensity(new Uint8Array(await blob.arrayBuffer()), dpi)
  } finally {
    signal.removeEventListener('abort', stop!)
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 1
  }
}

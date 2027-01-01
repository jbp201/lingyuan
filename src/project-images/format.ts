import { imageLimit, imageType, projectImage, type RasterHeader } from './paths'

type Size = { width: number; height: number }
const bad = (): never => {
  throw Error('图片格式不符或内容不完整，请选择静态 PNG、JPEG 或 WebP。')
}
const animated = (): never => {
  throw Error('暂不读取动画，请另存需要的一帧再选。')
}
const tag = (data: Uint8Array, i: number) =>
  String.fromCharCode(data[i], data[i + 1], data[i + 2], data[i + 3])
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength)

export function checkDimensions(width: number, height: number): Size {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) bad()
  if (width > 12000 || height > 12000 || width * height > 24_000_000)
    throw Error('图片超过 2400 万像素或单边超过 12000 像素，请先缩小。')
  return { width, height }
}

// Limit work by bytes, pixels, container boundaries and block count before
// any native decoding. A successful browser decode is still required.
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i
  for (let k = 0; k < 8; k++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})
function png(data: Uint8Array): Size {
  const file = view(data)
  if (
    data.length < 45 ||
    file.getUint32(0) !== 0x89504e47 ||
    file.getUint32(4) !== 0x0d0a1a0a ||
    tag(data, 12) !== 'IHDR' ||
    file.getUint32(8) !== 13
  )
    bad()
  const size = checkDimensions(file.getUint32(16), file.getUint32(20))
  let compressed = 0
  for (let p = 8, count = 0; p + 12 <= data.length && count++ < 65536;) {
    const len = file.getUint32(p),
      kind = tag(data, p + 4),
      end = p + 8 + len
    if (end + 4 > data.length || (p !== 8 && kind === 'IHDR')) bad()
    if (kind === 'acTL' || kind === 'fcTL' || kind === 'fdAT') animated()
    let crc = 0xffffffff
    for (let i = p + 4; i < end; i++) crc = table[(crc ^ data[i]) & 255] ^ (crc >>> 8)
    if ((crc ^ 0xffffffff) >>> 0 !== file.getUint32(end)) bad()
    if (kind === 'IDAT') compressed += len
    if (kind === 'IEND') return !len && compressed > 0 && end + 4 === data.length ? size : bad()
    p = end + 4
  }
  return bad()
}
function jpeg(data: Uint8Array): Size {
  const file = view(data)
  if (data.length < 28 || file.getUint16(0) !== 0xffd8) bad()
  let p = 2,
    frame: Size | undefined,
    scan = false,
    scans = 0
  // Scan entropy-coded bytes only to find the next non-stuffed marker.
  // Progressive JPEG may contain several scans, never several frames.
  for (let count = 0; p < data.length && count++ < 65536;) {
    if (scan) {
      p = data.indexOf(0xff, p)
      if (p < 0) return bad()
    }
    if (data[p] !== 0xff) bad()
    while (data[p] === 0xff) p++
    const code = data[p++]
    if (scan && (code === 0 || (code >= 0xd0 && code <= 0xd7))) continue
    scan = false
    if (code === 0xd9) return frame && scans && p === data.length ? frame : bad()
    if (!code || code === 0xd8 || code === 0xdc || p + 2 > data.length) bad()
    const len = file.getUint16(p)
    if (len < 2 || p + len > data.length) bad()
    if (code === 0xc0 || code === 0xc1 || code === 0xc2) {
      if (frame || len < 11 || data[p + 2] !== 8 || len !== 8 + 3 * data[p + 7]) bad()
      frame = checkDimensions(file.getUint16(p + 5), file.getUint16(p + 3))
    } else if (code === 0xda) {
      if (!frame || len < 8 || len !== 6 + 2 * data[p + 2]) bad()
      scans++
      scan = true
    } else if (code >= 0xc0 && code <= 0xcf && ![0xc4, 0xcc].includes(code)) bad()
    p += len
  }
  return bad()
}
function webp(data: Uint8Array): Size {
  const file = view(data)
  if (
    data.length < 24 ||
    tag(data, 0) !== 'RIFF' ||
    tag(data, 8) !== 'WEBP' ||
    file.getUint32(4, true) + 8 !== data.length
  )
    bad()
  const u24 = (i: number) => file.getUint16(i, true) + (data[i + 2] << 16)
  let canvas: Size | undefined,
    frame: Size | undefined,
    p = 12
  for (let count = 0; p + 8 <= data.length && count++ < 65536;) {
    const kind = tag(data, p),
      len = file.getUint32(p + 4, true),
      body = p + 8,
      end = body + len + (len & 1)
    if (end > data.length) bad()
    if (kind === 'ANIM' || kind === 'ANMF') animated()
    if (kind === 'VP8X') {
      if (p !== 12 || len !== 10) bad()
      if (data[body] & 2) animated()
      canvas = checkDimensions(1 + u24(body + 4), 1 + u24(body + 7))
    } else if (kind === 'VP8L') {
      if (frame || len < 5 || data[body] !== 0x2f) bad()
      const bits = file.getUint32(body + 1, true)
      if (bits >>> 29) bad()
      frame = checkDimensions(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff))
    } else if (kind === 'VP8 ') {
      if (frame || len < 10 || data[body] & 1 || u24(body + 3) !== 0x2a019d) bad()
      frame = checkDimensions(
        file.getUint16(body + 6, true) & 0x3fff,
        file.getUint16(body + 8, true) & 0x3fff,
      )
    } else if (!canvas) bad()
    p = end
  }
  if (
    !frame ||
    p !== data.length ||
    (canvas && (canvas.width !== frame.width || canvas.height !== frame.height))
  )
    return bad()
  return frame
}

export function inspectImage(path: string, data: Uint8Array): RasterHeader {
  if (!projectImage(path) || !data.byteLength || data.byteLength > imageLimit) bad()
  const type = imageType(path)
  const size = type === 'png' ? png(data) : type === 'jpeg' ? jpeg(data) : webp(data)
  return { ...size, type }
}

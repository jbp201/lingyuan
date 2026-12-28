import type { Figure, PageRect } from './model'

const maximum = 18 * 1024 * 1024
export function budget(images: Array<Figure | undefined>, next: Figure) {
  if (images.reduce((size, image) => size + (image?.data.length ?? 0), next.data.length) > maximum) {
    throw new Error('当前作品的插图超过本机编辑容量，请缩小图片或拆分作品。')
  }
}

export function figureKey() {
  return 'lyfig-' + crypto.randomUUID()
}

function photo(canvas: HTMLCanvasElement, keepTransparency: boolean): Figure {
  let format: Figure['format'] = keepTransparency ? 'png' : 'jpg'
  let data = canvas.toDataURL('image/' + (format === 'png' ? 'png' : 'jpeg'), 0.92)
  if (data.length > 2600000 && keepTransparency) {
    const layer = canvas.getContext('2d')!
    layer.globalCompositeOperation = 'destination-over'
    layer.fillStyle = '#fff'
    layer.fillRect(0, 0, canvas.width, canvas.height)
    format = 'jpg'
    data = canvas.toDataURL('image/jpeg', 0.9)
  }
  if (!data.startsWith('data:image/')) throw new Error('图片无法在此设备解码。')
  return { data, width: canvas.width, height: canvas.height, format }
}

export async function readFigure(bytes: Uint8Array, mime: string): Promise<Figure> {
  if (!/^image\/(?:png|jpe?g|webp|gif)$/i.test(mime))
    throw new Error('请选择 PNG、JPEG、WebP 或 GIF 插图。')
  if (bytes.length > 14 * 1024 * 1024) throw new Error('单张插图不能超过 14 MB。')
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }))
  try {
    const scale = Math.min(1, 1900 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return photo(canvas, !/^image\/jpe?g$/i.test(mime))
  } finally {
    bitmap.close()
  }
}

export function regionImage(source: HTMLCanvasElement, rect: PageRect): Figure {
  const sourceWidth = Math.max(1, rect.w * source.width)
  const sourceHeight = Math.max(1, rect.h * source.height)
  const scale = Math.min(1, 1080 / Math.max(sourceWidth, sourceHeight))
  const copy = document.createElement('canvas')
  copy.width = Math.max(1, Math.round(sourceWidth * scale))
  copy.height = Math.max(1, Math.round(sourceHeight * scale))
  copy
    .getContext('2d')!
    .drawImage(
      source,
      rect.x * source.width,
      rect.y * source.height,
      sourceWidth,
      sourceHeight,
      0,
      0,
      copy.width,
      copy.height,
    )
  return photo(copy, true)
}

export function fit(figure: Figure, maxWidth: number, maxHeight: number) {
  const ratio = Math.min(maxWidth / figure.width, maxHeight / figure.height)
  return { width: Math.round(figure.width * ratio), height: Math.round(figure.height * ratio) }
}

export function isFigure(raw: unknown): raw is Figure {
  if (!raw || typeof raw !== 'object') return false
  const image = raw as Partial<Figure>
  return (
    (image.format === 'jpg' || image.format === 'png') &&
    typeof image.data === 'string' &&
    image.data.startsWith('data:image/' + (image.format === 'jpg' ? 'jpeg' : 'png') + ';base64,') &&
    image.data.length <= maximum &&
    typeof image.width === 'number' &&
    image.width > 0 &&
    image.width <= 4096 &&
    typeof image.height === 'number' &&
    image.height > 0 &&
    image.height <= 4096
  )
}

export async function embeddedFigures(raw: string) {
  const pictures: Record<string, Figure> = {}
  const pattern = /!\[([^\]\n]*)\]\(data:(image\/(?:png|jpeg));base64,([a-zA-Z0-9+/=]+)\)/g
  const chunks: string[] = []
  let position = 0
  for (const hit of raw.matchAll(pattern)) {
    const from = hit.index!
    const bytes = Uint8Array.from(atob(hit[3]), (c) => c.charCodeAt(0))
    const image = await readFigure(bytes, hit[2])
    budget(Object.values(pictures), image)
    const id = figureKey()
    pictures[id] = image
    chunks.push(raw.slice(position, from), '![' + hit[1] + '](' + id + ')')
    position = from + hit[0].length
  }
  chunks.push(raw.slice(position))
  return { text: chunks.join(''), figures: pictures }
}

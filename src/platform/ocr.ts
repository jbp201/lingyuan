import type { Worker } from 'tesseract.js'
import type { LayoutToken, TextLayout } from './contracts'

let current: Promise<Worker> | undefined
let serial = Promise.resolve()
let pause: ReturnType<typeof setTimeout> | undefined
class DensePage extends Error {}
async function create() {
  const { createWorker, OEM } = await import('tesseract.js')
  const root = new URL('ocr/', document.baseURI)
  const worker = await createWorker(['chi_sim', 'eng'], OEM.LSTM_ONLY, {
    workerPath: new URL('worker.min.js', root).href,
    corePath: root.href,
    workerBlobURL: false,
    gzip: true,
    langPath: root.href,
    cacheMethod: 'none',
    legacyCore: false,
    legacyLang: false,
    errorHandler: () => {},
  })
  return worker
}
function stop() {
  const old = current
  current = undefined
  void old?.then((w) => w.terminate()).catch(() => {})
}
async function read<T>(
  bytes: Uint8Array,
  recognize: (worker: Worker, canvas: HTMLCanvasElement) => Promise<T>,
) {
  if (bytes.byteLength > 40 * 1024 * 1024) throw new Error('单张图片请控制在 40 MB 内。')
  clearTimeout(pause)
  let image: ImageBitmap | undefined
  const canvas = document.createElement('canvas')
  try {
    const worker = await (current ??= create())
    image = await createImageBitmap(new Blob([Uint8Array.from(bytes)]))
    const edge = Math.max(image.width, image.height)
    const scale = edge < 980 ? Math.min(2, 1250 / edge) : Math.min(1, 2500 / edge)
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    image = undefined
    return await recognize(worker, canvas)
  } catch (error) {
    if (error instanceof DensePage) throw error
    stop()
    throw new Error('本机未能读取图片，请尝试清晰的 PNG 或 JPEG。')
  } finally {
    image?.close()
    canvas.width = canvas.height = 0
    pause = setTimeout(stop, 90000)
  }
}
function schedule<T>(task: () => Promise<T>) {
  const job = serial.then(task)
  serial = job.then(
    () => undefined,
    () => undefined,
  )
  return job
}
export function recognizeText(bytes: Uint8Array) {
  return schedule(() =>
    read(bytes, async (worker, canvas) => {
      const { data } = await worker.recognize(canvas)
      return data.text.trim().replace(/([\p{Script=Han}])[ \t]+(?=[\p{Script=Han}])/gu, '$1')
    }),
  )
}

export function recognizeLayout(bytes: Uint8Array): Promise<TextLayout> {
  return schedule(() =>
    read(bytes, async (worker, canvas) => {
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false })
      const tokens: LayoutToken[] = []
      let word = 0
      for (const block of data.blocks ?? []) {
        for (const paragraph of block.paragraphs) {
          for (const line of paragraph.lines) {
            for (const item of line.words) {
              word++
              const symbols = item.symbols
              // Keep punctuation (especially decimal points and minus signs) on the word's baseline.
              const pieces =
                symbols?.length &&
                symbols.every((s) => s.bbox?.x1 > s.bbox?.x0) &&
                symbols.map((s) => s.text).join('') === item.text
                  ? symbols
                  : [item]
              for (const part of pieces) {
                if (tokens.length >= 12000) throw new DensePage('本页文字过密，请裁切到表格区域再识别。')
                tokens.push({
                  text: part.text,
                  word,
                  x0: part.bbox.x0,
                  x1: part.bbox.x1,
                  y0: item.bbox.y0,
                  y1: item.bbox.y1,
                  confidence: item.confidence / 100,
                })
              }
            }
          }
        }
      }
      return { width: canvas.width, height: canvas.height, tokens }
    }),
  )
}

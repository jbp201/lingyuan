import type { Worker } from 'tesseract.js'

let current: Promise<Worker> | undefined
let serial = Promise.resolve()
let pause: ReturnType<typeof setTimeout> | undefined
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
async function read(bytes: Uint8Array) {
  if (bytes.byteLength > 40 * 1024 * 1024) throw new Error('单张图片请控制在 40 MB 内。')
  clearTimeout(pause)
  try {
    const worker = await (current ??= create())
    const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)]))
    const edge = Math.max(image.width, image.height)
    const scale = edge < 980 ? Math.min(2, 1250 / edge) : Math.min(1, 2500 / edge)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    const { data } = await worker.recognize(canvas)
    return data.text.trim().replace(/([\p{Script=Han}])[ \t]+(?=[\p{Script=Han}])/gu, '$1')
  } catch (error) {
    stop()
    throw new Error('本机未能读取图片，请尝试清晰的 PNG 或 JPEG。')
  } finally {
    pause = setTimeout(stop, 90000)
  }
}
export function recognizeText(bytes: Uint8Array) {
  const job = serial.then(() => read(bytes))
  serial = job.then(
    () => undefined,
    () => undefined,
  )
  return job
}

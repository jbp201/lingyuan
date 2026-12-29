const maxBytes = 50 * 1024 * 1024
const staged = new WeakSet<File>()
const over = '单张照片不能超过 50 MB。'
const empty = '未读到照片内容，请等相册加载完成再选。'
const unavailable = '相册暂时无法读取这张照片，请先下载到本机再选。'
const unsupported = '照片无法解码，请选择完整的 JPG 或 PNG 图片。'

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}

// The system picker may return before a provider can serve the entire file.
// Materialize one selection at a time. Rotation, OCR and sending then read
// the same snapshot even after the user reopens the album.
export async function decodePhoto(original: File, signal: AbortSignal, snapshot: boolean) {
  signal.throwIfAborted()
  if (original.type === 'image/svg+xml' || /\.svgz?$/i.test(original.name))
    throw Error('请选择位图照片，例如 JPG 或 PNG。')
  if (original.size > maxBytes) throw Error(over)
  let source = original
  let cause = unavailable
  for (const delay of [0, 120, 340]) {
    if (delay) await pause(delay, signal)
    if (!staged.has(source) && (snapshot || delay || !source.size)) {
      let bytes: ArrayBuffer
      try {
        bytes = await original.arrayBuffer()
      } catch {
        signal.throwIfAborted()
        cause = unavailable
        continue
      }
      signal.throwIfAborted()
      if (bytes.byteLength > maxBytes) throw Error(over)
      if (!bytes.byteLength || (original.size && bytes.byteLength !== original.size)) {
        cause = bytes.byteLength ? unavailable : empty
        continue
      }
      source = new File([bytes], '照片', { type: original.type })
      staged.add(source)
    }
    try {
      const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
      if (signal.aborted) bitmap.close()
      signal.throwIfAborted()
      return { bitmap, source }
    } catch {
      signal.throwIfAborted()
      cause = unsupported
      // Retry decoding from a fresh provider read instead of the failed Blob.
      if (!staged.has(original)) source = original
    }
  }
  throw Error(cause)
}

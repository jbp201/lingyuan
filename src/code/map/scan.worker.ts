import { scanner } from './scan'
import type { Batch } from './types'

let read: ReturnType<typeof scanner> | undefined
self.onmessage = ({ data }: MessageEvent<Batch>) => {
  try {
    if (data.inventory) read = scanner(data.inventory)
    if (!read || !Array.isArray(data.files) || data.files.length > 12) throw Error()
    const scan = read
    self.postMessage({ units: data.files.map((file) => scan(file, data)) })
  } catch {
    self.postMessage({ failed: true })
  }
}

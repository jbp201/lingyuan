import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

// A File is structured-cloned into a dedicated worker. Its bytes never leave this device.
export type Progress = { progress: number; digest?: string; error?: string }
const size = 2 * 1024 * 1024
self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    const state = sha256.create()
    let shown = 0
    for (let start = 0; start < data.size; start += size) {
      const part = await data.slice(start, start + size).arrayBuffer()
      if (part.byteLength !== Math.min(size, data.size - start)) throw new Error('incomplete')
      state.update(new Uint8Array(part))
      const progress = Math.min(99, Math.round(((start + part.byteLength) * 100) / data.size))
      if (progress - shown >= 2) {
        postMessage({ progress })
        shown = progress
      }
    }
    postMessage({ progress: 100, digest: bytesToHex(state.digest()) })
  } catch {
    postMessage({ progress: 0, error: '无法完整读取该文件，请等待下载完成后再试。' })
  }
}

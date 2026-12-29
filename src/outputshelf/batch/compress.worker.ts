import { zipSync, type Zippable } from 'fflate'
import type { Part } from './naming'

self.onmessage = (e: MessageEvent<Part[]>) => {
  try {
    const archive: Zippable = Object.create(null)
    for (const { path, bytes } of e.data) {
      if (Object.hasOwn(archive, path)) throw Error('同名文件无法重复写入。')
      archive[path] = [bytes, { level: /\.(?:docx|pptx|xlsx|pdf)$/iu.test(path) ? 0 : 5 }]
    }
    const result = zipSync(archive, { mtime: new Date(1980, 0, 1) })
    const out = result.buffer instanceof ArrayBuffer ? result : Uint8Array.from(result)
    self.postMessage({ bytes: out }, { transfer: [out.buffer] })
  } catch {
    self.postMessage({ error: '无法生成 ZIP，请减少文件或分批处理。' })
  }
}

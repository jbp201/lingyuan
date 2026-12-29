import { Zip, ZipPassThrough, ZipDeflate } from 'fflate'
import type { Entry, Job } from './contracts'
import { bundleLimit, check, digest, MB } from './shared'

export class BundleWriter {
  private parts: Uint8Array[] = []
  private zipped = 0
  private total = 0
  private completed = false
  private archive = new Zip((error, bytes, final) => {
    if (error) throw error
    this.parts.push(bytes)
    this.zipped += bytes.byteLength
    this.completed = final
  })
  async add(path: string, bytes: Uint8Array, job: Job): Promise<Entry> {
    this.total += bytes.byteLength
    if (this.total > bundleLimit) throw new Error('这批内容展开后超过 120 MB，请减少选择或分批保存。')
    check(job)
    const sha256 = await digest(bytes)
    const stream = /\.(?:json|md|ris|bib|lyboard|lyreading|svg)$/i.test(path)
      ? new ZipDeflate(path, { level: 4 })
      : new ZipPassThrough(path)
    this.archive.add(stream)
    for (let at = 0; at < bytes.byteLength; at += MB) {
      check(job)
      stream.push(bytes.subarray(at, at + MB), at + MB >= bytes.byteLength)
      if (at && at % (4 * MB) === 0) await new Promise<void>((r) => setTimeout(r, 0))
    }
    if (!bytes.length) stream.push(bytes, true)
    return { path, size: bytes.byteLength, sha256 }
  }
  finish() {
    this.archive.end()
    if (!this.completed || this.zipped > 128 * MB) throw new Error('无法完整打包，请分成较小的文件。')
    const output = new Uint8Array(this.zipped)
    let offset = 0
    for (const part of this.parts) {
      output.set(part, offset)
      offset += part.byteLength
    }
    this.parts = []
    return output
  }
  stop() {
    this.archive.terminate()
    this.parts = []
  }
}

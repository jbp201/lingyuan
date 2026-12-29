import { open } from 'node:fs/promises'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import type { SharePayload, SharedFile } from '../src/platform/contracts'

const supported = new Set([
  '.lywork',
  '.lyvault',
  '.lyboard',
  '.ly3d',
  '.lypy',
  '.ipynb',
  '.json',
  '.py',
  '.js',
  '.ts',
  '.tex',
  '.markdown',
  '.docx',
  '.pptx',
  '.xlsx',
  '.pdf',
  '.md',
  '.txt',
  '.csv',
  '.tsv',
  '.srt',
  '.vtt',
  '.wav',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.flac',
  '.weba',
  '.webm',
  '.mov',
  '.mp4',
  '.bib',
  '.bibtex',
  '.ris',
  '.ics',
  '.ical',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.glb',
  '.obj',
  '.mtl',
  '.zip',
])
const maxBytes = 100 * 1024 * 1024

export function documentArguments(args: readonly unknown[], cwd: string) {
  const list = new Set<string>()
  for (const item of args) {
    if (typeof item !== 'string' || item.length > 32767 || item.startsWith('-') || item.includes('\0'))
      continue
    const name = isAbsolute(item) ? item : resolve(cwd, item)
    if (!supported.has(extname(name).toLowerCase())) continue
    if (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(name) || name.slice(2).includes(':')))
      continue
    list.add(name)
    if (list.size >= 48) break
  }
  return [...list]
}

// Only arguments delivered by the operating system are eligible. The renderer can drain
// the batch once, but cannot supply a path to read and never receives the parent directory.
export class Incoming {
  #waiting = new Set<string>()
  add(args: unknown, cwd: string) {
    if (!Array.isArray(args)) return false
    const paths = documentArguments(args, cwd)
    for (const name of paths) if (this.#waiting.size < 48) this.#waiting.add(name)
    return paths.length > 0
  }
  async take(): Promise<SharePayload | undefined> {
    const paths = [...this.#waiting]
    if (!paths.length) return
    this.#waiting.clear()
    const files: SharedFile[] = []
    let remaining = maxBytes
    for (const input of paths) {
      try {
        const reader = await open(input, 'r')
        try {
          const stat = await reader.stat()
          if (!stat.isFile() || stat.size > remaining) continue
          const bytes = Buffer.alloc(stat.size)
          let offset = 0
          while (offset < bytes.length) {
            const { bytesRead } = await reader.read(bytes, offset, bytes.length - offset, offset)
            if (!bytesRead) break
            offset += bytesRead
          }
          if (offset !== stat.size) continue
          files.push({ name: basename(input), modified: stat.mtimeMs, bytes })
          remaining -= offset
        } finally {
          await reader.close()
        }
      } catch {
        // Explorer may queue a file that is moved or becomes unavailable during launch.
      }
    }
    const skipped = paths.length - files.length
    const longMedia =
      skipped && paths.some((s) => /\.(?:wav|m4a|aac|mp3|opus|weba|webm|mp4|mov|flac|ogg)$/i.test(s))
    return {
      files,
      issue: skipped
        ? skipped +
          ' 份文件已移动、无法读取或合计超过 100 MB。' +
          (longMedia ? '大录音可从「录音整理 → 选择音频」直接打开。' : '')
        : undefined,
    }
  }
}

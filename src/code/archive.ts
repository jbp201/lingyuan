import type { FileSnapshot, SourceFile } from './contracts'
import { decodeFile, FILE_BYTES, relativeName, sourceBytes } from './files'
import { MAX_ARCHIVE, MAX_SANDBOX_FILES } from './sandbox'

function safeEntry(raw: string) {
  const normalized = raw.replaceAll('\\', '/')
  if (/^\/|^[a-z]:/i.test(normalized) || normalized.split('/').includes('..')) {
    throw new Error('ZIP 中包含越界的文件路径。')
  }
  if (normalized.endsWith('/')) return null
  try {
    return relativeName(normalized.replace(/^(?:\.\/)+/, ''))
  } catch {
    return null
  }
}

export async function readZip(file: File): Promise<{ files: SourceFile[]; skipped: number }> {
  if (file.size > MAX_ARCHIVE) throw new Error('请选择不超过 16 MiB 的源码 ZIP。')
  const { unzipSync } = await import('fflate')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let skipped = 0
  let total = 0
  const selected = new Set<string>()
  const archive = unzipSync(bytes, {
    filter(item) {
      const path = safeEntry(item.name)
      if (!path || item.originalSize > FILE_BYTES || item.attrs >>> 28 === 10) {
        if (!item.name.endsWith('/')) skipped++
        return false
      }
      if (selected.has(path.toLowerCase())) throw new Error('ZIP 中存在同名文件。')
      selected.add(path.toLowerCase())
      total += item.originalSize
      if (total > MAX_ARCHIVE || selected.size > MAX_SANDBOX_FILES)
        throw new Error('解压后的项目超过沙盒容量。')
      return true
    },
  })
  const files: SourceFile[] = []
  for (const [name, content] of Object.entries(archive)) {
    const path = safeEntry(name)
    if (!path) continue
    try {
      const { text, eol, bom } = decodeFile(content)
      files.push({
        path,
        text: (bom ? '\uFEFF' : '') + (eol === 'crlf' ? text.replaceAll('\n', '\r\n') : text),
      })
    } catch {
      skipped++
    }
  }
  if (!files.length) throw new Error('没有找到可导入的 UTF-8 源码文件。')
  return { files, skipped }
}

export async function makeZip(files: FileSnapshot[]): Promise<Uint8Array> {
  const { zipSync } = await import('fflate')
  const entries: Record<string, Uint8Array> = Object.create(null)
  for (const file of files) entries[relativeName(file.path)] = sourceBytes(file.text, file)
  return zipSync(entries, { level: 4 })
}

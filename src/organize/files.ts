import { MB, maxFiles, type Job, type Source } from './contracts'

const types: Record<string, string> = {
  'PDF 文档': 'pdf caj',
  文字文稿: 'doc docx pages odt rtf txt md tex epub',
  表格数据: 'xls xlsx ods numbers tsv csv json xml sav dta rds parquet',
  演示文稿: 'ppt pptx odp key',
  参考文献: 'bib ris enw nbib endnote',
  图片: 'jpg jpeg png webp gif svg tif tiff avif bmp heic heif raw psd ai',
  音频: 'mp3 m4a wav ape flac ogg aac amr',
  视频: 'mp4 mov mkv webm avi mpg mpeg wmv',
  压缩文件: 'zip 7z rar tar gz tar.gz tgz tar.xz tar.bz2 bz2 xz',
  源代码: 'py java js jsx ts tsx html htm css scss c cpp h rs go yaml yml sql r ipynb kt swift vue',
  设计模型: 'glb gltf obj mtl stl fbx blend ly3d lyboard',
}
const byType = new Map(
  Object.entries(types).flatMap(([name, exts]) => exts.split(' ').map((ext) => [ext, name] as const)),
)
const banned =
  /^(?:\.git|\.svn|\.hg|\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.env(?:\..*)?|\.npmrc|\.netrc|\.git-credentials|id_(?:rsa|ed25519|ecdsa)(?:\..*)?|__MACOSX|desktop\.ini|thumbs\.db|\.ds_store|\$recycle\.bin|~\$.*)$/i
const slashes = /[\\/]/g
const pad = (n: number) => String(n).padStart(2, '0')
export function localDate(time: number) {
  const d = new Date(time)
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
function dateFrom(text: string) {
  for (const [, year, m1, d1, m2, d2] of text.matchAll(
    /(?:^|\D)((?:19|20|21)\d\d)(?:(\d\d)(\d\d)|[-._ 年](\d{1,2})[-._ 月](\d{1,2})日?)(?=\D|$)/g,
  )) {
    const month = m1 ?? m2,
      day = d1 ?? d2
    const date = new Date(Number(year), Number(month) - 1, Number(day))
    if (date.getFullYear() === +year && date.getMonth() + 1 === +month && date.getDate() === +day)
      return localDate(date.getTime())
  }
}
function extension(name: string) {
  const bundle = name.match(/\.tar\.(?:gz|bz2|xz)$/i)
  if (bundle && name.length > bundle[0].length) return bundle[0]
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : ''
}
export function cleanPath(path: string) {
  if (
    !path ||
    path.length > 1200 ||
    /^[\\/]|^[A-Za-z]:/.test(path) ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path)
  )
    return '来源路径异常'
  const parts = path.split(slashes)
  if (
    parts.length > 20 ||
    parts.some((part) => !part || part === '.' || part === '..' || part.length > 255)
  )
    return '目录过深、文件名过长或路径越界'
  if (parts.some((part) => banned.test(part))) return '忽略系统、临时或凭据文件'
}
export function source(file: File | undefined, path: string, known = true, issue?: string): Source {
  const input = path.replace(slashes, '/')
  const name = input.split('/').at(-1) ?? ''
  const ext = extension(name)
  const invalid =
    issue ||
    cleanPath(input) ||
    (!file
      ? '无法读取文件'
      : ext.length > 36 || /\s$|[\\/:*?"<>|]/.test(ext.normalize('NFKC'))
        ? '扩展名不适合跨平台保存'
        : undefined)
  const modified =
    known && file && Number.isFinite(file.lastModified) && file.lastModified > 0
      ? file.lastModified
      : undefined
  return {
    id: crypto.randomUUID(),
    name,
    path: input.slice(0, 1200),
    directory: input.slice(0, Math.max(0, input.length - name.length - 1)),
    stem: ext ? name.slice(0, -ext.length) : name,
    extension: ext,
    type: byType.get(ext.slice(1).toLowerCase()) ?? '其他文件',
    size: file?.size ?? 0,
    modified,
    namedDate: dateFrom(name),
    invalid,
    ...(!invalid && { file }),
  }
}

export function fromFiles(files: File[], known = true, limit = maxFiles) {
  return {
    items: files.slice(0, limit).map((file) => source(file, file.webkitRelativePath || file.name, known)),
    warning:
      files.length > limit
        ? '本次超过整理容量，仅载入前 ' + limit + ' 个文件，另有 ' + (files.length - limit) + ' 个未载入。'
        : '',
  }
}

// Capture browser entry handles synchronously during drop. The data transfer becomes protected
// after the event returns. Only the File API is used, and no writable handle is requested.
export function dropped(data: DataTransfer, limit: number, job: Job) {
  const entries = Array.from(data.items).flatMap((item) => {
    const entry = item.webkitGetAsEntry?.()
    return entry ? [entry] : []
  })
  if (!entries.length) return Promise.resolve(fromFiles(Array.from(data.files), true, limit))
  return traverse(entries, limit, job)
}
async function traverse(entries: FileSystemEntry[], limit: number, job: Job) {
  const items: Source[] = []
  let walked = 0,
    truncated = false
  async function visit(entry: FileSystemEntry, parent = ''): Promise<void> {
    job.signal.throwIfAborted()
    if (items.length >= limit || ++walked > maxFiles * 4) {
      truncated = true
      return
    }
    const path = parent ? parent + '/' + entry.name : entry.name
    const problem = cleanPath(path)
    if (problem) {
      items.push(source(undefined, path, false, problem))
      return
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      try {
        while (!truncated) {
          const next = await new Promise<FileSystemEntry[]>((resolve, reject) =>
            reader.readEntries(resolve, reject),
          )
          if (!next.length) break
          for (const child of next) {
            await visit(child, path)
            if (truncated) break
          }
        }
      } catch {
        job.signal.throwIfAborted()
        items.push(source(undefined, path, false, '无法读取此目录'))
      }
    } else if (entry.isFile) {
      try {
        const file = await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject),
        )
        items.push(source(file, path))
      } catch {
        items.push(source(undefined, path, false, '文件不可用或无读取权限'))
      }
    }
    if (walked % 24 === 0) job.progress({ step: '读取目录', done: items.length, count: limit, name: path })
  }
  for (const entry of entries) {
    await visit(entry)
    if (truncated) break
  }
  return { items, warning: truncated ? '已达到批量上限，剩余内容未载入。请分批选择。' : '' }
}

const bytes = (file: File, from: number, n: number) => file.slice(from, from + n).arrayBuffer()
function equal(a: ArrayBuffer, b: ArrayBuffer) {
  if (a.byteLength !== b.byteLength) return false
  const n = Math.floor(a.byteLength / 4)
  const left = new Uint32Array(a, 0, n),
    right = new Uint32Array(b, 0, n)
  for (let i = 0; i < n; i++) if (left[i] !== right[i]) return false
  const x = new Uint8Array(a, n * 4),
    y = new Uint8Array(b, n * 4)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}
async function prefix(file: File) {
  const hash = await crypto.subtle.digest('SHA-256', await bytes(file, 0, 64 * 1024))
  return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('')
}
export async function scan(rows: Source[], job: Job, compact: boolean): Promise<Source[]> {
  const sizes = new Map<number, number>()
  for (const item of rows) if (item.file) sizes.set(item.size, (sizes.get(item.size) ?? 0) + 1)
  const next = rows.map((row): Source => ({ ...row, group: undefined, check: undefined }))
  const candidates = next.filter((item) => item.file && sizes.get(item.size)! > 1)
  const groups = new Map<string, Source[]>()
  let left = (compact ? 256 : 1536) * MB
  // The hash is only a shortlist. A file is marked duplicate only after exact, bounded,
  // byte-for-byte comparison from the beginning through the end of the file.
  async function same(a: File, b: File) {
    for (let offset = 0; offset < a.size; offset += MB) {
      job.signal.throwIfAborted()
      const n = Math.min(MB, a.size - offset)
      if (2 * n > left) return undefined
      left -= 2 * n
      const first = await bytes(a, offset, n),
        second = await bytes(b, offset, n)
      if (first.byteLength !== n || second.byteLength !== n) throw new Error('读取不完整')
      if (!equal(first, second)) return false
    }
    return true
  }
  for (const [index, item] of candidates.entries()) {
    job.signal.throwIfAborted()
    if (index % 8 === 0)
      job.progress({ step: '比对内容', done: index, count: candidates.length, name: item.path })
    if (left < Math.min(item.size, 64 * 1024)) {
      item.check = 'skipped'
      continue
    }
    try {
      const key = item.size + '/' + (await prefix(item.file!))
      left -= Math.min(item.size, 64 * 1024)
      const representatives = groups.get(key) ?? []
      item.check = 'different'
      for (const copy of representatives) {
        const result = await same(copy.file!, item.file!)
        if (result === undefined) {
          item.check = 'skipped'
          break
        }
        if (!result) continue
        copy.group = item.group = copy.id
        copy.check = item.check = 'verified'
        break
      }
      if (item.check === 'different') {
        representatives.push(item)
        groups.set(key, representatives)
      }
    } catch {
      job.signal.throwIfAborted()
      item.check = 'error'
    }
  }
  job.signal.throwIfAborted()
  return next
}

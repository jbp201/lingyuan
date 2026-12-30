import type { AuditEntry, ToolArgs } from '../../engine'
import { relativeName, protectedGitName } from '../files'
import { documentKind, projectDocument } from '../project-documents'

export const presentName = 'present_files'
export type OutputFile = { path: string; note?: string }
export type ListedFile = OutputFile & { bytes: number; version: string }
export type Delivery = { items: ListedFile[]; project: string }
export const maxBatch = 4
export const maxArchive = 50 * 1024 * 1024
const token = /^(?:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
const allowed =
  /\.(?:md|mdx|csv|tsv|txt|text|log|rst|adoc|tex|bib|srt|vtt|ics|html?|css|less|scss|sass|js|cjs|mjs|jsx|ts|cts|mts|tsx|vue|svelte|json|jsonl|ndjson|ya?ml|toml|xml|svg|sql|py|pyi|r|jl|kt|swift|rs|go|c|h|cpp|cc|hpp|cs|java|gradle|dart|lua|rb|php|graphql|diff|patch|mmd|ino|wgsl|glsl)$/i
const unsafe =
  /(?:^|\.)(?:cmd|bat|ps1|vbs|vbe|hta|exe|com|msi|msp|scr|dll|lnk|url|reg|jar|app|apk|sh|env|pem|key|jks|pfx|p12|crt|cer|kdbx|keystore|htpasswd|docm|xlsm|pptm)(?:\.|$)/i
export function outputPath(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 420 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(raw))
    throw Error('请给出项目中的文件相对路径。')
  const path = raw.replaceAll('\\', '/').replace(/^\.\//, '')
  const parts = path.normalize('NFKC').split('/')
  if (
    parts.length !== path.split('/').length ||
    parts.some(
      (p) =>
        !p ||
        p.startsWith('.') ||
        protectedGitName(p) ||
        unsafe.test(p) ||
        /^(?:passwords?|tokens?|credentials?|secrets?|private[-_]?key|api[-_]?key)(?:\.|$)/i.test(p),
    )
  )
    throw Error('请选用普通的项目成果文件。')
  if (projectDocument(path) && projectDocument(path.normalize('NFKC'))) return path
  if (!allowed.test(path)) throw Error('可列出文稿、表格、演示、PDF 及常见文本和代码文件。')
  relativeName(path.normalize('NFKC'))
  return relativeName(path)
}
export function outputItems(args: ToolArgs): OutputFile[] {
  if (!Array.isArray(args.files) || args.files.length < 1 || args.files.length > maxBatch)
    throw Error('一次可交付 1 到 4 个项目文件。')
  const seen = new Set<string>()
  return args.files.map((row) => {
    const path = outputPath(row?.path)
    const key = path.normalize('NFKC').toLowerCase()
    if (seen.has(key)) throw Error('同一文件只需列出一次。')
    seen.add(key)
    const note =
      typeof row.note === 'string'
        ? row.note
            .replace(/[\p{Cf}\p{Cc}]/gu, ' ')
            .replace(/\s+/gu, ' ')
            .trim()
            .slice(0, 80)
        : ''
    return { path, ...(note ? { note } : {}) }
  })
}
export function category(path: string) {
  if (projectDocument(path)) return documentKind(path)
  if (/\.html?$/i.test(path)) return '网页'
  if (/\.(?:tsv|csv)$/i.test(path)) return '数据表'
  if (/\.md$/i.test(path)) return 'Markdown'
  return path.split('.').at(-1)?.toUpperCase() ?? '文本'
}
const mark = 'local-files-v1:'
export function identity(project: string, files: ListedFile[]) {
  if (!token.test(project) || files.some((f) => !token.test(f.version)))
    throw Error('项目版本不可用，请重新打开。')
  return mark + project + ':' + files.map((f) => String(f.bytes) + '.' + f.version).join(':')
}

export function fromReceipt(step: AuditEntry, project: string): Delivery | undefined {
  if (
    step.name !== presentName ||
    step.status !== 'success' ||
    !step.reference?.startsWith(mark + project + ':')
  )
    return
  try {
    const stamps = step.reference.slice(mark.length).split(':').slice(1)
    const requested = outputItems(step.args)
    if (requested.length !== stamps.length) return
    const items: ListedFile[] = []
    for (const [i, stamp] of stamps.entries()) {
      const [size, version] = stamp.split('.')
      const bytes = Number(size)
      if (!token.test(version) || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxArchive) return
      items.push({ ...requested[i], bytes, version })
    }
    if (identity(project, items) !== step.reference) return
    return { items, project }
  } catch {
    return
  }
}

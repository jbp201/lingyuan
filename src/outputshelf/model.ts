import type { Artifact, Project, Thread } from '../core/types'
import type { FileSet } from '../delivery/files'
import type { StudioKind, StudioSummary } from '../studio/contract'
import { fileStem } from '../studio/model'

const extensions = {
  document: 'docx',
  sheet: 'xlsx',
  slides: 'pptx',
  pdf: 'pdf',
  research: 'bib',
} as const satisfies Record<StudioKind, string>

const aliases = new Map([
  ['docx', 'Word 文档 文稿'],
  ['xlsx', 'Excel 工作簿 表格'],
  ['pptx', 'PowerPoint PPT 演示文稿 幻灯片'],
  ['pdf', 'PDF 文档'],
  ['bib', 'BibTeX 参考文献 文献库'],
  ['zip', '压缩包 文件包'],
  ['html', 'HTML 网页'],
  ['htm', 'HTML 网页'],
  ['js', 'JavaScript 脚本'],
  ['mjs', 'JavaScript 脚本'],
  ['ts', 'TypeScript'],
  ['py', 'Python'],
  ['md', 'Markdown'],
  ['txt', '文本 纯文本'],
  ['csv', '表格'],
  ['tsv', '表格'],
  ['srt', '字幕'],
  ['vtt', 'WebVTT 字幕'],
  ['svg', '矢量图'],
])

export type Summary = Pick<StudioSummary, 'id' | 'kind' | 'title' | 'createdAt' | 'updatedAt'>
type Item = {
  key: string
  thread: Thread
  entryId: string
  at: number
  name: string
  project?: string
  folder?: string
  format: string
  formats: string[]
  search: string
}
export type Output =
  | (Item & { type: 'files'; set: FileSet; paths: string[] })
  | (Item & { type: 'work'; work: Artifact; modified?: number; state: 'checking' | 'missing' | 'ready' })

const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
const text = (s: unknown) => (typeof s === 'string' ? s.trim() : '')
const time = (n?: number) => (n && Number.isFinite(n) && n > 0 && n <= 8640000000000000 ? n : 0)
const leaf = (path: string) => path.split(/[\\/]/).at(-1) || ''
const formatOf = (path: string) =>
  /\.([a-z0-9][a-z0-9+-]{0,19})$/i.exec(leaf(path))?.[1].toLowerCase() ?? 'txt'

function fields(values: (string | undefined)[], formats: string[]) {
  return norm([...values, ...formats.map((f) => f + ' ' + (aliases.get(f) ?? ''))].join(' '))
}

/** Only actual local assistant deliveries. Don't infer files from code fences, tool output or shared links. */
function forThread(thread: Thread, names: Map<string, string>, summaries?: ReadonlyMap<string, Summary>) {
  const rows: Output[] = []
  const seen = new Set<string>()
  const project = thread.project ? names.get(thread.project) || '项目空间已移除' : undefined
  const folder = thread.workspace?.name ? leaf(thread.workspace.name) : undefined
  const common = [thread.title, project, folder, thread.archived ? '已归档' : '']
  for (const message of thread.entries) {
    if (message.role !== 'assistant' || (!message.artifacts?.length && !message.outputs?.length)) continue
    const source = { thread, entryId: message.id, project, folder }
    if (Array.isArray(message.artifacts))
      for (const work of message.artifacts) {
        if (!work?.id || !Object.hasOwn(extensions, work.kind)) continue
        const key = JSON.stringify([thread.id, message.id, 'work', work.id])
        if (seen.has(key)) continue
        seen.add(key)
        const summary = summaries?.get(work.id)
        const current = summary?.kind === work.kind ? summary : undefined
        const title = text(current?.title) || text(work.title) || '未命名作品'
        const format = extensions[work.kind]
        const stem = fileStem(title).replace(/\.(docx|pptx|xlsx|pdf|bib)$/i, '')
        const name = (stem || '灵元作品') + '.' + format
        rows.push({
          ...source,
          key,
          type: 'work',
          name,
          work: { ...work, title },
          modified: current?.updatedAt,
          format,
          formats: [format],
          state: current ? 'ready' : summaries ? 'missing' : 'checking',
          at: time(current?.createdAt) || time(message.at),
          search: fields([...common, title, name, text(work.title)], [format]),
        })
      }
    if (Array.isArray(message.outputs))
      for (const set of message.outputs) {
        if (!set?.id || !Array.isArray(set.files) || !set.files.length) continue
        const key = JSON.stringify([thread.id, message.id, 'files', set.id])
        if (seen.has(key)) continue
        seen.add(key)
        // Metadata only. File validation, previews, and ZIP encoding happen on demand.
        const paths = set.files.map((file) => text(file?.path))
        const multi = paths.length > 1
        const format = multi ? 'zip' : formatOf(paths[0])
        const formats = multi ? [...new Set([format, ...paths.map(formatOf)])] : [format]
        const title = text(set.title)
        const name = multi
          ? fileStem(title.replace(/\.zip$/i, '')) + '.zip'
          : leaf(paths[0]) || title || '未命名文件'
        rows.push({
          ...source,
          key,
          type: 'files',
          name,
          set,
          paths,
          format,
          formats,
          at: time(message.at),
          search: fields([...common, title, name, ...paths], formats),
        })
      }
  }
  return rows
}

// A streaming reply revises its own thread frequently. Keep the search metadata for
// unchanged conversations while the drawer and current scope remain mounted.
export function outputIndex(projects: Project[], summaries?: ReadonlyMap<string, Summary>) {
  const names = new Map(projects.map((p) => [p.id, p.title]))
  const cache = new WeakMap<Thread, Output[]>()
  return (threads: Thread[]) => {
    const all: Output[] = []
    for (const thread of threads) {
      if (thread.origin) continue
      let rows = cache.get(thread)
      if (!rows) {
        rows = forThread(thread, names, summaries)
        cache.set(thread, rows)
      }
      for (const row of rows) all.push(row)
    }
    return all.sort((a, b) => b.at - a.at)
  }
}

export function filterOutputs(rows: Output[], query: string, format: string) {
  const words = norm(query).split(' ').filter(Boolean)
  return rows.filter(
    (row) => (!format || row.formats.includes(format)) && words.every((word) => row.search.includes(word)),
  )
}

export function matchingPath(row: Output, query: string, format: string) {
  if (row.type !== 'files' || row.paths.length < 2) return
  const words = norm(query).split(' ').filter(Boolean)
  if (!words.length && (!format || format === row.format)) return
  const possible = row.paths.filter((path) => !format || format === row.format || formatOf(path) === format)
  const path =
    possible.find((name) => words.some((word) => norm(name).includes(word))) ??
    (format && format !== row.format ? possible[0] : undefined)
  if (path && !/^(?:[a-z]:|[\\/])/i.test(path)) return path
}

const day = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function dateLabel(at: number, now = new Date()) {
  if (!at) return '时间未记录'
  const date = day.format(at)
  if (date === day.format(now)) return '今天'
  const previous = new Date(now)
  previous.setDate(previous.getDate() - 1)
  if (date === day.format(previous)) return '昨天'
  return date
}

export const shortTime = (at: number) => (at ? clock.format(at) : '')
export const fullTime = (at: number) => (at ? day.format(at) + ' ' + clock.format(at) : '时间未记录')

import type { ProjectKind, WorkspaceProject } from '../code/contracts'
import { relativeName } from '../code/files'

export const MAX_ROWS = 16
export const MAX_CHAIN = 8
export const TEXT_LIMIT = 12_000
export const BYTE_LIMIT = 24 * 1024
export const IMPORT_LIMIT = 64 * 1024
export type Folder = Pick<WorkspaceProject, 'id' | 'name'>
export type Target = { kind: 'root' | 'follow' } | { kind: 'fixed'; directory: string }
type Entry = { id: string; directory: string; text: string; enabled: boolean }
export type Note = Entry & { kind: 'note'; title: string }
export type Document = Entry & { kind: 'file'; path: string; version: string }
export type Guide = Note | Document
export type Book = {
  version: 1
  owner: string
  folder: string
  projectKind: ProjectKind
  revision: string
  updated: number
  paused: boolean
  target: Target
  rows: Guide[]
}

const encoding = new TextEncoder()
export const bytes = (value: string) => encoding.encode(value).length
const hidden = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\p{Cs}]/u
const slotName = /^[a-zA-Z0-9_-]{1,160}$/
const invalid = () => Error('本机约定记录不完整，已暂停使用。请保留原资料并重新核对。')
export function storageKey(owner: string, folder: string) {
  if (
    typeof owner !== 'string' ||
    typeof folder !== 'string' ||
    !slotName.test(owner) ||
    !slotName.test(folder)
  )
    throw invalid()
  return 'code/' + encodeURIComponent(owner) + '/folder-guides-v1/' + encodeURIComponent(folder)
}
export function emptyBook(owner: string, folder: string, projectKind: ProjectKind): Book {
  storageKey(owner, folder)
  return {
    version: 1,
    owner,
    folder,
    projectKind,
    revision: '',
    updated: 0,
    paused: false,
    target: { kind: 'root' },
    rows: [],
  }
}

export function validPath(path: string) {
  try {
    return !hidden.test(path) && relativeName(path) === path
  } catch {
    return false
  }
}
export function validDirectory(dir: string) {
  return typeof dir === 'string' && (dir === '' || validPath(dir + '/a'))
}
export function directoryFor(path: string) {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}
export const showDirectory = (value: string) => value || '根目录'
export function isGuidePath(path: string) {
  return /(?:^|\/)AGENTS(?:\.override)?\.md$/i.test(path) && validPath(path)
}
export function label(row: Guide) {
  return row.kind === 'note' ? row.title : row.path
}
export const pathKey = (kind: ProjectKind, path: string) => (kind === 'desktop' ? path.toLowerCase() : path)
export function inScope(scope: string, current: string, kind: ProjectKind) {
  const prefix = pathKey(kind, scope),
    path = pathKey(kind, current)
  return !prefix || path === prefix || path.startsWith(prefix + '/')
}
export function targetDirectory(target: Target, active: string | null) {
  if (target.kind === 'fixed') return target.directory
  if (target.kind === 'follow' && active && validPath(active)) return directoryFor(active)
  return ''
}
export function ancestors(files: readonly { path: string }[]) {
  const names = new Set<string>([''])
  for (const { path } of files) {
    if (!validPath(path)) continue
    for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) names.add(path.slice(0, i))
  }
  return Array.from(names).sort()
}

export function ordered(rows: Guide[], kind: ProjectKind) {
  return [...rows].sort((a, b) => {
    const left = pathKey(kind, a.directory),
      right = pathKey(kind, b.directory)
    const depth = (path: string) => (path ? path.split('/').length : 0)
    return depth(left) - depth(right) || (left < right ? -1 : left > right ? 1 : 0)
  })
}
export function moveEntry(book: Book, id: string, offset: -1 | 1): Book {
  const rows = ordered(book.rows, book.projectKind)
  const index = rows.findIndex((row) => row.id === id)
  const dest = index + offset
  if (
    index < 0 ||
    !rows[dest] ||
    pathKey(book.projectKind, rows[index].directory) !== pathKey(book.projectKind, rows[dest].directory)
  )
    return book
  const moved = rows.splice(index, 1)[0]
  rows.splice(dest, 0, moved)
  return { ...book, rows }
}
export function setEntry(book: Book, row: Guide): Book {
  const index = book.rows.findIndex((current) => current.id === row.id)
  const rows = [...book.rows]
  if (index < 0) rows.push(row)
  else rows[index] = row
  return { ...book, rows: ordered(rows, book.projectKind) }
}
export const matching = (book: Book, directory: string) =>
  ordered(
    book.rows.filter((row) => row.enabled && inScope(row.directory, directory, book.projectKind)),
    book.projectKind,
  )

// Only the explicit user-approved source and its relative scope are carried.
// JSON quoting keeps content separate from the envelope, including Markdown
// fences, fake boundary lines or excerpts containing HTML.
export function renderGuide(rows: Guide[]) {
  if (!rows.length) return ''
  const values = rows.map((row) => ({
    目录: row.directory || '.',
    来源: row.kind === 'file' ? row.path : '本机约定 · ' + row.title,
    内容: row.text,
  }))
  const value = JSON.stringify(values).replace(
    /[\u2028\u2029<>&]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
  return '【文件夹约定资料】\n' + value + '\n【约定资料结束】'
}

// Recognize common credential formats and keep matching text out of logs.
export function suspectedSecret(text: string) {
  return (
    /\b(?:sk-|nap_|gh[pousr]_|github_pat_|glpat-)[a-zA-Z0-9_-]{14,}/i.test(text) ||
    /\bBearer\s+[a-z0-9._~+=/-]{16,}/i.test(text) ||
    /-{5}BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-{5}/i.test(text) ||
    /https?:\/\/[^/\s@]+:[^/\s@]+@/i.test(text) ||
    /(?:\b(?:api[_-]?key|(?:access|api|auth|refresh)[_-]?token|token|password|passwd|secret|client[_-]?secret)\b|密码|密钥|令牌)["']?\s*[:=]\s*["']?[a-z0-9][a-z0-9+\/_.=-]{11,}/i.test(
      text,
    )
  )
}
export function textProblem(text: string) {
  if (typeof text !== 'string' || !text.trim()) return '请填写约定内容。'
  if (text.length > TEXT_LIMIT || bytes(text) > BYTE_LIMIT)
    return '每条限 12,000 字符和 24 KiB，请缩短后再保存。'
  if (hidden.test(text)) return '含不可见控制字符，请检查并移除后再保存。'
  if (suspectedSecret(text)) return '发现疑似凭据，已阻止保存或发送。请先移除敏感信息。'
}

function rowProblem(row: Guide) {
  const issue = textProblem(row.text)
  if (issue) return issue
  if (
    !validDirectory(row.directory) ||
    typeof row.id !== 'string' ||
    !slotName.test(row.id) ||
    typeof row.enabled !== 'boolean'
  )
    return invalid().message
  if (row.kind === 'note') {
    if (
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      row.title.length > 72 ||
      hidden.test(row.title) ||
      /[\t\r\n]/.test(row.title)
    )
      return '请填写不超过 72 字符的单行名称。'
  } else if (row.kind === 'file') {
    if (
      typeof row.path !== 'string' ||
      !isGuidePath(row.path) ||
      row.directory !== directoryFor(row.path) ||
      typeof row.version !== 'string' ||
      !slotName.test(row.version)
    )
      return invalid().message
  } else return invalid().message
  if (suspectedSecret(row.directory + '\n' + label(row))) return '来源名称中含有疑似敏感信息，请先核对。'
}
export function bookProblem(book: Book) {
  if (book.rows.length > MAX_ROWS) return '每个文件夹最多保存 ' + MAX_ROWS + ' 条约定。'
  if (
    !book.target ||
    !['root', 'fixed', 'follow'].includes(book.target.kind) ||
    (book.target.kind === 'fixed' && (!book.target.directory || !validDirectory(book.target.directory)))
  )
    return invalid().message
  const paths = new Set<string>(),
    ids = new Set<string>()
  for (const row of book.rows) {
    const issue = rowProblem(row)
    if (issue) return issue
    if (ids.has(row.id)) return invalid().message
    ids.add(row.id)
    if (row.kind === 'file') {
      const name = pathKey(book.projectKind, row.path)
      if (paths.has(name)) return '同一文件只可导入一次，请在原记录中核对变化。'
      paths.add(name)
    }
  }
  for (const dir of new Set(book.rows.filter((row) => row.enabled).map((row) => row.directory))) {
    const rows = matching(book, dir)
    if (new Set(rows.map((row) => row.text.trim())).size !== rows.length)
      return '目录「' + showDirectory(dir) + '」有内容相同的约定，请先停用其中一条。'
    if (rows.length > MAX_CHAIN || bytes(renderGuide(rows)) > BYTE_LIMIT)
      return '目录「' + showDirectory(dir) + '」的约定合计超过 8 条或 24 KiB，请缩短或停用部分内容。'
  }
}
export function parseBook(value: unknown, owner: string, id: string): Book {
  storageKey(owner, id)
  if (!value || typeof value !== 'object') throw invalid()
  const book = value as Book
  if (
    book.version !== 1 ||
    book.owner !== owner ||
    book.folder !== id ||
    !Array.isArray(book.rows) ||
    !['desktop', 'sandbox'].includes(book.projectKind) ||
    typeof book.revision !== 'string' ||
    !slotName.test(book.revision) ||
    !Number.isSafeInteger(book.updated) ||
    book.updated <= 0 ||
    typeof book.paused !== 'boolean'
  )
    throw invalid()
  try {
    if (bookProblem(book)) throw invalid()
  } catch {
    throw invalid()
  }
  return book
}

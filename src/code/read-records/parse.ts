import type { AuditEntry } from '../../engine/contracts'
import type { FileHit, FileSnapshot } from '../contracts'
import { FILE_BYTES, relativeName } from '../files'
import { identifier, maxFiles, pageChars, readPrefix, searchPrefix } from './reference'

export type Group = { path: string; version?: string; hits: FileHit[] }
export type Results = { kind: 'search'; groups: Group[]; scanned: number; count: number; notes: string[] }
type Point = { line: number; column: number }
export type Reading = {
  kind: 'read'
  path: string
  version: string
  start: Point
  end: Point
  size: number
  total: number
  next?: Point
  retained: string
  clipped: boolean
}
const int = (n: unknown, min = 1, max = FILE_BYTES + 1): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
const safePath = (value: unknown) => {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value) || value.includes('[已隐藏]')) return
  return relativeName(value)
}
export function projectOf(step: AuditEntry) {
  const prefix = step.name === 'read_file' ? readPrefix : searchPrefix
  if (typeof step.reference !== 'string' || !step.reference.startsWith(prefix)) return
  const id = step.reference.slice(prefix.length).split(':', 1)[0]
  if (identifier(id)) return id
}

function results(step: AuditEntry): Results | undefined {
  const data = JSON.parse(step.result!)
  if (!Array.isArray(data.hits) || data.hits.length > maxFiles || !int(data.scanned, 0, 1500)) return
  const grouped = new Map<string, Group>()
  for (const item of data.hits) {
    const path = safePath(item.path)
    if (
      !path ||
      item.path !== path ||
      !int(item.line) ||
      !int(item.column) ||
      typeof item.snippet !== 'string' ||
      item.snippet.length > 1024
    )
      return
    let row = grouped.get(path)
    if (!row) {
      row = { path, hits: [] }
      grouped.set(path, row)
    }
    const { line, column, snippet, offset, length } = item
    const highlight =
      int(offset, 0, 1024) &&
      int(length, 1, 512) &&
      offset + length <= snippet.length &&
      !snippet.includes('[已隐藏]')
    row.hits.push({ path, line, column, snippet, ...(highlight ? { offset, length } : {}) })
  }
  const groups = [...grouped.values()]
  const fields = step.reference!.split(':')
  const versions = fields[2]?.split(',') ?? []
  const notes: string[] = []
  if (fields.length === 3 && versions.length === groups.length && versions.every(identifier)) {
    for (const [i, value] of versions.entries()) groups[i].version = value
  } else if (groups.length) notes.push('记录缺少完整文件版本，不能定位。')
  if (data.next)
    notes.push(
      data.limitedBy === 'files' || data.limitedBy === 'bytes'
        ? '本批达到扫描上限，还有文件未查。'
        : '还有后续位置，本页未全部列出。',
    )
  if (data.treeTruncated) notes.push('项目清单未完整列出。')
  if (int(data.unreadable)) notes.push(data.unreadable + ' 个文件无法读取。')
  if (int(data.oversized)) notes.push(data.oversized + ' 个文件过大。')
  if (data.notice) notes.push('本轮返回空间不足，可缩小范围后重查。')
  if (data.truncated && !notes.length) notes.push('仅显示本次实际返回的范围。')
  return { kind: 'search', groups, scanned: data.scanned, count: data.hits.length, notes }
}

// The audit log may stop in the middle of a JSON escape. Decode only the
// complete string units actually retained before the engine's clipping mark.
// Never infer omitted text or try to parse a local resource identifier.
function keptPrefix(payload: string) {
  const end = ' …[已截短]'
  const field = '"text":"'
  const first = payload.indexOf(field)
  if (!payload.endsWith(end) || first < 0) return
  const start = first + field.length
  const raw = payload.slice(start, -end.length)
  const part = /^(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-f]{4}))*/i.exec(raw)?.[0] ?? ''
  return (JSON.parse('"' + part + '"') as string).replace(/[\uD800-\uDBFF]$/, '')
}

function reading(step: AuditEntry): Reading | undefined {
  const fields = step.reference!.split(':')
  const version = fields[2]
  if (fields.length !== 4 || !identifier(version) || !/^\d{1,8}(?:,\d{1,8}){7}$/.test(fields[3])) return
  const [first, col, size, last, end, total, nextLine, nextColumn] = fields[3].split(',').map(Number)
  if (
    !int(first) ||
    !int(col) ||
    !int(size, 0, pageChars) ||
    !int(last, first, first + 399) ||
    !int(end) ||
    !int(total, 0) ||
    (total && total < last) ||
    !int(nextLine, 0) ||
    !int(nextColumn, 0)
  )
    return
  if (
    nextLine
      ? !((nextLine === last && nextColumn === end) || (nextLine === last + 1 && nextColumn === 1))
      : !!nextColumn
  )
    return
  const path = safePath(step.args?.path)
  if (!path || (step.args.startLine ?? 1) !== first || (step.args.startColumn ?? 1) !== col) return
  const payload = step.result!
  let text: string | undefined
  let clipped = false
  try {
    const parsed = JSON.parse(payload)
    if (
      typeof parsed.text !== 'string' ||
      (parsed.path !== undefined && parsed.path !== path) ||
      (parsed.startLine !== undefined && parsed.startLine !== first) ||
      (parsed.startColumn !== undefined && parsed.startColumn !== col) ||
      (parsed.endLine !== undefined && parsed.endLine !== last)
    )
      return
    text = parsed.text
  } catch {
    text = keptPrefix(payload)
    clipped = true
  }
  if (text === undefined || text.length > pageChars) return
  return {
    kind: 'read',
    path,
    version,
    start: { line: first, column: col },
    end: { line: last, column: end },
    size,
    total,
    next: nextLine ? { line: nextLine, column: nextColumn } : undefined,
    retained: text,
    clipped,
  }
}

export function parse(step: AuditEntry) {
  if (
    step.status !== 'success' ||
    step.risk !== 'read' ||
    !projectOf(step) ||
    !step.result ||
    step.result.length > 4096 ||
    typeof step.result !== 'string'
  )
    return
  try {
    return step.name === 'search_files'
      ? results(step)
      : step.name === 'read_file'
        ? reading(step)
        : undefined
  } catch {
    return
  }
}

const changed = () => Error('文件已变化，请重新读取保存版。')
function splitPair(text: string, at: number) {
  return at > 0 && at < text.length && text.codePointAt(at - 1)! > 0xffff
}
export function localPage(file: FileSnapshot, page: Reading) {
  if (file.path !== page.path || file.version !== page.version) throw changed()
  let from = 0
  for (let line = 1; line < page.start.line; line++) {
    const br = file.text.indexOf('\n', from)
    if (br === -1) throw changed()
    from = br + 1
  }
  const last = file.text.indexOf('\n', from)
  from += page.start.column - 1
  const to = from + page.size
  if (
    from > (last < 0 ? file.text.length : last) ||
    to > file.text.length ||
    splitPair(file.text, from) ||
    splitPair(file.text, to)
  )
    throw changed()
  const text = file.text.slice(from, to)
  const rows = text.split('\n')
  if (
    page.start.line + rows.length - 1 !== page.end.line ||
    rows.at(-1)!.length + (rows.length === 1 ? page.start.column : 1) !== page.end.column
  )
    throw changed()
  return text
}

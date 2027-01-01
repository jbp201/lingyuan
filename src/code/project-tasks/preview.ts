import { redact } from '../../engine/common'
import type { AuditEntry } from '../../engine/contracts'
import { suspectedSecret } from '../../folder-guides/model'
import type { FileSnapshot } from '../contracts'
import { FILE_BYTES, validateText } from '../files'
import type { SavedLocation } from '../lookup/locations'
import { verifyFile } from '../reply-links/receipt'
import { supportedPath, version, type Diagnostic } from './versions'

export type DisplayLine = {
  line: number
  left: string
  mark?: string
  right: string
  croppedLeft: boolean
  croppedRight: boolean
}
export type Review = {
  spot: SavedLocation
  lines: DisplayLine[]
  status: 'match' | 'changed' | 'unknown'
}

/** Guard both the local preview and each subsequent editor read. Do not
 * propagate native exceptions, compiler logs or snippets into receipts. */
export function verifySaved(file: FileSnapshot, spot: SavedLocation, step: AuditEntry) {
  if (
    !supportedPath(spot.path) ||
    file.path !== spot.path ||
    !version(spot.version) ||
    file.version !== spot.version
  )
    throw Error('保存版已变化，请重新核对当前内容。')
  if (
    !Number.isSafeInteger(file.size) ||
    file.size < 0 ||
    file.size > FILE_BYTES ||
    typeof file.text !== 'string' ||
    file.text.length > FILE_BYTES ||
    file.text.includes('\r')
  )
    throw Error('文件过大或并非可定位的已保存文本。')
  validateText(file.text)
  if (
    sensitive(file.text) ||
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(file.text)
  )
    throw Error('文件可能含有敏感内容或影响显示方向的字符，不在任务记录中预览或定位。')
  try {
    verifyFile(file, { spot, step })
  } catch {
    throw Error('旧行列已超出当前保存版或在字符中间，未跳转。请重新核对任务。')
  }
}

function sensitive(text: string) {
  if (redact(text) !== text) return true
  // Bound the work of the existing URL / credential checks for files
  // containing very long source lines. Scan across chunk boundaries.
  for (let start = 0; start < text.length; start += 3072)
    if (suspectedSecret(text.slice(start, start + 4096))) return true
  return false
}

function linesFor(text: string, at: Diagnostic) {
  // Retain only a short window around the requested point, never the
  // complete source in component state. Columns count UTF-16 code units.
  let start = 0
  for (let i = 1; i < at.line; i++) start = text.indexOf('\n', start) + 1
  const rows: DisplayLine[] = []
  let line = at.line
  while (line > 1 && at.line - line < 2) {
    start = start > 1 ? text.lastIndexOf('\n', start - 2) + 1 : 0
    line--
  }
  const cut = (n: number) => (n > 0 && text.codePointAt(n - 1)! > 0xffff ? n - 1 : n)
  while (line <= at.line + 2) {
    const eol = text.indexOf('\n', start)
    const end = eol < 0 ? text.length : eol
    const active = line === at.line
    const point = active ? start + at.column - 1 : start
    const next = active && point < end ? point + (text.codePointAt(point)! > 0xffff ? 2 : 1) : point
    const from = cut(Math.max(start, point - 96))
    const to = cut(Math.min(end, Math.max(next, from + 220)))
    rows.push({
      line,
      left: text.slice(from, point),
      mark: active ? text.slice(point, next) : undefined,
      right: text.slice(next, to),
      croppedLeft: from > start,
      croppedRight: to < end,
    })
    if (eol < 0) break
    start = eol + 1
    line++
  }
  return rows
}

export function preview(file: FileSnapshot, issue: Diagnostic, step: AuditEntry, saved?: string): Review {
  const spot: SavedLocation = {
    ...issue,
    code: undefined,
    version: file.version,
    label: '任务诊断',
    length: 0,
  }
  verifySaved(file, spot, step)
  return {
    spot,
    lines: linesFor(file.text, issue),
    status: !saved ? 'unknown' : file.version === saved ? 'match' : 'changed',
  }
}

import type { AuditEntry } from '../../engine/contracts'
import type { FileSnapshot } from '../contracts'
import { FILE_BYTES, relativeName } from '../files'
import { locations, type SavedLocation } from '../lookup/locations'
import { localPage, parse, projectOf, type Reading } from '../read-records/parse'

export type Position = { path: string; line: number; column?: number; end: number }
export type Proof = { spot: SavedLocation; step: AuditEntry }
type Range = { step: AuditEntry; page: Reading; lines: string[] }
type Known = { version: string; points: Map<number, Proof[]>; pages: Range[] }

const syntax =
  /^([^:#?]+)(?::([1-9]\d{0,6})(?::([1-9]\d{0,6})|-([1-9]\d{0,6}))?|#L([1-9]\d{0,6})(?:C([1-9]\d{0,6})|-L?([1-9]\d{0,6}))?)$/
const forbidden =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]|^(?:[a-z]|file|https?|javascript|data|mailto|blob|vscode|ftp):|^(?:[\\/]|~[\\/])/iu

/** Parse a location only. The resulting spelling never goes to a read call. */
export function position(raw: string, link = false): Position | undefined {
  if (!raw || raw.length > 1900 || raw.trim() !== raw || forbidden.test(raw)) return
  let value = raw
  if (link) {
    // Markdown encodes spaces and non-ASCII names. Reject encoded path
    // separators, dots, schemes, query syntax and nested escaping.
    if (/%(?!20)[0-7][\da-f]/i.test(raw) || raw.includes('\\') || /^[^/?#]+:/.test(raw)) return
    try {
      value = decodeURIComponent(raw)
    } catch {
      return
    }
  }
  if (value.length > 640 || forbidden.test(value) || value.includes('%')) return
  const match = syntax.exec(value)
  if (!match) return
  const [, file, decimalLine, decimalColumn, decimalEnd, hashLine, hashColumn, hashEnd] = match
  const path = file.replace(/^\.[\\/]/, '').replaceAll('\\', '/')
  if (!path || path.trim() !== path || path.includes('[已隐藏]')) return
  try {
    if (relativeName(path) !== path) return
  } catch {
    return
  }
  const line = Number(decimalLine ?? hashLine),
    column = Number(decimalColumn ?? hashColumn) || undefined
  const end = Number(decimalEnd ?? hashEnd ?? line)
  if (end < line || end > FILE_BYTES + 1 || (column && column > FILE_BYTES + 1) || end - line >= 400) return
  return { path, line, column, end }
}

function readingRange(step: AuditEntry, page: Reading): Range | undefined {
  const { retained, start, end, size, clipped } = page
  if (
    !size ||
    !retained ||
    retained.length > size ||
    retained.includes('[已隐藏]') ||
    retained.includes('\r') ||
    (typeof step.args?.endLine === 'number' && end.line > step.args.endLine)
  )
    return
  const lines = retained.split('\n')
  const last = start.line + lines.length - 1
  if (clipped) {
    // A clipped fragment proves at most its complete lines. Do not infer
    // anything about later text from a line count or the requested end.
    if (last > end.line) return
    lines.pop()
  } else if (
    retained.length !== size ||
    last !== end.line ||
    lines.at(-1)!.length + (lines.length === 1 ? start.column : 1) !== end.column
  )
    return
  if (!lines.length) return
  return { step, page, lines }
}

function split(text: string, index: number) {
  return index > 0 && index < text.length && text.codePointAt(index - 1)! > 0xffff
}
function pageSpot({ page, step, lines }: Range, to: Position): Proof | undefined {
  const index = to.line - page.start.line
  if (index < 0 || to.end - page.start.line >= lines.length) return
  const first = index === 0 ? page.start.column : 1
  const column = to.column ?? first
  const local = column - first
  if (local < 0 || local >= lines[index].length || split(lines[index], local)) return
  if (to.end > to.line && !lines[to.end - page.start.line].length) return
  return {
    step,
    spot: { path: page.path, version: page.version, line: to.line, column, label: '已读位置' },
  }
}

/** Only device-local tool receipts in one completed answer contribute.
 * Conflicting versions invalidate the entire file, including old aliases. */
export function verifiedPositions(project: string, steps: AuditEntry[]) {
  const known = new Map<string, Known | null>()
  const claim = (path: string, version: string) => {
    const previous = known.get(path)
    if (previous === null || (previous && previous.version !== version)) {
      known.set(path, null)
      return
    }
    if (previous) return previous
    const next: Known = { version, points: new Map(), pages: [] }
    known.set(path, next)
    return next
  }
  function point(step: AuditEntry, spot: SavedLocation) {
    const file = claim(spot.path, spot.version)
    if (!file) return
    const row = file.points.get(spot.line) ?? []
    row.push({ step, spot })
    file.points.set(spot.line, row)
  }
  for (const step of steps) {
    // A write can only remove evidence. In particular a checkpoint and
    // its file list are never sufficient to link a newly generated file.
    if (step.name === 'edit_files' && step.status === 'success') {
      try {
        const { saved } = JSON.parse(step.result ?? '')
        if (
          !Array.isArray(saved) ||
          !saved.length ||
          !saved.every((p) => typeof p === 'string' && relativeName(p) === p)
        )
          known.clear()
        else for (const path of saved) known.delete(path)
      } catch {
        known.clear()
      }
      continue
    }
    if (
      step.status !== 'success' ||
      step.risk !== 'read' ||
      step.fromText ||
      step.interrupted ||
      step.decision === 'denied'
    )
      continue
    if (step.name === 'code_lookup') {
      const found = locations(step, project)
      if (!found || (step.args?.action !== undefined && step.args.action !== found.action)) continue
      // Use protocol roles for eligibility, independent of translated labels.
      const { ambiguous, rows } = JSON.parse(step.result!)
      if (ambiguous) continue
      for (const [i, item] of found.rows.entries()) {
        if (
          ['definition', 'declaration', 'alias', 'read', 'write', 'dependency', 'error'].includes(
            rows[i].role,
          )
        )
          point(step, item)
      }
      continue
    }
    if (!['read_file', 'search_files'].includes(step.name) || projectOf(step) !== project) continue
    const result = parse(step)
    if (result?.kind === 'read') {
      const file = claim(result.path, result.version)
      const range = readingRange(step, result)
      if (file && range) file.pages.push(range)
    } else if (result?.kind === 'search') {
      for (const group of result.groups) {
        if (!group.version) continue
        for (const hit of group.hits) {
          if (hit.length === undefined || hit.offset === undefined) continue
          point(step, {
            path: group.path,
            version: group.version,
            line: hit.line,
            column: hit.column,
            length: hit.length,
            label: '搜索命中',
          })
        }
      }
    }
  }
  return (to: Position): Proof | undefined => {
    const file = known.get(to.path)
    if (!file) return
    const row = to.line === to.end ? file.points.get(to.line) : undefined
    const hit = to.column ? row?.find((item) => item.spot.column === to.column) : row?.[0]
    if (hit && (!row || to.column || row.every((v) => v.spot.column === hit.spot.column))) return hit
    for (const entry of file.pages) {
      const match = pageSpot(entry, to)
      if (match) return match
    }
    // Several different verified columns still identify one line. Do not
    // highlight an arbitrary symbol when the reply did not name a column.
    if (hit) return { ...hit, spot: { ...hit.spot, length: undefined, symbol: undefined } }
  }
}

const stale = () => Error('位置已变化，请重新读取或查询保存版。')
export function verifyFile(file: FileSnapshot, proof: Proof) {
  const { spot, step } = proof
  if (file.path !== spot.path || file.version !== spot.version) throw stale()
  if (step.name === 'read_file') {
    const page = parse(step)
    if (page?.kind !== 'read') throw stale()
    const value = localPage(file, page)
    if (page.clipped ? !value.startsWith(page.retained) : value !== page.retained) throw stale()
  }
  let start = 0
  for (let line = 1; line < spot.line; line++) {
    const end = file.text.indexOf('\n', start)
    if (end < 0) throw stale()
    start = end + 1
  }
  const next = file.text.indexOf('\n', start)
  const end = next < 0 ? file.text.length : next
  const at = start + spot.column - 1
  const finish = at + (spot.length ?? 0)
  if (at > end || finish > end || split(file.text, at) || split(file.text, finish)) throw stale()
  if (step.name === 'search_files') {
    const result = parse(step)
    if (result?.kind !== 'search') throw stale()
    const match = result.groups
      .find((g) => g.path === file.path && g.version === file.version)
      ?.hits.find(
        (h) => h.line === spot.line && h.column === spot.column && h.length && h.offset !== undefined,
      )
    if (
      !match ||
      !match.length ||
      match.offset === undefined ||
      at + match.length > end ||
      file.text.slice(at, at + match.length) !==
        match.snippet.slice(match.offset, match.offset + match.length)
    )
      throw stale()
  } else if (
    step.name === 'code_lookup' &&
    spot.symbol &&
    spot.length === spot.symbol.length &&
    file.text.slice(at, finish) !== spot.symbol
  )
    throw stale()
}

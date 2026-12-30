import type { ToolResult } from '../../engine/contracts'
import { redact } from '../../engine/common'
import { suspectedSecret } from '../../folder-guides/model'
import type { ProjectSources } from '../compiler/project'
import type { Findings, Symbols, SymbolSpot } from '../compiler/protocol'
import type { Issue } from '../syntax'
import { completeJSON, responseBudget } from '../find/pages'
import { localReference, maxChars, maxLocations, maxPaths } from './locations'
import { pathOf, type Request } from './schema'

export type Snapshot = Pick<ProjectSources, 'sources' | 'versions' | 'incomplete' | 'total'>
type Hit = (SymbolSpot | Issue) & { path: string }
const unsafe = (text: string) =>
  suspectedSecret(text) ||
  redact(text) !== text ||
  /[\p{Cf}]|(?:[a-z]:[\\/]|\\\\|(?:^|['"\s])\/(?:home|Users|storage|data|private|mnt|workspace|lib)\/)/iu.test(
    text,
  )
const clip = (s: string, n: number) =>
  s.length <= n ? s : s.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
function safeText(s: string | undefined, n: number) {
  if (s && !unsafe(s)) return clip(s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').trim(), n)
}

// Look at the complete line before quoting any part. A clipped fragment
// on its own can omit the key name that marks a sensitive assignment.
function sourceLine(text: string, row: Hit) {
  let begin = 0
  if ('start' in row) begin = text.lastIndexOf('\n', row.start - 1) + 1
  else
    for (let i = 1; i < row.line; i++) {
      const at = text.indexOf('\n', begin)
      if (at < 0) return
      begin = at + 1
    }
  const next = text.indexOf('\n', begin)
  const end = next < 0 ? text.length : next
  if (end - begin > 640 || begin + row.column - 1 > end) return
  const line = text.slice(begin, end)
  if (unsafe(line)) return
  const left = Math.max(0, row.column - 1 - 44)
  return safeText((left ? '…' : '') + line.slice(left).replace(/^[\uDC00-\uDFFF]/, ''), 108)
}
function detail(row: Hit, text: string, ambiguous: boolean) {
  const { path, line, column } = row
  const excerpt = sourceLine(text, row)
  if ('message' in row)
    return {
      path,
      line,
      column,
      role: row.severity,
      code: row.code,
      message: excerpt === undefined ? undefined : safeText(row.message, 150),
      excerpt,
    }
  return {
    path,
    line,
    column,
    role: ambiguous ? 'candidate' : (row.role ?? 'declaration'),
    length: row.length > 0 && row.length <= 160 ? row.length : undefined,
    name: excerpt === undefined ? undefined : safeText(row.name, 64),
    kind: row.kind,
    container: excerpt === undefined ? undefined : safeText(row.container, 48),
    excerpt,
  }
}

export function report(
  request: Request,
  project: string,
  input: Snapshot,
  finding: Findings | Symbols,
  dirty: boolean,
  outputChars?: number,
) {
  const limit = Math.min(maxChars, responseBudget(outputChars))
  const files = new Map(input.sources.map((file) => [file.path, file.text]))
  const versions = new Map<string, string>()
  const raw = 'issues' in finding ? finding.issues : finding.rows
  const matches = raw.filter((row): row is Hit => {
    const p = row.path
    if (!p || !input.versions.get(p) || !files.has(p) || unsafe(p)) return false
    try {
      return pathOf(p) === p
    } catch {
      return false
    }
  })
  const { offset, action } = request
  if (offset && offset >= matches.length) throw Error('本次结果没有这一页，请从 offset 0 重新查询。')
  const notes: string[] = []
  const ambiguous = 'ambiguous' in finding && !!finding.ambiguous
  if (ambiguous)
    notes.push(
      request.symbol
        ? '仅为同名候选，请指定 line 和 column 重查。'
        : '该列未命中标识符。以下是本行候选，请用 symbol 或准确的行列重查。',
    )
  if (dirty) notes.push('查询仅使用已保存内容，未保存的修改不在内。')
  if (matches.length !== raw.length) notes.push('已略去无法核验或不适合展示的位置。')
  if (finding.truncated) notes.push('已达到分析上限，结果不完整。')
  const partial = input.incomplete || finding.truncated || matches.length !== raw.length
  if (input.incomplete) notes.push('部分文件未载入。')
  for (const note of finding.notes) {
    if (ambiguous && note.includes('候选位置')) continue
    const safe = safeText(note, 82)
    if (safe && notes.length < 8 && !notes.includes(safe)) notes.push(safe)
  }
  type Point = { path: string; line: number; column: number; role?: string; code?: number; length?: number }
  const rows: (ReturnType<typeof detail> | Point)[] = []
  const pack = () =>
    JSON.stringify({
      action,
      source: 'saved',
      scanned: finding.count,
      available: input.total,
      found: matches.length,
      ambiguous: ambiguous || undefined,
      partial: partial || undefined,
      notes: notes.length ? notes : undefined,
      offset: offset || undefined,
      nextOffset: offset + rows.length < matches.length ? offset + rows.length : undefined,
      rows,
    })
  for (const hit of matches.slice(offset, offset + maxLocations)) {
    const { path } = hit
    if (!versions.has(path) && versions.size >= maxPaths) break
    const row = detail(hit, files.get(path)!, ambiguous)
    rows.push(row)
    if (rows.length === 1 && pack().length > limit) {
      // Preserve a useful, clickable first location even when only a small
      // part of the model's context is available for this call.
      row.excerpt = undefined
      if (pack().length > limit)
        rows[0] = {
          path,
          line: row.line,
          column: row.column,
          role: row.role,
          code: row.code,
          length: row.length,
        }
      while (notes.length > 1 && pack().length > limit) notes.pop()
    }
    if (pack().length > limit) {
      rows.pop()
      break
    }
    versions.set(path, input.versions.get(path)!)
  }
  if (!matches.length) while (notes.length > 1 && pack().length > limit) notes.pop()
  const text = pack()
  if ((matches.length && !rows.length) || text.length > limit) {
    const fallback = {
      action,
      source: 'saved',
      partial: true,
      notes: ['回执空间不足，请单独调用并缩小范围。'],
      rows: [],
    }
    return { result: { text: completeJSON(fallback, limit) } as ToolResult, versions }
  }
  const result: ToolResult = { text, reference: localReference(project, versions) }
  return { result, versions }
}

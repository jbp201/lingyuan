import type { FileHit, FileSnapshot, FindOptions, FindResult, ProjectFile } from '../contracts'
import { redact } from '../../engine/common'
import { suspectedSecret } from '../../folder-guides/model'
import { inventory } from './inventory'
import { literalPattern } from './literal'
import { continuationFor, responseBudget } from './pages'

type Read = (
  path: string,
) => Promise<(Pick<FileSnapshot, 'text'> & Partial<Pick<FileSnapshot, 'version'>>) | null>
const fileLimit = 1500
const byteLimit = 16 * 1024 * 1024

function context(
  path: string,
  text: string,
  match: RegExpExecArray,
  line: number,
  start: number,
  end: number,
): FileHit {
  const at = match.index,
    to = at + match[0].length
  let left = Math.max(start, at - 36)
  let right = Math.min(end, to + 90)
  if (left > start && text.codePointAt(left - 1)! > 0xffff) left--
  if (right < end && text.codePointAt(right - 1)! > 0xffff) right++
  const base = { path, line, column: at - start + 1 }
  const inspect = text.slice(Math.max(start, left - 110), Math.min(end, right + 110))
  if (suspectedSecret(inspect) || redact(inspect) !== inspect)
    return { ...base, snippet: '[疑似敏感内容，片段已隐藏]' }
  const prefix = left === start ? '' : '…'
  return {
    ...base,
    snippet: prefix + text.slice(left, right) + (right < end ? '…' : ''),
    offset: at - left + prefix.length,
    length: match[0].length,
  }
}

// Return valid, bounded JSON even when the first hit has a very long path
// or the model shares a small allowance between many simultaneous calls.
function fit(page: FindResult, budget: number): FindResult {
  const fits = () => JSON.stringify(page).length <= budget
  if (fits()) return page
  if (page.hits.length === 1) {
    const item = page.hits[0]
    if (item.offset !== undefined && item.length !== undefined) {
      item.snippet = item.snippet.slice(item.offset, item.offset + item.length)
      item.offset = 0
      if (fits()) return page
    }
    page.hits[0] = { path: item.path, line: item.line, column: item.column, snippet: '…' }
    if (fits()) return page
  }
  return {
    hits: [],
    scanned: page.scanned,
    truncated: true,
    limitedBy: 'output',
    notice: '返回预算不足，请单独调用并收窄范围。',
  }
}

export async function scanSaved(
  raw: ProjectFile[],
  options: FindOptions,
  read: Read,
  treeTruncated: boolean,
): Promise<FindResult> {
  if (typeof options.query !== 'string') throw Error('请输入单行搜索词。')
  // Preserve prior assistant behavior at the edges of a query. The editor
  // has always supported significant leading/trailing spaces separately.
  const query = options.query.trim()
  if (!query || query.length > 512 || /[\r\n\0\p{Cs}]/u.test(query))
    throw Error('请输入单行搜索词，最多 512 个字符。')
  const match = literalPattern({
    query,
    matchCase: options.matchCase === true,
    whole: options.whole === true,
  })
  const limit = Math.min(250, Math.max(1, Math.trunc(options.limit || 80)))
  const { list, oversized } = inventory(raw, { path: options.path, include: options.include })
  const cursor = continuationFor(list, options, treeTruncated)
  const first = await cursor.start()
  const budget = options.outputChars === undefined ? Infinity : responseBudget(options.outputChars)
  const hits: FileHit[] = []
  const versions = new Map<string, string>()
  const result: FindResult = { hits, truncated: treeTruncated || !!oversized, scanned: 0 }
  if (treeTruncated) result.treeTruncated = true
  if (oversized) result.oversized = oversized
  // Reserve the complete metadata, including the largest possible continuation.
  let characters = JSON.stringify({
    ...result,
    truncated: false,
    scanned: fileLimit,
    unreadable: fileLimit,
    next: '0'.repeat(44),
    limitedBy: 'output',
  }).length
  function finish() {
    const page = fit(result, budget)
    // Count only the public JSON against the existing output budget. Do
    // not read another file or use a text fallback for a missing version.
    if (!options.captureVersions) return page
    const paths = new Set(page.hits.map((hit) => hit.path))
    return { ...page, localVersions: [...paths].map((path) => versions.get(path) ?? '') }
  }
  async function more(reason: FindResult['limitedBy'], index: number, at = 0, version?: string) {
    result.truncated = true
    result.limitedBy = reason
    result.next = await cursor.after(index, at, version)
    return finish()
  }
  let used = 0
  for (let i = first.index; i < list.length; i++) {
    const file = list[i]
    if (i - first.index >= fileLimit) return more('files', i)
    if (used + file.size > byteLimit) return more('bytes', i)
    used += file.size
    const snapshot = await read(file.path).catch(() => null)
    const version = snapshot?.version ?? snapshot?.text
    if (i === first.index && first.version) await cursor.check(version, first.version)
    if (!snapshot || typeof snapshot.text !== 'string' || snapshot.text.includes('\0')) {
      result.unreadable = (result.unreadable ?? 0) + 1
      result.truncated = true
      continue
    }
    result.scanned++
    const text = snapshot.text
    let line = 1,
      start = 0,
      breakAt = text.indexOf('\n')
    // Resume at the first unreturned hit, not the next line. Literal matching
    // across repeated occurrences on one long line must neither skip nor repeat.
    match.lastIndex = i === first.index ? first.at : 0
    for (let found = match.exec(text); found; found = match.exec(text)) {
      if (hits.length >= limit) return more('hits', i, found.index, version)
      while (breakAt >= 0 && breakAt < found.index) {
        line++
        start = breakAt + 1
        breakAt = text.indexOf('\n', start)
      }
      const item = context(file.path, text, found, line, start, breakAt < 0 ? text.length : breakAt)
      characters += JSON.stringify(item).length + (hits.length ? 1 : 0)
      if (hits.length && characters > budget) return more('output', i, found.index, version)
      if (options.captureVersions && snapshot.version) versions.set(file.path, snapshot.version)
      hits.push(item)
    }
  }
  return finish()
}

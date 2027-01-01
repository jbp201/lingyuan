import { splitTableRow } from '../sheets/delimited'
import type { Grid } from './data'
import type { Slide } from '../model'
import { plainLine } from './format'

/** Independent of layout selection and chart intent. A slide can display
 * one native grid. Ambiguous inputs must not lose rows or become a chart. */
type Divider = '|' | '｜'
type Table = { kind: 'table'; grid: Grid; context: string[]; raw: string; from: number; to: number }
type Problem = { kind: 'problem'; reason: string }
export type PipeBlock = Table | Problem | { kind: 'code' }
const problem = (reason: string): Problem => ({ kind: 'problem', reason })
const unequal = '表头、分隔行和数据的列数不一致。'
const missing = '表格缺少清晰的表头或数据行。'
const many = '同页有多组表格或无法确定表格边界。'
const caption =
  /^(?:>\s*)?(?:(?:数据|资料)?来源|备注|讲稿|注释?|说明|口径|结论|小结|副标题|来源说明|source|notes?|caption)\s*[：:]/iu

/** Markdown examples, headings, and note instructions inside source code
 * are literal. Never remove the content or turn the example into a grid. */
export function fencedRows(lines: string[]) {
  const protectedRows = new Set<number>()
  let fence = ''
  for (const [i, value] of lines.entries()) {
    const row = value.trimStart().replace(/^(?:>\s*|[-*+•]\s+)+(?=`{3,}|~{3,})/u, '')
    const opened = /^(`{3,}|~{3,})/u.exec(row)?.[0]
    if (fence) {
      protectedRows.add(i)
      if (
        opened &&
        opened[0] === fence[0] &&
        opened.length >= fence.length &&
        !row.slice(opened.length).trim()
      )
        fence = ''
    } else if (opened) {
      fence = opened
      protectedRows.add(i)
    } else if (/^`[^`]*[|｜][^`]*`\s*$/u.test(row)) protectedRows.add(i)
  }
  return protectedRows
}

// A single '-' followed by a space may be a legitimate alignment cell
// ("- | -"). Remove a list or quote prefix only from consistently framed
// rows, leaving speaker directives in the original text untouched.
const prefix = /^\s*([-*+•>])\s+(?=[|｜].*[|｜]\s*$)/u
function unwrap(lines: string[], used: number[]) {
  for (let i = 0; i < used.length;) {
    const tag = prefix.exec(lines[used[i]])?.[1]
    if (!tag) {
      i++
      continue
    }
    let end = i + 1
    while (end < used.length && prefix.exec(lines[used[end]])?.[1] === tag) end++
    if (end - i >= 3 && rule(lines[used[i + 1]].replace(prefix, ''))) {
      for (let n = i; n < end; n++) lines[used[n]] = lines[used[n]].replace(prefix, '')
    }
    i = end
  }
}
function parts(row: string, separator: Divider) {
  let text = row.trim()
  if (separator === '｜') {
    text = text
      .replace(/(?<!\\)\|/gu, '\\|')
      .replace(/(?<!\\)｜/gu, '|')
      .replace(/\\｜/gu, '｜')
  }
  // Keep an inline code sample such as `A|B` within its own cell.
  if (text.includes('`')) text = text.replace(/`[^`\n]+`/gu, (token) => token.replace(/(?<!\\)\|/gu, '\\|'))
  return splitTableRow(text).map((v) => v.replace(/^(?:`([^`]+)`|\*\*([^*]+)\*\*)$/u, (_, a, b) => a ?? b))
}

const ruleChars = /^[ \t　|｜:：\-－—–─━]+$/u
const marker = (s: string) => /^:?[-—–─━]+:?$/u.test(s.normalize('NFKC'))
function rule(line: string): Divider | undefined {
  if (!/[|｜]/u.test(line)) return
  const value = line.trim()
  const separator = value.includes('|') ? '|' : '｜'
  // A full row of alignment markers, not merely a dash adjacent to a pipe.
  if (!ruleChars.test(value) || (/[—–─━]/u.test(value) && !framed(value, separator))) return
  const cells = parts(value, separator)
  if (cells.length >= 2 && cells.every(marker)) return separator
}
// The separator row is sometimes typed using a different keyboard width.
// Only the markers may switch width. Keep actual cell contents verbatim.
function columns(header: string, ruleSeparator: Divider): Divider {
  const alternate = ruleSeparator === '|' ? '｜' : '|'
  return framed(header, alternate) ? alternate : ruleSeparator
}

export function tableStartsAt(lines: string[], index: number) {
  const header = lines[index]
  if (!header || !/[|｜]/u.test(header)) return false
  let at = index + 1
  while (at < lines.length && !lines[at].trim()) at++
  const sep = rule(lines[at] ?? '')
  return !!sep && parts(header, columns(header, sep)).length > 1
}

function framed(s: string, separator: Divider) {
  const row = s.trim()
  return row.startsWith(separator) && row.endsWith(separator) && !row.endsWith('\\' + separator)
}

export function pipeBlock(value: string): PipeBlock | undefined {
  if (!/[|｜]/u.test(value)) return
  const source = value.replace(/\r\n?/gu, '\n').split('\n')
  const lines = source.slice()
  const locked = fencedRows(lines)
  const used = lines.map((_, i) => i).filter((i) => !locked.has(i) && lines[i].trim())
  if (used.length && used.every((i) => lines[i].includes('\t')))
    return locked.size ? { kind: 'code' } : undefined
  unwrap(lines, used)
  let from = -1,
    separator: Divider | undefined
  let marked = false
  for (const [n, i] of used.entries()) {
    if (!n) continue
    const sep = rule(lines[i])
    if (!sep && from === -1 && /[-－—–─━]/u.test(lines[i])) {
      const divider = lines[i].includes('|') ? '|' : '｜'
      if (
        framed(lines[i], divider) &&
        parts(lines[used[n - 1]], divider).length >= 2 &&
        (ruleChars.test(lines[i]) || parts(lines[i], divider).filter(marker).length >= 2)
      )
        return problem(unequal)
    }
    if (!sep) continue
    const head = lines[used[n - 1]]
    const values = columns(head, sep)
    if (!head.includes(values)) continue
    if (from !== -1) return problem(many)
    if (parts(lines[i], sep).length !== parts(head, values).length) return problem(unequal)
    from = n - 1
    separator = values
    marked = true
  }
  // Some tools omit the rule altogether. Require both outer pipes on
  // every row, a non-numeric header and two measurements in one column.
  if (!separator) {
    const start = used.findIndex((i) => framed(lines[i], '|'))
    if (start !== -1 && start + 2 < used.length) {
      const head = parts(lines[used[start]], '|')
      const numeric = /^[+−-]?\d+(?:[.,]\d+)*[%％]?$/u
      const samples = [start + 1, start + 2].map((n) => parts(lines[used[n]], '|'))
      if (
        head.length > 1 &&
        head.length <= 60 &&
        !head.some((v) => numeric.test(v)) &&
        [start + 1, start + 2].every((n) => framed(lines[used[n]], '|')) &&
        head.some((h, c) => c > 0 && h && samples.every((row) => numeric.test(row[c] ?? '')))
      ) {
        separator = '|'
        from = start
      }
    }
    if (!separator) return locked.size ? { kind: 'code' } : undefined
  }
  if (locked.size) return problem('同页还有代码片段，请将表格与代码分开排版。')
  const start = used[from]
  const header = parts(lines[start], separator)
  if (header.length < 2 || !header.some(Boolean)) return problem(missing)
  const rows: string[][] = []
  let next = from + (marked ? 2 : 1)
  for (; next < used.length; next++) {
    const line = lines[used[next]]
    if (!line.includes(separator) || caption.test(line.trim())) break
    // A bare "A | B" after a block of fully framed records may be prose.
    // Do not guess an extra record. A single outer pipe still identifies a row.
    const trim = line.trim()
    if (
      rows.length &&
      !trim.startsWith(separator) &&
      !trim.endsWith(separator) &&
      framed(lines[used[next - 1]], separator)
    )
      return problem(many)
    if (!marked && !framed(line, separator)) break
    const row = parts(line, separator)
    if (row.length !== header.length || !row.some(Boolean)) return problem(unequal)
    rows.push(row)
  }
  if (!rows.length) return problem(missing)
  if (header.length > 60 || rows.length > 1500) return problem('表格超过 60 列或 1,500 行。')

  const context = [...used.slice(0, from), ...used.slice(next)].map((i) => lines[i].trim())
  const delimiter = separator
  if (context.some((row) => row.includes(delimiter) && !caption.test(row))) return problem(many)
  const to = used[next - 1] + 1
  return {
    kind: 'table',
    from: start,
    to,
    raw: source.slice(start, to).join('\n'),
    context,
    grid: { header, rows },
  }
}

export function recoverable(s: Partial<Slide>) {
  return !s.image && (!s.layout || ['bullets', 'steps', 'metrics', 'compare', 'table'].includes(s.layout))
}
export function captions(s: Partial<Slide>, table: Table) {
  const lines = [s.subtitle]
  let source = s.source
  for (const raw of table.context) {
    const line = plainLine(raw)
    const credit = line.match(/^(?:(?:数据|资料)?来源|source)\s*[：:]\s*(.+)$/iu)
    if (credit && !source) source = credit[1].trim()
    else lines.push(line)
  }
  return { subtitle: lines.filter(Boolean).join('\n') || undefined, source }
}

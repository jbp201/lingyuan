import type { Paper } from '../../studio/model'
import { citationTokens } from '../../studio/research/citations'
import { typeset } from '../../studio/documents/typesetting'
import {
  closesFence,
  continuesTable,
  fenceAt,
  pictureLine,
  tableAt,
  tableCaption,
} from '../../studio/documents/thesis/plan'
import { splitTableRow } from '../../studio/sheets/delimited'
import { isFigure } from '../../studio/media'

export type Place = { from: number; to: number; line: number }
export type Family = 'cite' | 'picture' | 'note' | 'table'
export type Mark = Place & { kind: Family; key: string; label: string }
export type DocumentCopy = { text: string; paper?: Paper }
export type Indexed = ReturnType<typeof indexPaper>

/** Original UTF-16 offsets, independent of the Markdown preview and of
 * any LF folding performed by the reader or textarea. */
export function indexPaper(input: DocumentCopy) {
  const { text, paper } = input
  const starts = [0]
  for (const eol of text.matchAll(/\r\n?|\n/g)) starts.push(eol.index! + eol[0].length)
  function lineAt(at: number) {
    let lo = 0,
      hi = starts.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (starts[mid] <= at) lo = mid
      else hi = mid
    }
    return lo + 1
  }
  const place = (from: number, to: number): Place => ({ from, to, line: lineAt(from) })
  const marks: Mark[] = []
  const refs = new Map<string, Mark>()
  const pictures = new Map<string, Mark>()
  function add(kind: Family, key: string, label: string, from: number, to: number) {
    const value = { kind, key, label, ...place(from, to) }
    marks.push(value)
    if (kind === 'cite' && !refs.has(key)) refs.set(key, value)
    if (kind === 'picture' && !pictures.has(key)) pictures.set(key, value)
  }
  if (text.includes('[@'))
    for (const token of text.matchAll(citationTokens())) {
      if (token[1]) add('cite', token[1], token[0], token.index!, token.index! + token[0].length)
    }

  const parsed = typeset(text)
  const rows = parsed.text.split('\n')
  const raw = text.split(/\r\n?|\n/u)
  const rawEnd = (n: number) => starts[n - 1] + raw[n - 1].length
  let fence = '',
    lastTable = -1
  for (const [i, row] of rows.entries()) {
    if (fence) {
      if (closesFence(row, fence)) fence = ''
      continue
    }
    fence = fenceAt(row)
    if (fence) continue
    const n = parsed.sourceLines[i]
    const from = starts[n - 1]
    if (from === undefined) continue
    const picture = pictureLine(row)
    if (picture) add('picture', picture[2], pictureLine(raw[n - 1])?.[1] || picture[2], from, rawEnd(n))

    if (i > lastTable && tableAt(row, rows[i + 1])) {
      let tail = i + 1
      while (continuesTable(rows[tail + 1])) tail++
      lastTable = tail
      const prior = rows[i - 1]?.trim() ? i - 1 : i - 2
      const caption = tableCaption(rows[prior] ?? '')
      const position = caption ? starts[parsed.sourceLines[prior] - 1] : from
      const cols = splitTableRow(row).length
      const desc =
        (caption ? raw[parsed.sourceLines[prior] - 1].replace(/^\s*表题[：:]\s*/, '') + ' · ' : '') +
        (tail - i - 1) +
        ' 行数据，' +
        cols +
        ' 列'
      add('table', String(n), desc, position, rawEnd(parsed.sourceLines[tail]))
    }

    // Resolve note calls with the same parser as Word. Code samples,
    // escaped calls and unmatched labels cannot invent a live footnote.
    if (parsed.calls.size) {
      const visible = new Set<string>()
      for (const part of parsed.split(row)) {
        const call = parsed.calls.get(part)
        if (call) visible.add(call.key)
      }

      if (visible.size) {
        for (const call of raw[n - 1].matchAll(/`+[^`]+`+|(?<!\\)\[\^([^\]\s]{1,80})\]/gu)) {
          if (!call[1] || !visible.has(call[1])) continue
          const at = from + call.index!
          add('note', call[1], call[0], at, at + call[0].length)
        }
      }
    }
    const definition = raw[n - 1].match(/^ {0,3}\[\^([^\s\]]{1,80})\]:/u)
    if (definition && parsed.notes.has(definition[1])) {
      let line = n
      while (line < raw.length && /^( {2,}|\t)\S/u.test(raw[line])) line++
      add('note', definition[1], '脚注定义 [^' + definition[1] + ']', from, rawEnd(line))
    }
  }
  marks.sort((a, b) => a.from - b.from)
  let max = 0
  const ends = marks.map((m) => (max = Math.max(max, m.to)))
  function overlap(range: Place) {
    if (range.to === range.from) return []
    let lo = 0,
      hi = marks.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (ends[mid] <= range.from) lo = mid + 1
      else hi = mid
    }
    const out: Mark[] = []
    for (let i = lo; i < marks.length && marks[i].from < range.to; i++)
      if (marks[i].to > range.from) out.push(marks[i])
    return out
  }
  function image(key: string) {
    const file = paper?.figures?.[key]
    return isFigure(file) ? file : undefined
  }
  return { text, paper, place, overlap, refs, pictures, image }
}

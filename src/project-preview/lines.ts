import type { Lines } from '../materials/mentions/project'

export type Span = { from: number; to: number }
export type Area = Span & { lines: Lines; column: number; endColumn: number }
export type Slice = Span & { first: number; last: number; fragment: boolean }
const step = 256
const maxDisplay = 88_000
const blockLines = 1500
const breakable = (text: string, at: number) => (/[\uD800-\uDBFF]/u.test(text[at - 1]) ? at - 1 : at)

/** The input is the normalized LF text used by the workspace and editor.
 * Keep only sparse offsets and render a bounded viewport even for generated
 * files with millions of short lines or a single long line. */
export function lineMap(text: string) {
  const blocks: Slice[] = []
  const starts = [0]
  let count = 0,
    begin = 0
  do {
    const eol = text.indexOf('\n', begin)
    const end = eol < 0 ? text.length : eol
    if (count && count % step === 0) starts.push(begin)
    count++
    const previous = blocks.at(-1)
    if (end - begin > maxDisplay) {
      let from = begin
      while (from < end) {
        const to = from + maxDisplay >= end ? end : breakable(text, from + maxDisplay)
        blocks.push({ from, to, first: count, last: count, fragment: true })
        from = to
      }
    } else if (
      !previous ||
      previous.fragment ||
      end - previous.from > maxDisplay ||
      count - previous.first >= blockLines
    )
      blocks.push({ from: begin, to: end, first: count, last: count, fragment: false })
    else {
      previous.to = end
      previous.last = count
    }
    begin = end + 1
  } while (begin < text.length)

  function startOf(line: number) {
    if (!Number.isInteger(line) || line < 1 || line > count)
      throw Error('行号应在 1 到 ' + count + ' 之间。')
    const group = Math.floor((line - 1) / step)
    let pos = starts[group]
    for (let n = group * step + 1; n < line; n++) pos = text.indexOf('\n', pos) + 1
    return pos
  }
  function lineOf(target: number) {
    const offset = Math.max(0, Math.min(text.length, target))
    let left = 0,
      right = starts.length
    while (left + 1 < right) {
      const n = (left + right) >> 1
      if (starts[n] <= offset) left = n
      else right = n
    }
    let row = left * step + 1,
      at = starts[left]
    while (row < count) {
      const next = text.indexOf('\n', at)
      if (next < 0 || next >= offset) break
      at = next + 1
      row++
    }
    return { row, column: offset - at + 1 }
  }
  const pageOf = (position: number) => {
    let a = 0,
      b = blocks.length
    while (a + 1 < b) {
      const m = (a + b) >> 1
      if (blocks[m].from <= position) a = m
      else b = m
    }
    return a
  }
  function range(from: number, to = from): Area {
    if (!Number.isInteger(to) || from > to) throw Error('结束行不能小于起始行。')
    const start = startOf(from),
      last = startOf(to)
    const edge = text.indexOf('\n', last)
    const end = edge < 0 ? text.length : edge
    return { from: start, to: end, lines: { from, to }, column: 1, endColumn: end - last + 1 }
  }
  function area(from: number, to: number): Area {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > text.length)
      throw Error('选区已失效，请重新选择。')
    const a = lineOf(from),
      b = lineOf(to)
    return {
      from,
      to,
      lines: { from: a.row, to: b.column === 1 && b.row > a.row ? b.row - 1 : b.row },
      column: a.column,
      endColumn: b.column,
    }
  }
  return { count, blocks, text, startOf, lineOf, pageOf, area, range }
}
export type LineMap = ReturnType<typeof lineMap>
export const numbered = (lines: Lines) => 'L' + lines.from + (lines.from === lines.to ? '' : '–' + lines.to)

export function parseLocation(value: string): Lines | undefined {
  const m = /^L?([1-9]\d{0,7})(?:\s*[-－—–~至:]\s*L?([1-9]\d{0,7}))?$/iu.exec(
    value.normalize('NFKC').trim(),
  )
  if (!m) return
  const from = Number(m[1]),
    to = Number(m[2] ?? m[1])
  if (to < from) return
  return { from, to }
}

export type HitList = {
  count: number
  index: number
  at: (i: number) => Span
  within: (slice: Slice) => Span[]
}
const literal = (s: string, exact: boolean) =>
  new RegExp(s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), exact ? 'gu' : 'giu')
/** Literal matches only. Sparse checkpoints avoid retaining one object
 * per hit for repeated characters. Case-insensitive Unicode stays aligned
 * with the UTF-16 offsets of the original, not a lowercased copy. */
export async function searchText(
  text: string,
  term: string,
  exact: boolean,
  near: number,
  signal: AbortSignal,
): Promise<HitList> {
  signal.throwIfAborted()
  if (!term || term.length > 300) throw Error('请输入 1 至 300 个查找字符。')
  const pattern = literal(term, exact)
  const offsets: number[] = []
  let count = 0,
    index = -1,
    start = performance.now()
  for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
    if (index < 0 && hit.index >= near) index = count
    if (count++ % step === 0) {
      offsets.push(hit.index)
      if (performance.now() - start > 12) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
        start = performance.now()
      }
    }
  }
  function at(i: number) {
    if (!Number.isInteger(i) || i < 0 || i >= count) throw Error('已经没有符合的结果。')
    const group = Math.floor(i / step)
    const p = literal(term, exact)
    p.lastIndex = offsets[group]
    for (let n = group * step; n < i; n++) p.exec(text)
    const hit = p.exec(text)!
    return { from: hit.index, to: p.lastIndex }
  }
  function within(slice: Slice) {
    const found: Span[] = []
    if (!count) return found
    let group = offsets.length - 1
    while (group > 0 && offsets[group] > slice.from) group--
    const p = literal(term, exact)
    p.lastIndex = offsets[group]
    for (let m = p.exec(text); m && m.index < slice.to; m = p.exec(text)) {
      if (m.index >= slice.from && p.lastIndex <= slice.to)
        found.push({ from: m.index - slice.from, to: p.lastIndex - slice.from })
      if (found.length >= 1000) break
    }
    return found
  }
  return { count, index: Math.max(0, index), at, within }
}

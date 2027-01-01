import type { ToolArgs } from '../engine'
import type { FileSnapshot } from './contracts'
import { normalized } from './files'

type Span = { from: number; to: number }
export type Observation = { file: FileSnapshot; spans: Span[] }

function lineStart(text: string, line: number) {
  if (!Number.isSafeInteger(line) || line < 1) return -1
  let start = 0
  for (let n = 1; n < line; n++) {
    const br = text.indexOf('\n', start)
    if (br === -1) return -1
    start = br + 1
  }
  return start
}
function nextLineEnd(text: string, from: number) {
  const br = text.indexOf('\n', from)
  return br < 0 ? text.length : br
}
function splitPair(text: string, i: number) {
  return (
    i > 0 && i < text.length && /[\uD800-\uDBFF]/u.test(text[i - 1]) && /[\uDC00-\uDFFF]/u.test(text[i])
  )
}
function record(file: FileSnapshot, span: Span, prior?: Observation): Observation {
  const observed: Span[] = []
  const spans = prior?.file.version === file.version ? [...prior.spans, span] : [span]
  for (const next of spans.sort((a, b) => a.from - b.from)) {
    const tail = observed.at(-1)
    if (tail && tail.to >= next.from) tail.to = Math.max(tail.to, next.to)
    else observed.push({ ...next })
  }
  return { file, spans: observed }
}
export const completeRead = (r: Observation) =>
  r.spans[0]?.from === 0 && r.spans[0].to >= r.file.text.length

/** Replacing a small snippet doesn't make the rest of the file visible. */
export function afterWrite(file: FileSnapshot, previous?: Observation): Observation {
  return { file, spans: !previous || completeRead(previous) ? [{ from: 0, to: file.text.length }] : [] }
}

export function readPage(file: FileSnapshot, args: ToolArgs, budget: number, prior?: Observation) {
  const { text, path } = file
  const start = Number(args.startLine ?? 1)
  const column = Number(args.startColumn ?? 1)
  const first = lineStart(text, start)
  if (first < 0 || !Number.isSafeInteger(column) || column < 1)
    throw Error('行或列超出文件范围。行列都从 1 开始。')
  const from = first + column - 1
  if (from > nextLineEnd(text, first) || splitPair(text, from))
    throw Error('起始列超出本行，或位于字符中间。请核对 startColumn。')
  let totalLines = 1
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) totalLines++
  const end = Math.min(totalLines, Number(args.endLine ?? start + 199), start + 399)
  if (!Number.isSafeInteger(end) || start > end)
    throw Error('末行需不小于起始行。当前共 ' + totalLines + ' 行。')
  const last = end === totalLines ? text.length : lineStart(text, end + 1) - 1
  const cap = Math.min(16_000, Math.floor(budget))
  const finish = (raw: number, compact: boolean) => {
    const stop = splitPair(text, raw) ? raw - 1 : raw
    const value = text.slice(from, stop)
    let row = start,
      col = column
    for (let i = 0; i < value.length; i++) {
      if (value.charCodeAt(i) === 10) {
        row++
        col = 1
      } else col++
    }
    const atBreak = stop < text.length && text[stop] === '\n'
    const next =
      stop >= text.length
        ? undefined
        : atBreak
          ? { startLine: row + 1, startColumn: 1 }
          : { startLine: row, startColumn: col }
    const payload = JSON.stringify(
      compact
        ? { text: value, next }
        : {
            path,
            startLine: start,
            ...(column > 1 ? { startColumn: column } : {}),
            endLine: row,
            totalLines,
            text: value,
            next,
          },
    )
    return { payload, to: stop + Number(atBreak) }
  }
  // Budget against the serialized form. Quotes and control characters cost more
  // than their source length. End a page only at a whole UTF-16 character.
  const hi = Math.min(last, from + cap)
  let page = finish(hi, false)
  if (page.payload.length > cap) {
    // Don't let a long path and repeated coordinates crowd out the file.
    const compact = finish(from, false).payload.length > cap / 3
    let lo = from,
      up = hi
    page = finish(hi, compact)
    if (page.payload.length <= cap) lo = hi
    else page = finish(from, compact)
    while (lo < up) {
      const mid = Math.ceil((lo + up) / 2)
      const candidate = finish(mid, compact)
      if (candidate.payload.length <= cap) {
        page = candidate
        lo = mid
      } else up = mid - 1
    }
  }
  if (page.payload.length > cap || (page.to === from && from < last))
    throw Error('本次可用空间太少，请单独调用 read_file。')
  return { payload: page.payload, seen: record(file, { from, to: page.to }, prior) }
}

/** A supplied position narrows repeated literal matches without fuzzy editing. */
export function replaceAt(
  text: string,
  operation: ToolArgs,
  path: string,
  mapped?: (from: number, removed: number, inserted: number) => void,
) {
  if (typeof operation.before !== 'string' || typeof operation.after !== 'string')
    throw Error('局部修改需要 before 与 after 两段文字。')
  const before = normalized(operation.before)
  const after = normalized(operation.after)
  if (!before) throw Error('请提供需要替换的原文。')
  let index = -1
  if (operation.line === undefined) {
    if (operation.column !== undefined) throw Error('请同时指定 line 与 column。')
    index = text.indexOf(before)
    if (index >= 0 && index !== text.lastIndexOf(before))
      throw Error(path + ' 中有重复片段，请指定 line 或补充上下文。')
  } else {
    const first = lineStart(text, Number(operation.line))
    if (first < 0) throw Error('指定行已不存在，请重新读取 ' + path + '。')
    const end = nextLineEnd(text, first)
    if (operation.column !== undefined) {
      const at = first + Number(operation.column) - 1
      if (
        Number.isSafeInteger(at) &&
        at >= first &&
        at <= end &&
        !splitPair(text, at) &&
        text.startsWith(before, at)
      )
        index = at
    } else {
      index = text.indexOf(before, first)
      if (index > end) index = -1
      if (index >= 0) {
        const other = text.indexOf(before, index + 1)
        if (other >= 0 && other <= end)
          throw Error(path + ' 这一行中仍有重复片段，请补充 column 或更多上下文。')
      }
    }
  }
  if (index < 0) throw Error('指定位置未找到 ' + path + ' 中的原文，请重新读取。')
  mapped?.(index, before.length, after.length)
  return text.slice(0, index) + after + text.slice(index + before.length)
}

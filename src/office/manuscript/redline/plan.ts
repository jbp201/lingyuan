import { diffArrays } from 'diff'
import type { Comparison } from '../proof'

export type Kind = 'same' | 'ins' | 'del'
export type Piece = { kind: Kind; text: string }
export type Counts = { inserted: number; deleted: number; addedBreaks: number; removedBreaks: number }
export type Draft = { pieces: Piece[]; counts: Counts }
export type Pair = { old: string; current: string; ranges: [number, number, number, number][] }

// Only these two body strings and the checked offsets may cross the export
// boundary. The indexed papers also contain private assets and annotations.
export function bodies(comparison: Comparison): Pair {
  const ranges: Pair['ranges'] = []
  for (const row of comparison.rows)
    if (!row.fields) ranges.push([row.before.from, row.before.to, row.after.from, row.after.to])
  return { old: comparison.a.text, current: comparison.b.text, ranges }
}
export const folded = (text: string) => text.replace(/\r\n?/g, '\n')
export const author = '灵元正文对照'
export const invalid = () => Error('未能逐字核对旧稿和现稿。没有保存文件，请重新载入两份文稿后再试。')
const tooLarge = () =>
  Error('本次正文的段落或修订过多。未生成文件，请把两版各自相同的章节单独保存后再对照。')

const grapheme =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined
function* units(text: string) {
  if (grapheme && text.length <= 8192) {
    for (const piece of grapheme.segment(text)) yield piece.segment
  } else {
    // Avoid building a large ICU segment iterator for pasted blocks.
    for (const m of text.matchAll(
      /\p{Regional_Indicator}{2}|[\s\S](?:[\p{M}\p{Emoji_Modifier}]|\u200d[\s\S])*/gu,
    ))
      yield m[0]
  }
}

function* tokens(text: string) {
  // Keep a short reference, note, literal, equation or measurement as a
  // unit. Use graphemes in the remaining prose, including Chinese and emoji.
  const special =
    /!\[[^\]\n]{0,180}\]\([^)\n]{1,260}\)|\[[\^@][^\]\n]{1,260}\]|`[^`\n]{1,200}`|\$[^$\n]{1,260}\$|[a-zA-Z_][a-zA-Z_0-9\p{M}]*|\d+(?:[.,]\d+)*(?:[eE][+-]?\d+)?[%‰]?|[ \u00a0]+/gu
  let start = 0
  for (const match of text.matchAll(special)) {
    const at = match.index!
    if (at > start) yield* units(text.slice(start, at))
    yield match[0]
    start = at + match[0].length
  }
  if (start < text.length) yield* units(text.slice(start))
}

type Add = (kind: Kind, text: string) => void
function refine(a: string, b: string, add: Add, fine: boolean) {
  if (a === b) {
    add('same', a)
    return
  }
  // Even a manuscript with one very long line may have just one change.
  // Leave enough shared context for a whole marker and keep surrogate pairs
  // together. Do not allocate a character diff over the entire manuscript.
  if (a && b && a.length + b.length > 8192) {
    const n = Math.min(a.length, b.length)
    let left = 0,
      right = 0
    while (left < n && a[left] === b[left]) left++
    while (left + right < n && a[a.length - right - 1] === b[b.length - right - 1]) right++
    left = Math.max(0, left - 512)
    right = Math.max(0, right - 512)
    if (left && /[\udc00-\udfff]/.test(a[left])) left--
    if (right && /[\udc00-\udfff]/.test(a[a.length - right])) right--
    if (left || right) {
      add('same', a.slice(0, left))
      refine(a.slice(left, a.length - right), b.slice(left, b.length - right), add, fine)
      add('same', a.slice(a.length - right))
      return
    }
  }
  // A shared paragraph boundary must not become two separate revisions
  // just because an entire sentence had to be replaced.
  const suffix = a.endsWith('\n') && b.endsWith('\n')
  if (suffix) {
    a = a.slice(0, -1)
    b = b.slice(0, -1)
  }
  const edits =
    a && b && fine && a.length + b.length <= 8192
      ? diffArrays([...tokens(a)], [...tokens(b)], { maxEditLength: 160, timeout: 18 })
      : undefined
  if (!edits) {
    add('del', a)
    add('ins', b)
  } else if (edits.length > 25) {
    // Avoid a dense cluster of one-character changes on a rewritten line.
    const first = edits[0],
      last = edits[edits.length - 1]
    const head = first.added || first.removed ? '' : first.value.join('')
    const tail = last.added || last.removed ? '' : last.value.join('')
    add('same', head)
    add('del', a.slice(head.length, a.length - tail.length))
    add('ins', b.slice(head.length, b.length - tail.length))
    add('same', tail)
  } else {
    for (const edit of edits) add(edit.added ? 'ins' : edit.removed ? 'del' : 'same', edit.value.join(''))
  }
  if (suffix) add('same', '\n')
}

function checkText(text: string) {
  if (text.length > 400_000) throw tooLarge()
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Cs}]/u.test(text))
    throw Error('正文含 Word XML 无法完整保存的字符。请清理异常控制符后再对照，原稿未改动。')
}

// A newline is an actual paragraph mark. Its preceding paragraph carries
// the insertion/deletion. The last mandatory mark has no revision.
export function plan(pair: Pair): Draft {
  checkText(pair.old)
  checkText(pair.current)
  if (!pair.ranges.length || folded(pair.old) === folded(pair.current))
    throw Error('两份正文相同，没有可导出的文字修订。')
  const pieces: Piece[] = []
  const counts: Counts = { inserted: 0, deleted: 0, addedBreaks: 0, removedBreaks: 0 }
  let paragraphs = 1,
    revisions = 0
  function put(kind: Kind, text: string) {
    if (!text) return
    const mark = text === '\n'
    if (mark) paragraphs++
    if (kind !== 'same') {
      revisions++
      if (kind === 'ins') mark ? counts.addedBreaks++ : counts.inserted++
      else mark ? counts.removedBreaks++ : counts.deleted++
    }
    if (paragraphs > 12_000 || revisions > 12_000 || pieces.length >= 30_000) throw tooLarge()
    pieces.push({ kind, text })
  }
  function span(kind: Kind, text: string) {
    if (!text) return
    if (kind === 'same') {
      put(kind, text)
      return
    }
    // One revision per sentence or short phrase. Never split UTF-16 pairs.
    let segment = ''
    function append(unit: string) {
      if (
        segment &&
        (segment.length + unit.length > 180 ||
          (segment.length >= 96 && /[\s，、,:：]$/u.test(segment)) ||
          (/[.!?]$/u.test(segment) && /^\s/u.test(unit)))
      ) {
        put(kind, segment)
        segment = ''
      }
      segment += unit
      if (/[。；！？]$/u.test(unit)) {
        put(kind, segment)
        segment = ''
      }
    }
    for (const token of tokens(text)) {
      if (token.length > 180 && !/^(?:!\[|\[|[$\x60])/u.test(token)) {
        for (const unit of units(token)) append(unit)
      } else append(token)
    }
    put(kind, segment)
  }
  const add: Add = (kind, value) => {
    let at = 0
    for (const token of value.matchAll(/[\n\t]/g)) {
      span(kind, value.slice(at, token.index))
      put(kind, token[0])
      at = token.index! + 1
    }
    span(kind, value.slice(at))
  }
  let a = 0,
    b = 0
  function unchanged(endA: number, endB: number) {
    const common = folded(pair.old.slice(a, endA))
    if (common !== folded(pair.current.slice(b, endB))) throw invalid()
    add('same', common)
  }
  const until = performance.now() + 800
  for (const [fromA, toA, fromB, toB] of pair.ranges) {
    if (
      ![fromA, toA, fromB, toB].every(Number.isSafeInteger) ||
      fromA < a ||
      toA < fromA ||
      toA > pair.old.length ||
      fromB < b ||
      toB < fromB ||
      toB > pair.current.length
    )
      throw invalid()
    unchanged(fromA, fromB)
    refine(
      folded(pair.old.slice(fromA, toA)),
      folded(pair.current.slice(fromB, toB)),
      add,
      performance.now() < until,
    )
    a = toA
    b = toB
  }
  unchanged(pair.old.length, pair.current.length)
  if (!revisions) throw invalid()
  alignParagraphs(pieces)
  return { pieces, counts }
}

// When two nearby line breaks are interchangeable, keep the revision on
// the changed paragraph. Both complete readings are still verified later.
function alignParagraphs(pieces: Piece[]) {
  for (let start = 0; start < pieces.length;) {
    const part = pieces[start]
    if (part.kind === 'same') {
      start++
      continue
    }
    const kind = part.kind
    let end = start + 1
    while (end < pieces.length && pieces[end].kind === kind) end++
    const boundary = pieces[end],
      next = pieces[end + 1]
    const resume = boundary?.kind === 'same' ? end + 1 : end
    if (boundary?.kind === 'same' && boundary.text === '\n' && pieces[end - 1].text !== '\n') {
      if (part.text === '\n') {
        part.kind = 'same'
        boundary.kind = kind
      } else if ((!start || pieces[start - 1].text === '\n') && next?.kind === kind && next.text === '\n') {
        boundary.kind = kind
        next.kind = 'same'
      }
    }
    start = resume
  }
}

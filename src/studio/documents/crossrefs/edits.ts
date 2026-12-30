import type { Paper } from '../../model'
import { anchorAt, anchored } from '../review/notes'
import type { Line, Report, Target } from './audit'
import type { Span } from './numbers'

export interface Change extends Span {
  row: Line
  target: Target
  before: string
  after: string
  digits: string
  replacement: string
}

export function changeFor(row: Line, target: Target): Change | undefined {
  const token =
    row.type === 'reference'
      ? row.value
      : row.type === 'object' && row.value === target
        ? target.source
        : undefined
  const number = target.printed
  if (!token || !number || target.repeated || token.kind !== number.kind || token.digits === number.digits)
    return
  return {
    row,
    target,
    at: token.end - token.digits.length,
    end: token.end,
    line: token.line,
    before: token.raw,
    after: token.raw.slice(0, -token.digits.length) + number.digits,
    digits: token.digits,
    replacement: number.digits,
  }
}
export function tracked(paper: Paper, change: Pick<Span, 'at' | 'end'>) {
  return paper.review?.threads.some(
    ({ anchor }) =>
      !anchor.detached && anchor.start < change.end && anchor.start + anchor.quote.length > change.at,
  )
}

// Every offset is relative to one immutable manuscript. No cascading replace
// (e.g. a change from figure 1 to 2 must not take part in a 2-to-3 change).
function compose(text: string, edits: Change[]) {
  const pieces: string[] = []
  const positions = new Map<number, number>()
  let cursor = 0,
    delta = 0
  for (const edit of edits) {
    if (edit.at < cursor || text.slice(edit.end - edit.before.length, edit.end) !== edit.before)
      throw Error('原句与核对时不同。已取消本次修改，请重新核对。')
    pieces.push(text.slice(cursor, edit.at), edit.replacement)
    positions.set(edit.at, edit.end - edit.before.length + delta)
    delta += edit.replacement.length - edit.digits.length
    cursor = edit.end
  }
  return { text: pieces.join('') + text.slice(cursor), positions }
}

// Preview the final sentence when several references in it change together.
export function excerpts(text: string, edits: Change[]) {
  const final = compose(text, edits)
  const preview = new Map<number, { left: string; raw: string; right: string }>()
  for (const edit of edits) {
    const at = final.positions.get(edit.at)!
    const end = at + edit.after.length
    const before = final.text
      .slice(Math.max(0, at - 43), at)
      .split('\n')
      .at(-1)!
    const after = final.text.slice(end, end + 53).split(/\r?\n/)[0]
    preview.set(edit.at, {
      left: before.length > 42 ? '…' + before.slice(-42) : before,
      raw: edit.after,
      right: after.length > 52 ? after.slice(0, 52) + '…' : after,
    })
  }
  return preview
}

export function linkedCaptions(paper: Paper, report: Report, choices: Map<number, Change>) {
  const linked = new Set(
    [...choices.values()].filter((c) => c.row.type === 'reference').map((c) => c.target),
  )
  const offered: Change[] = []
  for (const row of report.lines) {
    if (row.type !== 'object' || !linked.has(row.value) || choices.has(row.value.at)) continue
    const edit = changeFor(row, row.value)
    if (edit && !tracked(paper, edit)) offered.push(edit)
  }
  return offered
}

export function revise(paper: Paper, report: Report, selected: Change[]) {
  const rows = new Set(report.lines),
    targets = new Set(report.entries)
  const edits = selected
    .map(({ row, target }) => {
      const edit = changeFor(row, target)
      if (!edit || !rows.has(row) || !targets.has(target) || tracked(paper, edit))
        throw Error('所选题注或批注位置发生变化。请重新核对后再修改。')
      return edit
    })
    .sort((a, b) => a.at - b.at)
  if (!edits.length) throw Error('请先选择要修改的引用。')
  const { text } = compose(paper.text, edits)
  const { review } = paper
  const next: Paper = { ...paper, text }
  if (review?.threads.length) {
    // Rebase unchanged quotes by the known edits, including intact comments
    // between replacements and identical phrases elsewhere in the manuscript.
    const threads = review.threads.map((thread) => {
      const a = thread.anchor
      if (!anchored(paper.text, a)) return thread
      let start = a.start
      for (const e of edits) {
        if (e.end > a.start) break
        start += e.replacement.length - e.digits.length
      }
      if (text.slice(start, start + a.quote.length) !== a.quote)
        throw Error('修改会影响批注锚点，请先在「审阅」中核对批注。')
      return { ...thread, anchor: anchorAt(text, start, a.quote.length) }
    })
    next.review = { ...review, threads }
  }
  const first = edits[0]
  return { next, at: first.end - first.before.length, length: first.after.length }
}

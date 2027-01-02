import { compareRevision, lineCount } from '../code/timeline'
import { validateText } from '../code/files'

type Side = 'mine' | 'saved'
type Part = { from: number; to: number; line: number }
type Edit = Part & { side: Side; value: string }
export type Conflict = Part & { mine: string; saved: string; original: string }
type Piece = string | { conflict: number }
export type DraftComparison = {
  pieces: Piece[]
  conflicts: Conflict[]
  mine: number
  saved: number
  shared: number
  focus?: number
}

const tooLarge = () => Error('改动太多，无法逐处核对。请返回比较版本，先复制草稿。')

/** Both diffs use the same LF-normalized base. Never search for context
 * in the opposite version or use the line numbers from a rendered diff. */
export function compareDrafts(base: string, mine: string, saved: string): DraftComparison {
  if (Math.max(base.length, mine.length, saved.length) > 500_000) throw tooLarge()
  const changes: Edit[] = []
  for (const side of ['mine', 'saved'] as const) {
    const revision = side === 'mine' ? mine : saved
    const comparison = compareRevision(base, revision)
    if (comparison.whole) throw tooLarge()
    for (const { before, after } of comparison.blocks) {
      // A diff joins consecutive replacements. If the line counts match,
      // only the common lines should require a choice. Don't guess how to
      // align a larger rewrite with inserted or deleted lines.
      if (before.count > 1 && before.count === after.count && before.count <= 200) {
        let from = before.from,
          start = after.from
        for (let i = 0; i < before.count; i++) {
          const last = i === before.count - 1
          const to = last ? before.to : base.indexOf('\n', from) + 1
          const end = last ? after.to : revision.indexOf('\n', start) + 1
          if (to <= from || end <= start || to > before.to || end > after.to) throw tooLarge()
          changes.push({ side, from, to, line: before.line + i, value: revision.slice(start, end) })
          from = to
          start = end
        }
      } else {
        changes.push({
          side,
          from: before.from,
          to: before.to,
          line: before.line,
          value: revision.slice(after.from, after.to),
        })
      }
    }
  }
  if (changes.length > 600) throw tooLarge()
  changes.sort((a, b) => a.from - b.from || a.to - b.to)
  const result: DraftComparison = { pieces: [], conflicts: [], mine: 0, saved: 0, shared: 0 }
  const { pieces, conflicts } = result
  let cursor = 0
  for (let i = 0; i < changes.length;) {
    const start = i
    const { from, line } = changes[i]
    let { to } = changes[i++]
    // Insertions sharing a boundary (also a deletion, or a change of final
    // newline) have no safe implicit order. Adjacent full lines are independent.
    let insertion = from === to
    while (i < changes.length) {
      const next = changes[i]
      if (next.from > to || (next.from === to && !insertion && next.from < next.to)) break
      if (next.to > to) {
        to = next.to
        insertion = false
      } else if (next.from === to) insertion = true
      i++
    }
    const original = base.slice(from, to)
    const render = (side: Side) => {
      let at = from
      const parts: string[] = []
      for (let j = start; j < i; j++) {
        if (changes[j].side !== side) continue
        const change = changes[j]
        parts.push(base.slice(at, change.from), change.value)
        at = change.to
      }
      parts.push(base.slice(at, to))
      return parts.join('')
    }
    const local = render('mine')
    const disk = render('saved')
    pieces.push(base.slice(cursor, from))
    if (local === disk) {
      pieces.push(local)
      result.shared++
    } else if (disk === original) {
      result.focus ??= pieces.length
      pieces.push(local)
      result.mine++
    } else if (local === original) {
      pieces.push(disk)
      result.saved++
    } else {
      if (conflicts.length >= 80 || Math.max(local.length, disk.length, original.length) > 32_000)
        throw tooLarge()
      pieces.push({ conflict: conflicts.length })
      conflicts.push({ from, to, line, original, mine: local, saved: disk })
    }
    cursor = to
  }
  pieces.push(base.slice(cursor))
  return result
}

export type Choice = Side | { text: string }

export function resolveDraft(plan: DraftComparison, choices: ReadonlyMap<number, Choice>) {
  const parts: string[] = []
  let line = 1
  for (const [position, piece] of plan.pieces.entries()) {
    if (typeof piece === 'string') {
      if (!plan.conflicts.length && position === plan.focus) line = lineCount(parts.join('')) + 1
      parts.push(piece)
      continue
    }
    const selected = choices.get(piece.conflict)
    if (!selected) throw Error('请逐处选好要保留的内容。')
    if (typeof selected === 'object' && selected.text.length > 32_000)
      throw Error('第 ' + (piece.conflict + 1) + ' 处超过 32,000 字符，请返回缩短。')
    if (!piece.conflict) line = lineCount(parts.join('')) + 1
    parts.push(typeof selected === 'string' ? plan.conflicts[piece.conflict][selected] : selected.text)
  }
  const text = parts.join('')
  validateText(text)
  return { text, line }
}

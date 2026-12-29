import { diffLines } from 'diff'
import { relativeName, validateText } from './files'
import type { DraftFile, TextEdit } from './draft-edits'

/** Offsets are UTF-16 half-open intervals, in the same LF text as the editor. */
export type Region = { from: number; to: number; line: number; count: number }
export type RestoreBlock = { id: number; before: Region; after: Region }
export type Comparison = {
  current: string | null
  source: string
  blocks: RestoreBlock[]
  whole: boolean
}
export type RestorePlan = { change: DraftFile; preview: Comparison }

const empty = (at: number, line: number): Region => ({ from: at, to: at, line, count: 0 })
export function lineCount(text: string) {
  let count = text && !text.endsWith('\n') ? 1 : 0
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) count++
  return count
}

export function compareRevision(current: string | null, source: string): Comparison {
  const before = current ?? ''
  validateText(source)
  validateText(before)
  if (current === source) return { current, source, blocks: [], whole: false }
  const originalLines = lineCount(before),
    incomingLines = lineCount(source)
  const single = (whole: boolean): Comparison => ({
    current,
    source,
    whole,
    blocks: [
      {
        id: 0,
        before: { from: 0, to: before.length, line: 1, count: originalLines },
        after: { from: 0, to: source.length, line: 1, count: incomingLines },
      },
    ],
  })
  // An absent file and an existing empty file are distinct states.
  if (!before || !source) return single(false)
  if (originalLines > 80_000 || incomingLines > 80_000) return single(true)
  const changes = diffLines(before, source, { timeout: 210, maxEditLength: 4800 })
  // Never guess or apply a truncated patch. A deliberately marked whole-file
  // fallback needs an additional confirmation in the review dialog.
  if (!changes) return single(true)
  const blocks: RestoreBlock[] = []
  let from = 0,
    into = 0,
    oldLine = 1,
    newLine = 1
  let block: RestoreBlock | undefined
  for (const part of changes) {
    const size = part.value.length
    if (!part.added && !before.startsWith(part.value, from)) return single(true)
    if (!part.removed && !source.startsWith(part.value, into)) return single(true)
    if (!part.added && !part.removed) {
      block = undefined
    } else if (!block) {
      block = { id: blocks.length, before: empty(from, oldLine), after: empty(into, newLine) }
      blocks.push(block)
    }
    if (!part.added) {
      from += size
      oldLine += part.count
      if (block) {
        block.before.to = from
        block.before.count += part.count
      }
    }
    if (!part.removed) {
      into += size
      newLine += part.count
      if (block) {
        block.after.to = into
        block.after.count += part.count
      }
    }
  }
  if (!blocks.length || from !== before.length || into !== source.length) return single(true)
  return { current, source, blocks, whole: false }
}

/** Both diffs originate in the live draft. Protect pending insertions and
 * deletions too, including changes that only affect a line boundary. */
export function editedBlocks(changes: Comparison, draft?: Comparison) {
  const edited = new Set<number>()
  if (!draft) return edited
  let index = 0
  for (const block of changes.blocks) {
    const a = block.before
    while (index < draft.blocks.length && draft.blocks[index].before.to < a.from) index++
    for (let j = index; j < draft.blocks.length; j++) {
      const b = draft.blocks[j].before
      if (b.from > a.to) break
      if (a.from === a.to || b.from === b.to || (a.from < b.to && b.from < a.to)) {
        edited.add(block.id)
        break
      }
    }
  }
  return edited
}

/** Compose exact spans against the analyzed draft. Display snippets and
 * historical line numbers are never used as patch input. */
export function planRestore(path: string, diff: Comparison, selected: ReadonlySet<number>): RestorePlan {
  const before = diff.current ?? ''
  const edits: TextEdit[] = []
  const chunks: string[] = []
  const blocks: RestoreBlock[] = []
  let cursor = 0,
    delta = 0,
    lineDelta = 0
  for (const { id, before: old, after } of diff.blocks) {
    if (!selected.has(id)) continue
    if (old.from < cursor || old.to > before.length) throw new Error('片段位置已变化，请重新比较。')
    const insert = diff.source.slice(after.from, after.to)
    chunks.push(before.slice(cursor, old.from), insert)
    edits.push({ from: old.from, to: old.to, insert, offset: 0, length: 0 })
    const from = old.from + delta
    blocks.push({
      id,
      before: old,
      after: { from, to: from + insert.length, line: old.line + lineDelta, count: after.count },
    })
    cursor = old.to
    delta += insert.length - (old.to - old.from)
    lineDelta += after.count - old.count
  }
  if (!edits.length || edits.length !== selected.size) throw new Error('请重新选择要恢复的片段。')
  chunks.push(before.slice(cursor))
  const text = chunks.join('')
  if (selected.size === diff.blocks.length && text !== diff.source)
    throw new Error('无法完整核对历史版本，请刷新后重试。')
  validateText(text)
  return {
    change: { path: relativeName(path), before, text, edits },
    preview: { current: diff.current, source: text, blocks, whole: diff.whole },
  }
}

export function contextRange(text: string, region: Region, padding = 2) {
  let { from, to, line } = region
  for (let n = 0; n < padding && from > 0; n++) {
    from = from > 1 ? text.lastIndexOf('\n', from - 2) + 1 : 0
    line--
  }
  for (let n = 0; n < padding && to < text.length; n++) {
    const end = text.indexOf('\n', to)
    to = end < 0 ? text.length : end + 1
  }
  return { from, to, line }
}

export type TextPage = { from: number; line: number }
/** A narrowly bounded window for both the compact list and full review.
 * Preserves newline markers, blank rows and even individual very long lines. */
export function readWindow(
  text: string,
  region: Region,
  padding = 0,
  cursor?: TextPage,
  maxLines = 4,
  maxChars = 330,
) {
  const range = contextRange(text, region, padding)
  let { from, line } = cursor ?? range
  const rows = []
  let limit = Math.min(range.to, from + Math.max(2, maxChars))
  if (limit < range.to && /[\ud800-\udbff]/.test(text[limit - 1])) limit--
  while (from < limit && rows.length < maxLines) {
    const newline = text.indexOf('\n', from)
    const end = newline < 0 ? text.length : newline
    const stop = Math.min(limit, end)
    rows.push({
      from,
      line,
      text: text.slice(from, stop),
      partial: from > 0 && text[from - 1] !== '\n',
      changed: from >= region.from && from < region.to,
      continues: stop < end,
      noNewline: stop === text.length && end === text.length,
    })
    if (stop < end || newline < 0) {
      from = stop
      break
    }
    from = end + 1
    line++
  }
  const next: TextPage | undefined = from < range.to ? { from, line } : undefined
  return { rows, next }
}

import { diffArrays } from 'diff'
import { budget } from '../../media'
import type { Paper } from '../../model'
import { anchorAt, anchored, reviewOf, saveVersion } from './notes'

export interface Change {
  start: number
  line: number
  before: string
  after: string
}
function segments(text: string) {
  const result: string[] = []
  let start = 0
  for (const stop of text.matchAll(/\r?\n|[。；！？]|[.!?](?=\s|$)/g)) {
    const end = stop.index! + stop[0].length
    result.push(text.slice(start, end))
    start = end
  }
  if (start < text.length) result.push(text.slice(start))
  return result
}

export function compareText(previous: string, candidate: string) {
  if (previous === candidate) return []
  const changes = diffArrays(segments(previous), segments(candidate), {
    timeout: 1200,
    maxEditLength: 3600,
  })
  if (!changes) throw new Error('两个版本差异较大，请粘贴同一章节的修订稿，或先另存版本。')
  const result: Change[] = []
  let offset = 0,
    line = 1
  const advance = (text: string) => {
    offset += text.length
    for (const ch of text) if (ch === '\n') line++
  }
  function add(before: string, after: string) {
    if (before !== after) result.push({ start: offset, line, before, after })
    advance(before)
  }
  for (let i = 0; i < changes.length; i++) {
    const current = changes[i]
    if (!current.added && !current.removed) {
      advance(current.value.join(''))
      continue
    }
    const old = current.removed ? current.value : []
    const replacement = current.added ? current.value : changes[i + 1]?.added ? changes[++i].value : []
    if (old.length === replacement.length && old.length > 1)
      old.forEach((text, index) => add(text, replacement[index]))
    else add(old.join(''), replacement.join(''))
  }
  return result
}

export function applyChanges(paper: Paper, original: string, selected: Change[], incoming?: Paper): Paper {
  if (original !== paper.text) throw new Error('目前正文已经变化，请重新比较版本。')
  if (!selected.length) return paper
  const before = saveVersion(paper, '批量修订前', true)
  const ordered = selected.slice().sort((a, b) => a.start - b.start)
  let at = 0
  const next: string[] = []
  for (const edit of ordered) {
    if (edit.start < at || original.slice(edit.start, edit.start + edit.before.length) !== edit.before)
      throw new Error('修订范围有重叠或目标位置已变化，请重新比较。')
    next.push(original.slice(at, edit.start), edit.after)
    at = edit.start + edit.before.length
  }
  const text = next.join('') + original.slice(at)
  const figures = { ...before.figures }
  for (const [key, figure] of Object.entries(incoming?.figures || {})) {
    if (!text.includes(key) || figures[key]) continue
    budget(Object.values(figures), figure)
    figures[key] = figure
  }
  const review = reviewOf(before)
  // The actual changed spans are known here. Do not detach a comment between two separate edits.
  const edits = ordered.map(({ start, before, after }) => {
    let left = 0,
      right = before.length,
      end = after.length
    while (left < right && left < end && before[left] === after[left]) left++
    while (right > left && end > left && before[right - 1] === after[end - 1]) {
      right--
      end--
    }
    return { start: start + left, end: start + right, delta: after.length - before.length }
  })
  const threads = review.threads.map((thread) => {
    const a = thread.anchor
    if (!anchored(original, a)) return thread
    let delta = 0
    for (const edit of edits) {
      if (edit.start >= a.start + a.quote.length) break
      if (edit.end <= a.start) delta += edit.delta
      else return { ...thread, anchor: { ...a, detached: true } }
    }
    return { ...thread, anchor: anchorAt(text, a.start + delta, a.quote.length) }
  })
  return { ...before, figures, text, review: { ...review, threads } }
}

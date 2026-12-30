import { diffChars } from 'diff'
import type { Entry } from './model'
import { short } from './model'
export type Piece = { value: string; added?: boolean; removed?: boolean }
export type Hunk = { parts: Piece[]; old: number; next: number }
export type Delta = { exact: boolean; hunks: Hunk[] }

const trimEnd = (text: string) =>
  text.length > 37 ? '…' + text.slice(-34).replace(/^[\uDC00-\uDFFF]/u, '') : text
const trimStart = (text: string) =>
  text.length > 37 ? text.slice(0, 34).replace(/[\uD800-\uDBFF]$/u, '') + '…' : text

/** Context is for finding an edit. Do not infer character-to-pixel boxes
 * from the PDF text order; the rendered page remains available separately. */
export function edited(a: string, b: string): Delta {
  if (a === b) return { exact: true, hunks: [] }
  let parts: Piece[] | undefined
  if (a.length + b.length < 36000) parts = diffChars(a, b, { maxEditLength: 720, timeout: 75 })
  if (!parts) return { exact: false, hunks: [] }
  const hunks: Hunk[] = []
  let old = 0,
    next = 0
  for (let i = 0; i < parts.length;) {
    const part = parts[i]
    if (!part.added && !part.removed) {
      old += part.value.length
      next += part.value.length
      i++
      continue
    }
    const row: Hunk = { old: old + 1, next: next + 1, parts: [] }
    if (i) row.parts.push({ value: trimEnd(parts[i - 1].value) })
    while (i < parts.length) {
      const p = parts[i]
      if (!p.added && !p.removed && (p.value.length > 15 || i === parts.length - 1)) {
        row.parts.push({ value: trimStart(p.value) })
        break
      }
      row.parts.push(p)
      if (!p.added) old += p.value.length
      if (!p.removed) next += p.value.length
      i++
    }
    hunks.push(row)
  }
  return { exact: true, hunks }
}
/** Short, deterministic excerpts for optional export. In long pages use
 * the first divergent position, avoiding a separate full diff per row. */
export function excerpts(entry: Entry) {
  const left = entry.a?.text || '',
    right = entry.b?.text || ''
  if (left === right) return ['', '']
  let start = 0
  while (start < left.length && start < right.length && left[start] === right[start]) start++
  start = Math.max(0, start - 27)
  const cut = (text: string) =>
    text ? (start ? '…' : '') + short(text.slice(start).replace(/^[\uDC00-\uDFFF]/u, ''), 94) : ''
  return [cut(left), cut(right)]
}

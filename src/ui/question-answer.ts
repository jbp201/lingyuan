import { create } from 'zustand'
import { scope, threadById, useData } from '../core/app'
import { partsOf, pendingQuestion, type TaskQuestion } from '../core/questions'
import type { Thread } from '../core/types'

export type PartAnswer = { chosen: string[]; text: string }
const empty: PartAnswer = { chosen: [], text: '' }
type At = { thread: string; run: string; id: string; version: string; owner: string }
type Row = { at: At; items: PartAnswer[] }
// A waiting question belongs to a live run, never a normal chat draft.
// Keep edits only in memory while the same device is still waiting.
const useScratch = create<{ entries: ReadonlyMap<string, Row> }>(() => ({ entries: new Map() }))
const version = (q: TaskQuestion) =>
  JSON.stringify([q.at, partsOf(q).map((p) => [p.title, p.choices, p.several])])
function address(thread: Thread, run: string, q: TaskQuestion): At {
  return { thread: thread.id, run, id: q.id, owner: scope(), version: version(q) }
}
const key = (at: At) => JSON.stringify([at.owner, at.thread, at.run, at.id])
function valid(at: At) {
  if (scope() !== at.owner) return false
  const host = threadById(at.thread)
  const question = pendingQuestion(host?.entries.find((e) => e.id === at.run))
  return !!question && question.id === at.id && version(question) === at.version
}
function clearStale() {
  const current = useScratch.getState().entries
  if (!current.size) return
  const rows = new Map(current)
  for (const [id, row] of rows) if (!valid(row.at)) rows.delete(id)
  if (rows.size !== current.size) useScratch.setState({ entries: rows })
}
useData.subscribe((data, prev) => {
  if (data.threads !== prev.threads) clearStale()
})
window.addEventListener('lingyuan:scope-leave', () => useScratch.setState({ entries: new Map() }))

export const joined = (answer: PartAnswer) =>
  [answer.chosen.join('、'), answer.text.trim()].filter(Boolean).join('\n')
export function combined(parts: PartAnswer[]) {
  const text = parts.map(joined)
  if (!text.some(Boolean)) return ''
  return text.length === 1 ? text[0] : text.map((part, i) => i + 1 + '. ' + (part || '（跳过）')).join('\n')
}
export function readReply(thread: Thread, run: string, q: TaskQuestion) {
  const at = address(thread, run, q)
  const current = useScratch.getState().entries.get(key(at))
  if (!current || current.at.version !== at.version || !valid(at)) return ''
  return combined(current.items)
}
export function useFields(thread: Thread, run: string, q: TaskQuestion) {
  const at = address(thread, run, q)
  const id = key(at)
  const saved = useScratch((s) => s.entries.get(id))
  const items = saved?.at.version === at.version ? saved.items : partsOf(q).map(() => empty)
  const set = (index: number, value: PartAnswer) => {
    if (!valid(at)) return
    const next = items.slice()
    next[index] = value
    const rows = new Map(useScratch.getState().entries)
    if (next.some((v) => v.text || v.chosen.length)) rows.set(id, { at, items: next })
    else rows.delete(id)
    useScratch.setState({ entries: rows })
  }
  return { items, set, id, active: () => valid(at) }
}

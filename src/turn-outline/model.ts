import type { RefObject } from 'react'
import type { Artifact, ChatEntry, Thread } from '../core/types'
import { cleaned, privateReason, usable } from '../conversation-context/policy'
import { failureGuide } from '../engine/failures'
import { clip } from '../engine/context'

export type OutlineProps = {
  thread: Thread
  /** All locally visible messages, before the conversation's DOM window. */
  entries: readonly ChatEntry[]
  scroller: RefObject<HTMLDivElement | null>
  focus?: string
  jump: (entry: string) => void
  latest: () => void
}

export type State = 'done' | 'running' | 'review' | 'failed' | 'stopped' | 'unsent' | 'waiting'
export type Destination =
  | { id: string; part: 'question' | 'answer' | 'problem' }
  | { id: string; part: 'artifact' | 'files'; index: number; item: string }
export type Delivery = { to: Destination; type: string; name: string; names?: string[] }
export type Turn = {
  order: number
  question: string
  answer?: string
  title: string
  reply: string
  state: State
  issue?: string
  time: number
  deliveries: Delivery[]
}
export type Index = { rows: Turn[]; files: number; pending: number; hidden: number }
export type Filter = 'all' | 'files' | 'pending'
export const minTurns = 6
export const stateName: Record<State, string> = {
  done: '已完成',
  running: '进行中',
  review: '待确认',
  failed: '失败',
  stopped: '已停止',
  unsent: '未发送',
  waiting: '暂无回答',
}
const labels: Record<Artifact['kind'], string> = {
  document: '文稿',
  sheet: '工作簿',
  slides: '演示',
  pdf: 'PDF',
  research: '文献库',
}
const restricted = (item: ChatEntry) => {
  const code = privateReason(item)
  return code === 'window' || code === 'remote'
}

/** Boundary is the user's own message. Exclude both sides if only one
 * carries a private window or remote marker. A queued item has no turn. */
function visit(messages: readonly ChatEntry[], each: (question: ChatEntry, answer?: ChatEntry) => boolean) {
  let hidden = 0
  for (let i = 0; i < messages.length; i++) {
    const q = messages[i]
    if (q.role !== 'user' || q.state === 'queued') continue
    const next = messages[i + 1]
    const a = next?.role === 'assistant' && next.state !== 'queued' ? next : undefined
    if (restricted(q) || (a && restricted(a))) {
      hidden++
      continue
    }
    if (each(q, a)) break
  }
  return hidden
}
export function available(messages: readonly ChatEntry[]) {
  if (messages.length < minTurns) return false
  let count = 0
  visit(messages, () => ++count === minTurns)
  return count === minTurns
}

function snippet(value: string | undefined, size: number) {
  if (!value) return ''
  // Keep a bounded prefix. Prefer a complete line when available.
  let raw = value.slice(0, 1500)
  if (raw.length < value.length) {
    const last = raw.lastIndexOf('\n')
    if (last > size) raw = raw.slice(0, last)
  }
  const safe = cleaned(raw)
  if (!usable(safe)) return ''
  const plain = safe
    .replace(/!\[[^\]\n]*\]\([^\n)]*\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
    .replace(/<[^>\n]{1,300}>/g, '')
    .replace(/^\s{0,8}(?:#{1,6}|>+|[-*+])\s+/gm, '')
    .replace(/(?:\*\*|__|~~|\x60)/g, '')
    .replace(/\s+/gu, ' ')
    .trim()
  if (!usable(plain)) return ''
  return clip(plain, size, '…')
}
function basename(name: string) {
  return snippet(name.split(/[\\/]/u).at(-1), 84)
}
function outputs(m: ChatEntry): Delivery[] {
  const result: Delivery[] = []
  for (const [index, item] of (m.artifacts ?? []).entries()) {
    if (!item?.id || !Object.hasOwn(labels, item.kind)) continue
    result.push({
      type: labels[item.kind],
      name: snippet(item.title, 80) || '本机作品',
      to: { id: m.id, part: 'artifact', index, item: item.id },
    })
  }
  for (const [index, set] of (m.outputs ?? []).entries()) {
    if (!set?.id || !set.files?.length) continue
    // Names from the explicit delivery record only. Do not read file text
    // or guess files from code fences and ordinary attachments.
    const names = set.files
      .slice(0, 30)
      .map((file) => basename(file.path))
      .filter(Boolean)
    const count = set.files.length
    result.push({
      type: count === 1 ? '文件' : count + ' 个文件',
      name: (count === 1 ? names[0] : undefined) || snippet(set.title, 80) || '文本文件',
      names,
      to: { id: m.id, part: 'files', index, item: set.id },
    })
  }
  return result
}
function stateOf(q: ChatEntry, a?: ChatEntry): State {
  if (!a)
    return q.state === 'stopped' ? 'unsent' : q.state === 'failed' ? 'failed' : q.plan ? 'done' : 'waiting'
  if (a.state === 'running' || a.state === 'review' || a.state === 'failed' || a.state === 'stopped')
    return a.state
  return a.failure ? 'failed' : 'done'
}
function row(q: ChatEntry, a: ChatEntry | undefined, order: number, state: State): Turn {
  const writing = !!(q.writing || a?.writingResult)
  const title = writing
    ? '文稿选段'
    : q.plan
      ? '任务计划'
      : q.planStep
        ? '执行计划步骤'
        : snippet(q.text, 76) || (q.attachments?.length ? '附件提问' : '第 ' + order + ' 轮提问')
  const code = a?.failure?.kind
  const issue =
    state === 'failed' && code && Object.hasOwn(failureGuide, code) ? failureGuide[code].title : undefined
  const settled = state === 'done' || state === 'failed' || state === 'stopped'
  return {
    order,
    question: q.id,
    answer: a?.id,
    title,
    time: q.at,
    state,
    issue,
    reply: a && !writing && state === 'done' ? snippet(a.text, 108) : '',
    deliveries: a && !writing && settled ? outputs(a) : [],
  }
}

/** Created only for an open directory. The thread replaces the streaming
 * ChatEntry on each text delta, while its outline remains unchanged. */
export class Projection {
  private cache = new WeakMap<ChatEntry, { turn: Turn; answer?: ChatEntry }>()
  private previous?: Index
  read(entries: readonly ChatEntry[]): Index {
    const rows: Turn[] = []
    let files = 0,
      pending = 0,
      changed = false
    const hidden = visit(entries, (q, a) => {
      const order = rows.length + 1
      const state = stateOf(q, a)
      const cached = this.cache.get(q)
      const steady =
        cached?.turn.order === order &&
        cached.turn.state === state &&
        (cached.answer === a ||
          ((state === 'running' || state === 'review') && cached.turn.answer === a?.id))
      const turn = steady ? cached.turn : row(q, a, order, state)
      if (!steady) this.cache.set(q, { turn, answer: a })
      if (turn !== this.previous?.rows[rows.length]) changed = true
      rows.push(turn)
      if (turn.deliveries.length) files++
      if (turn.state !== 'done') pending++
      return false
    })
    if (!changed && this.previous?.rows.length === rows.length && this.previous.hidden === hidden)
      return this.previous
    return (this.previous = { rows, files, pending, hidden })
  }
}

const fold = (s: string) => s.normalize('NFKC').toLowerCase()
export function matching(index: Index, filter: Filter, query: string) {
  const text = fold(query.trim())
  const n = /^#\s*(\d+)$/.exec(text)
  const terms = text.split(/\s+/).filter(Boolean)
  return index.rows.filter((r) => {
    if ((filter === 'files' && !r.deliveries.length) || (filter === 'pending' && r.state === 'done'))
      return false
    if (!text) return true
    if (n) return r.order === Number(n[1])
    const words = fold([r.title, ...r.deliveries.flatMap((d) => [d.name, ...(d.names ?? [])])].join(' '))
    return terms.every((term) => words.includes(term))
  })
}
export function visibleMessage(entries: readonly ChatEntry[], id: string) {
  const i = entries.findIndex((m) => m.id === id)
  const item = entries[i]
  if (!item || item.state === 'queued' || restricted(item)) return
  const pair = entries[i + (item.role === 'assistant' ? -1 : 1)]
  if (pair && pair.role !== item.role && restricted(pair)) return
  return item
}
export function locate(entries: readonly ChatEntry[], to: Destination) {
  const item = visibleMessage(entries, to.id)
  if (!item) return false
  if (to.part === 'artifact') return item.artifacts?.[to.index]?.id === to.item
  if (to.part === 'files') return item.outputs?.[to.index]?.id === to.item
  return to.part === 'question' ? item.role === 'user' : item.role === 'assistant'
}

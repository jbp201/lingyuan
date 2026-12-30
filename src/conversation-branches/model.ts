import type { ChatEntry, Thread } from '../core/types'
import { boundary, excerpt, pairs, privateReason, usable } from '../conversation-context/policy'

export type BranchPoint = { parent: string; entry: string; kind: 'rewrite' | 'continue'; number: number }
export type Related = {
  thread: Thread
  depth: number
  source?: Thread
  position?: ChatEntry
  turn?: number
}

export function canRewrite(thread: Thread, m: ChatEntry) {
  return (
    m.role === 'user' &&
    !thread.origin &&
    !thread.archived &&
    !thread.sourceUnavailable &&
    (!m.state || m.state === 'done') &&
    !privateReason(m) &&
    !m.plan &&
    !m.planStep &&
    !!m.text.trim()
  )
}

/** No whole-tree traversal while answers stream into a closed switcher. */
export function hasNeighbour(threads: Thread[], active: Thread) {
  if (active.origin || active.archived) return false
  return threads.some((t) => {
    if (t === active || t.origin || t.archived || !!active.private !== !!t.private) return false
    if (t.localBranch?.parent === active.id)
      return active.entries.some((m) => m.id === t.localBranch?.entry)
    if (active.localBranch?.parent === t.id)
      return t.entries.some((m) => m.id === active.localBranch?.entry)
    return false
  })
}

export function related(threads: Thread[], active: Thread): Related[] {
  if (active.origin || active.archived) return []
  const local = threads.filter((t) => !t.origin && !t.archived && !!t.private === !!active.private)
  const table = new Map(local.map((t) => [t.id, t]))
  const source = new Map<string, Thread>()
  const children = new Map<string, Thread[]>()
  for (const t of local) {
    const point = t.localBranch
    if (!point || point.parent === t.id) continue
    const parent = table.get(point.parent)
    if (!parent || !parent.entries.some((m) => m.id === point.entry)) continue
    source.set(t.id, parent)
    const list = children.get(parent.id) ?? []
    list.push(t)
    children.set(parent.id, list)
  }
  let root = active
  const seen = new Set<string>()
  while (source.has(root.id)) {
    if (seen.has(root.id)) return []
    seen.add(root.id)
    root = source.get(root.id)!
  }
  seen.clear()
  const pending = [{ thread: root, depth: 0 }]
  const result: Related[] = []
  while (pending.length) {
    const next = pending.pop()!
    const { thread, depth } = next
    if (seen.has(thread.id)) continue
    seen.add(thread.id)
    const parent = source.get(thread.id)
    const position = parent?.entries.find((m) => m.id === thread.localBranch?.entry)
    let turn = 0
    if (parent && position) {
      for (const message of parent.entries) {
        if (message.role === 'user' && message.state !== 'queued' && message.state !== 'stopped') turn++
        if (message === position) break
      }
    }
    result.push({ ...next, source: parent, position, turn })
    const list = children.get(thread.id)
    if (list)
      for (const item of list.sort((a, b) => b.created - a.created))
        pending.push({ thread: item, depth: depth + 1 })
  }
  return result.length > 1 ? result : []
}

export function nextPoint(threads: Thread[], thread: Thread, point: ChatEntry): BranchPoint {
  const family = related(threads, thread)
  const ids = new Set([thread.id, ...family.map((r) => r.thread.id)])
  let number = 0
  for (const row of threads) {
    const marker = row.localBranch
    if (marker && (ids.has(marker.parent) || ids.has(row.id)) && Number.isSafeInteger(marker.number))
      number = Math.max(number, marker.number)
  }
  return {
    parent: thread.id,
    entry: point.id,
    kind: point.role === 'user' ? 'rewrite' : 'continue',
    number: number + 1,
  }
}

// A new question branch starts just before that question. A reply branch keeps
// the reply. Neither will restore a queued turn or expand a reviewed recap.
export function historyAt(thread: Thread, index: number, rewrite: boolean) {
  const end = index + (rewrite ? 0 : 1)
  const boundaryState = boundary(thread)
  const log = thread.entries
  const compact = boundaryState.state !== 'plain'
  const earlier = compact && index < boundaryState.cut
  const from = earlier ? Math.max(0, index - 1) : compact ? boundaryState.cut : 0
  const entries: ChatEntry[] = []
  if (earlier && rewrite) return entries
  if (!compact) {
    const hidden = new Set<number>()
    for (const pair of pairs(log, 0, end)) {
      if (pair.reason === 'window' || pair.reason === 'remote') {
        hidden.add(pair.user)
        hidden.add(pair.answer)
      }
    }
    return log
      .slice(0, end)
      .filter(
        (m, i) => !hidden.has(i) && m.state !== 'queued' && m.state !== 'running' && m.state !== 'review',
      )
  }
  for (const p of pairs(log, from, end)) {
    if (p.reason) continue
    const messages = [log[p.user], log[p.answer]]
    if (!messages.every((m) => usable(excerpt(m)))) continue
    for (const m of messages)
      entries.push({ id: m.id, at: m.at, role: m.role, text: excerpt(m), state: 'done' })
  }
  return entries
}

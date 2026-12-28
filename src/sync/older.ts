import type { Thread, ChatEntry } from '../core/types'
import type { Snapshot } from './wire'

// Keep explicit boundaries when two windows of a conversation arrive without an
// overlapping ID. Arrival time is not a reliable sort order for queued messages.
export function joinLive(previous: Thread | undefined, page: Snapshot) {
  const first = page.items[0]
  if (!page.partial || !first) return { entries: page.items, historyGaps: [] as string[] }
  const old = previous?.entries || []
  const index = old.findIndex((m) => m.id === first.id)
  const IDs = new Set(page.items.map((m) => m.id))
  const older = (index >= 0 ? old.slice(0, index) : old.filter((m) => m.at < first.at)).filter(
    (m) => m.state !== 'queued' && !IDs.has(m.id),
  )
  const gaps = new Set(previous?.historyGaps || [])
  if (index < 0 || !previous?.historyGaps) gaps.add(first.id)
  const entries = [...older, ...page.items]
  return { entries, historyGaps: entries.filter((m) => gaps.has(m.id)).map((m) => m.id) }
}

export function joinEarlier(current: Thread, before: string, page: Snapshot) {
  const i = current.entries.findIndex((m) => m.id === before)
  if (i < 0 || !current.historyGaps?.includes(before)) return
  const ids = new Set(current.entries.map((m) => m.id))
  const extra: ChatEntry[] = []
  for (const item of page.items) {
    if (ids.has(item.id)) continue
    ids.add(item.id)
    if (item.state === 'queued') continue
    extra.push({
      ...item,
      approval: undefined,
      canWithdraw: undefined,
      state: item.state === 'running' || item.state === 'review' ? 'stopped' : item.state,
    })
  }
  const entries = [...current.entries.slice(0, i), ...extra, ...current.entries.slice(i)]
  const gaps = current.historyGaps.filter((k) => k !== before)
  if (page.partial && extra[0] && page.items[0].id === extra[0].id) gaps.push(extra[0].id)
  return { entries, historyGaps: gaps, historyWait: undefined, added: extra }
}

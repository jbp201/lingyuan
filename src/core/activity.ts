import type { ChatEntry, Thread } from './types'
import { sourceKey } from '../sync/paths'
import { data, update } from './app'
import { pendingQuestion } from './questions'

type Seen = NonNullable<Thread['activity']>

// Device-local view state. Completion and approval are events, text streaming and
// reloading an old page are not. Two transports for one task share a read marker.
function eventOf(entries: ChatEntry[]) {
  for (let n = entries.length - 1; n >= 0; n--) {
    const row = entries[n]
    if (row.state === 'queued') continue
    if (row.role !== 'assistant' || !row.state || row.state === 'running') return
    const request = row.approval?.id ?? pendingQuestion(row)?.id
    return row.id + '/' + row.state + (request ? '/' + request : '')
  }
}

export function activityFor(
  entries: ChatEntry[],
  at: number,
  original?: Thread,
  other?: Thread,
): Seen | undefined {
  const recent = [original?.activity, other?.activity]
    .filter((m): m is Seen => !!m)
    .sort((a, b) => b.at - a.at || Number(b.read) - Number(a.read))[0]
  const id = eventOf(entries)
  if (!id || recent?.id === id || (recent?.at || 0) > at) return recent
  const old = !original && !other && at < Date.now() - 86400000
  const unchanged = [original, other].some((t) => !!t && eventOf(t.entries) === id)
  return { id, at, read: !!(old || unchanged || original?.archived || other?.archived) }
}
export const unread = (t?: Thread) =>
  !!(t?.activity && !t.activity.read && !(t.sourceUnavailable && t.activity.id.split('/')[1] === 'review'))
export const activityKey = (t: Thread) => sourceKey(t) || 'self/' + t.id
export function markTasks(
  ids: ReadonlySet<string>,
  patch: { read?: boolean; pinned?: boolean; archived?: boolean },
) {
  if (!ids.size) return
  const { read, ...change } = patch
  update((s) => ({
    threads: s.threads.map((t) => {
      if (!ids.has(activityKey(t))) return t
      const prior = t.activity
      const activity =
        read === undefined
          ? prior
          : {
              id: prior?.id || eventOf(t.entries) || 'manual/' + t.id,
              at: prior?.at || t.updated,
              read,
              manual: read ? undefined : (true as const),
            }
      return { ...t, ...change, activity }
    }),
  }))
}
export function markSeen(id: string, expected: Seen) {
  const t = data().threads.find((t) => t.id === id)
  // A delayed paint must not clear a later answer or a fresh manual mark.
  if (!t || t.activity !== expected || !unread(t)) return
  const key = activityKey(t)
  update((s) => ({
    threads: s.threads.map((item) => {
      const other = item.activity
      if (
        !other ||
        other.read ||
        other.id !== expected.id ||
        other.at !== expected.at ||
        other.manual !== expected.manual ||
        activityKey(item) !== key
      )
        return item
      return { ...item, activity: { id: other.id, at: other.at, read: true } }
    }),
  }))
}

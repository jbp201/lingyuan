import type { Thread } from '../core/types'
import { peerKey, type Peer } from './wire'

// Keep the two authenticated channels and their individual device permissions intact.
// Matching an opaque source ID can collapse rows for display, never grant permissions.
export function sourceKey(t: Thread): string | undefined {
  return t.origin && t.originNode ? t.originNode + '/' + t.origin.originalId + '/' + t.created : undefined
}
export function sameTask(a: Thread, b: Thread) {
  const key = sourceKey(a)
  return a.id === b.id || (!!key && key === sourceKey(b))
}
export function visibleThreads(threads: Thread[], peers: Peer[], focus?: string) {
  const bySource = new Map<string, Thread>()
  const links = new Map(peers.map((p) => [peerKey(p), p]))
  function compare(a: Thread, b: Thread) {
    if (focus === a.id || focus === b.id) return focus === a.id ? 1 : -1
    const ap = links.get(peerKey(a.origin!))
    const bp = links.get(peerKey(b.origin!))
    const reach = (t: Thread, p?: Peer) => (t.sourceUnavailable ? 0 : p?.online ? 3 : p ? 2 : 1)
    return (
      reach(a, ap) - reach(b, bp) ||
      (a.originAt || 0) - (b.originAt || 0) ||
      Number(a.entries.some((m) => !!m.approval)) - Number(b.entries.some((m) => !!m.approval)) ||
      Number(a.origin!.channel === 'lan') - Number(b.origin!.channel === 'lan')
    )
  }
  for (const t of threads) {
    const key = sourceKey(t) || 'local/' + t.id
    const prior = bySource.get(key)
    if (!prior || compare(t, prior) > 0) bySource.set(key, t)
  }
  return [...bySource.values()]
}

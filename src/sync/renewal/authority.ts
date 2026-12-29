import type { Thread } from '../../core/types'
import type { LocalState } from '../local'
import type { FileAudience } from '../files/protocol'
import { parseWire, peerKey, type Message, type Peer } from '../wire'

export const shareHint = '这条连接没有该对话的有效同步记录。请在原设备重新共享一次。'
export const sharePath = '在原设备打开原对话，选择「同步到配对设备」。'
export const renewing = (thread: string) => 'renew/' + thread

// Only an inbound request referring to one of our originals is a read of
// our own history. A snapshot coming the other way has a separate remote ID.
export function localTarget(message: Message) {
  switch (message.type) {
    case 'refresh':
    case 'earlier':
    case 'request-work':
    case 'command':
    case 'run-step':
      return message.thread
  }
}

export function linkedTo(
  peer: Peer | undefined,
  original: Thread | undefined,
  audience: FileAudience[],
  threads: Thread[],
  enabled: boolean,
) {
  if (
    !enabled ||
    !peer?.permission.share ||
    !original ||
    original.origin ||
    original.private ||
    !original.entries.length
  )
    return false
  const target = peerKey(peer)
  if (
    audience.some((a) => a.target === target && a.thread === original.id && a.created === original.created)
  )
    return true

  // This permission explicitly covers the 20 recent eligible originals.
  // Auto-start, review, default sharing of new tasks and reverse traffic do not.
  return (
    !!peer.permission.recent &&
    !original.archived &&
    threads
      .filter((t) => !t.private && !t.origin && !t.archived && t.entries.length)
      .sort((a, b) => b.updated - a.updated)
      .slice(0, 20)
      .includes(original)
  )
}

// A pre-upgrade LAN room can still have an original outbound snapshot.
// Never infer delivery from an inbound copy, a task sentBy, a project label,
// a draft, a pending queue row or a device name.
export function sentBeforeUpgrade(local: LocalState, peer: Peer, originals: Thread[], node: string) {
  const { host, room, pc } = local
  if (peer.channel !== 'lan' || !node || !peer.linkId) return
  const desktop = peer.platform === 'android'
  const target = peerKey(peer)
  const packets = desktop
    ? host?.active && host.devices.some((d) => d.id === peer.device && d.id === peer.linkId)
      ? host.packets.filter((p) => p.from === 'desktop' && p.deviceId === peer.device)
      : undefined
    : pc?.id === peer.device && pc.deviceId === peer.linkId
      ? room?.items?.filter((p) => p.from === 'phone')
      : undefined
  if (!packets) return
  const localThreads = new Map(originals.filter((t) => !t.origin && !t.private).map((t) => [t.id, t]))
  const found = new Map<string, FileAudience>()
  for (const packet of packets) {
    if (packet.kind !== 'chat' || !packet.ref || !localThreads.has(packet.ref)) continue
    const local = localThreads.get(packet.ref)!
    const wire = parseWire(packet.text)
    const snapshot = wire?.body
    if (
      !wire ||
      wire.id !== packet.id ||
      snapshot?.type !== 'thread' ||
      snapshot.thread !== local.id ||
      snapshot.created !== local.created ||
      snapshot.sourceNode !== node ||
      !snapshot.items.some((m) =>
        local.entries.some((entry) => entry.id === m.id && m.role === entry.role && m.at === entry.at),
      )
    )
      continue
    found.set(local.id, { target, thread: local.id, created: local.created })
  }
  return [...found.values()]
}

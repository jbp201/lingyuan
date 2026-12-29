import { data, threadById, toast, warn } from '../../core/app'
import { remind } from '../../core/notifications'
import type { Thread } from '../../core/types'
import { local } from '../local'
import type { RelayPort } from '../files/sender'
import { copyPeer, peerKey, type HandOff, type Message, type Peer, type PeerRef, type Wire } from '../wire'
import { linkedTo, sentBeforeUpgrade, shareHint, sharePath } from './authority'

type Port = Omit<RelayPort, 'forward'> & {
  forward: (peer: PeerRef, body: Message, key?: string) => Promise<string>
  share: (peer: PeerRef, thread: Thread) => Promise<void>
}
const deadline = 180000
export function createAccess(port: Port) {
  const { state, set, forward, persist, generation, ready } = port
  const oldLinks = new Set<string>()
  const advising = new Map<string, number>()
  const sending = new Set<string>()
  const peerFor = (ref: PeerRef) => state().peers.find((p) => peerKey(p) === peerKey(ref))
  const allowed = (ref: PeerRef, tid: string) =>
    linkedTo(peerFor(ref), threadById(tid), state().fileAudience, data().threads, data().syncConversations)
  const tell = (peer: PeerRef, ref: string, text: string, stage: 'waiting' | 'declined' | 'confirmed') =>
    forward(peer, { type: 'notice', ref, text, stage })
  function start(known: string[]) {
    oldLinks.clear()
    if (data().syncConversations) for (const key of known) if (key.startsWith('lan/')) oldLinks.add(key)
  }
  function reset() {
    oldLinks.clear()
    advising.clear()
    sending.clear()
  }
  function recover(peers: Peer[]) {
    if (!oldLinks.size) return
    for (const peer of peers) {
      const key = peerKey(peer)
      if (!oldLinks.has(key)) continue
      if (!peer.permission.share || !data().syncConversations) {
        oldLinks.delete(key)
        continue
      }
      const evidence = sentBeforeUpgrade(local(), peer, data().threads, state().nodeId)
      if (!evidence) continue
      oldLinks.delete(key)
      const known = state().fileAudience
      const fresh = evidence.filter((a) => !known.some((b) => a.thread === b.thread && b.target === key))
      if (!fresh.length) continue
      set({ fileAudience: [...known, ...fresh].slice(0, 1024) })
      void persist().catch(warn)
    }
  }
  function forget(target?: string) {
    if (target) oldLinks.delete(target)
    else oldLinks.clear()
  }
  function eligible(row: HandOff) {
    const t = threadById(row.thread)
    return (
      !!t &&
      row.renew === t.created &&
      !t.private &&
      !t.archived &&
      !t.origin &&
      t.entries.length > 0 &&
      data().syncConversations &&
      Date.now() - row.when < deadline
    )
  }
  function prune(target?: string) {
    const removed = state().requests.filter(
      (r) => r.renew !== undefined && (peerKey(r.peer) === target || !eligible(r)),
    )
    if (!removed.length) return
    set({ requests: state().requests.filter((r) => !removed.includes(r)) })
    void persist().catch(warn)
    for (const r of removed)
      if (peerFor(r.peer)) void tell(r.peer, r.id, '申请已到期或对话已停止共享。', 'declined').catch(warn)
  }
  async function request(original: Thread, peer: Peer, wire: Wire) {
    if (Math.abs(Date.now() - wire.time) >= deadline) return tell(peer, wire.id, '申请已过期。', 'declined')
    if (
      state().requests.some(
        (r) =>
          r.renew === original.created && r.thread === original.id && peerKey(r.peer) === peerKey(peer),
      )
    )
      return tell(peer, wire.id, '原设备正在等待确认。', 'declined')
    if (state().requests.length >= 60 || state().requests.some((r) => r.id === wire.id))
      return tell(peer, wire.id, '请稍后再试，或在原设备直接选择对话。', 'declined')
    const serial = generation()
    const pending: HandOff = {
      id: wire.id,
      when: wire.time,
      peer: copyPeer(peer),
      mode: 'chat',
      thread: original.id,
      renew: original.created,
      text: '请求重新共享「' + original.title.slice(0, 80) + '」',
    }
    set({ requests: [pending, ...state().requests] })
    await persist()
    if (serial !== generation() || !state().requests.includes(pending)) return
    await tell(peer, wire.id, '请在原设备的任务列表核对共享范围。', 'waiting')
    if (serial !== generation()) return
    toast(peer.name + ' 请求重新共享一条对话。')
    remind('灵元设备接力', '请在本机核对这次共享请求。', 'tasks')
  }
  async function missing(peer: Peer, wire: Wire, thread: string) {
    const { body } = wire
    const original = threadById(thread)
    const refreshing = body.type === 'refresh' || body.type === 'earlier'
    const renewal = body.type === 'refresh' && body.renew
    const pending = state().outgoing.some(
      (o) =>
        o.publishFiles &&
        o.wire.body.type === 'thread' &&
        o.wire.body.thread === thread &&
        peerKey(o.peer) === peerKey(peer),
    )
    if (pending) {
      if (!refreshing || renewal)
        await tell(peer, wire.id, '这条对话正在同步，请稍后重新核对。', 'declined')
      return
    }
    if (
      renewal &&
      original &&
      !original.private &&
      !original.archived &&
      !original.origin &&
      original.entries.length &&
      data().syncConversations &&
      ready(peer)
    ) {
      await request(original, peer, wire)
      return
    }
    const serial = generation()
    await forward(peer, { type: 'unavailable', thread, renew: true }, 'missing/' + thread)
    if (serial !== generation()) return
    const key = peerKey(peer) + '/' + thread
    // A previous version knows 'unavailable' but not the recovery button.
    // Its normal feedback inbox can still show the exact recovery path.
    if (refreshing && !renewal) {
      if (body.type === 'refresh' && body.guidance) return
      if (Date.now() - (advising.get(key) || 0) < deadline) return
      if (advising.size >= 128) advising.clear()
      advising.set(key, Date.now())
    }
    await tell(peer, wire.id, shareHint + sharePath, 'declined')
  }
  async function ask(thread: Thread) {
    const original = threadById(thread.id)
    if (
      !thread.origin ||
      !original?.origin ||
      !original.needsShare ||
      peerKey(thread.origin) !== peerKey(original.origin) ||
      !peerFor(original.origin)
    )
      throw Error('请先连接原设备。')
    await forward(original.origin, {
      type: 'refresh',
      thread: original.origin.originalId,
      renew: true,
      guidance: true,
    })
  }
  async function respond(item: HandOff, allow: boolean) {
    const current = state().requests.find(
      (r) =>
        r.id === item.id &&
        r.renew !== undefined &&
        r.thread === item.thread &&
        r.renew === item.renew &&
        peerKey(r.peer) === peerKey(item.peer),
    )
    if (!current || sending.has(current.id)) throw Error('这次申请已经处理或到期。')
    const serial = generation()
    sending.add(current.id)
    try {
      if (allow) {
        if (!eligible(current) || !ready(current.peer)) throw Error('原对话或设备权限已变更。')
        await port.share(current.peer, threadById(current.thread)!)
        if (serial !== generation() || !state().requests.includes(current)) return
        if (
          !allowed(current.peer, current.thread!) &&
          !state().outgoing.some(
            (o) =>
              o.publishFiles &&
              o.wire.body.type === 'thread' &&
              o.wire.body.thread === current.thread &&
              peerKey(o.peer) === peerKey(current.peer),
          )
        )
          throw Error('原对话已变化，请核对最新内容后再共享。')
      }
      set({ requests: state().requests.filter((r) => r !== current) })
      await persist()
      if (serial !== generation()) return
      await tell(
        current.peer,
        current.id,
        allow ? '原设备同意重新共享，旧回复没有重发。' : '原设备未同意重新共享。',
        allow ? 'confirmed' : 'declined',
      )
    } finally {
      sending.delete(current.id)
    }
  }
  return { start, reset, recover, allowed, missing, ask, respond, prune, forget }
}

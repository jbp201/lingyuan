import { receiveSlide, slidePeers } from '../slide-remote/runtime'
import { create } from 'zustand'
import { gitLocalOnly } from '../code/repository/agent/names'
import { mcpOperation } from '../mcp/names'
import { npmReview, reviewOnDesktop } from '../code/project-tasks/protocol'
import { localReview as caseReview, localHint as caseHint } from '../code/module-cases/schema'
import { pythonLocalOnly } from '../code/python-project/agent/names'
import { CloudClient, CloudError, type CloudState } from './cloud'
import {
  allowDefault,
  copyPeer,
  linkFor,
  parseWire,
  peerKey,
  inboxKey,
  redactShare,
  remoteId,
  snapshotFor,
  sameLink,
  type Peer,
  type PeerRef,
  type Wire,
  type Message,
  type HandOff,
  type InboxItem,
  type Permissions,
  type Snapshot,
  type DispatchRecord,
  type SpaceHost,
  type SpaceLink,
  type RemoteSpace,
} from './wire'
import { progressFor, queuedReport, terminal, timeLimit, waitingFor } from './dispatch'
import { account, engine, useAccount } from '../core/models'
import { selectConversation } from '../core/conversation-model'
import {
  data,
  id,
  scope,
  saveLocal,
  repairedTasks,
  safeError,
  toast,
  update,
  useData,
  ui,
  threadById,
  replaceThread,
  patchThread,
  warn,
  show,
  short,
} from '../core/app'
import { readData, writeData, writeSnapshot } from '../core/storage'
import { activityFor } from '../core/activity'
import { pendingQuestion } from '../core/questions'
import { resolveStep, type StepRequest } from '../plans/transfer'
import { currentActor } from '../plans/actors'
import { missingSources } from '../plans/state'
import { planBlock, usePlanJobs } from '../plans/actions'
import {
  busy,
  answerQuestion,
  decide,
  dequeue,
  registerRemoteHandler,
  stopEntry,
  submit,
  type RemoteInput,
} from '../core/runner'
import type { Thread } from '../core/types'
import type { DeckSelection } from '../study/handoff'
import { platform, isAndroid, isDesktop } from '../platform'
import { call } from '../platform/desktop'
import { local, localSend, hostCommand, resumeLocal, downloadLocal } from './local'
import { remind } from '../core/notifications'
import { sameTask } from './paths'
import { acceptCheck, cancelChecks, measureLink, permissionsFor } from './pair-check'
import { joinLive, joinEarlier } from './older'
import { bindStandby, inBackground, standbyActive, stopStandby, waitingForApp, holdForApp } from './standby'
import { didReceive } from './standby'
import { watchPC } from './local'
import type { RelaySource } from '../platform/contracts'
import { builtin } from '../core/skills'
import { ownedResult, packResult, importResult } from './works'
import { refreshPlanLinks, startPlanLinks, stopPlanLinks, receivePlan } from './plan-bridge'
import { base64Encode, base64Decode, MAX_TRANSFER, type Packet } from '../shared/lan'
import { CHUNK, type FileAudience, type FileGrant, type FileSendControl } from './files/protocol'
import { deliveryTool, protectQueued } from './files/source'
import { createFileSender } from './files/sender'
import { createFileReceiver } from './files/receiver'
import { createAccess } from './renewal/access'
import { localTarget, renewing, shareHint } from './renewal/authority'

type Out = {
  peer: PeerRef
  wire: Wire
  publishFiles?: boolean
  key?: string
  failed?: string
  uncertain?: boolean
  fromThread?: string
}
type Saved = {
  quickRecipient?: { id: string; peer: string }
  nodeId: string
  hosts: SpaceHost[]
  rooms: RemoteSpace[]
  rules: Record<string, Permissions>
  noticed: string[]
  outgoing: Out[]
  requests: HandOff[]
  fileAudience: FileAudience[]
  grants: FileGrant[]
  reports: DispatchRecord[]
  inbox: InboxItem[]
  known: string[]
  name: string
}
export type HubState = Saved & {
  inFlight?: string
  sendingFiles?: string
  cloud?: CloudState
  online: boolean
  busy: boolean
  problem: string
  peers: Peer[]
  status?: string
  lastSync?: number
  loaded: boolean
}
const blank = (): Saved => ({
  nodeId: '',
  hosts: [],
  rooms: [],
  rules: {},
  noticed: [],
  outgoing: [],
  requests: [],
  fileAudience: [],
  grants: [],
  reports: [],
  inbox: [],
  known: [],
  name: '',
})
const initial = (): HubState => ({
  ...blank(),
  online: false,
  loaded: false,
  busy: false,
  problem: '',
  peers: [],
})
export const useHub = create<HubState>(initial)
export const hub = useHub.getState
const set = useHub.setState
let generation = 0
let pollTimer: ReturnType<typeof setTimeout> | undefined
let loop: Promise<void> | undefined
let sending: Promise<void> | undefined
let delivery: Promise<void> = Promise.resolve()
let appName = ''
const sentTimers = new Map<string, ReturnType<typeof setTimeout>>()
const restoreSent = new Set<string>()
const client = new CloudClient({
  transport: platform.transport,
  readSecret: platform.readSecret,
  writeSecret: platform.writeSecret,
  linkSession: engine.station.linkSession,
})
const storeName = () => scope() + '.sync-work'
const fileName = (key: string, n: number, owner = scope()) => owner + '.packet.' + key + '.' + n
const committing = new Set<Wire>()
const rejected = new WeakSet<Wire>()
async function persist(candidate?: Wire) {
  if (!hub().loaded) return
  const {
    rules,
    noticed,
    outgoing,
    requests,
    fileAudience,
    grants,
    reports,
    inbox,
    known,
    name,
    nodeId,
    hosts,
    rooms,
    quickRecipient,
  } = hub()
  const snapshot = {
    quickRecipient,
    rules,
    noticed,
    outgoing,
    requests,
    fileAudience,
    grants,
    reports,
    inbox,
    known,
    name,
    nodeId,
    hosts,
    rooms,
  }
  if (!committing.size) return writeData(storeName(), snapshot)
  const preparing = [...committing]
  await writeSnapshot(
    storeName(),
    () => {
      const stale = new Set(preparing.filter((w) => rejected.has(w)).map((w) => w.id))
      if (!stale.size) return snapshot
      return {
        ...snapshot,
        outgoing: outgoing.filter((r) => !stale.has(r.wire.id)),
        reports: reports.filter((r) => !stale.has(r.id)),
      }
    },
    () => {
      if (candidate) rejected.add(candidate)
    },
  )
}
function patch(next: Partial<Saved>) {
  set(next)
  return persist()
}
function addr(peer: PeerRef) {
  return hub().peers.find((p) => peerKey(p) === peerKey(peer))
}
export async function setQuickRecipient(peer?: PeerRef) {
  if (!hub().loaded || (peer && !addr(peer))) throw new Error('配对已发生变化，请重新选择。')
  // A new link or device always gets a new, opaque system shortcut ID.
  await patch({ quickRecipient: peer ? { id: crypto.randomUUID(), peer: peerKey(peer) } : undefined })
}
function report(id: string, change: Partial<DispatchRecord>) {
  if (!hub().reports.some((r) => r.id === id)) return
  set((s) => ({ reports: s.reports.map((r) => (r.id === id ? { ...r, ...change } : r)) }))
}
export function clearReport(id: string, collapse = false) {
  const row = hub().reports.find((r) => r.id === id)
  if (row?.files && (collapse || !terminal(row.stage))) {
    report(id, { collapsed: true })
    return persist()
  }
  return patch({ reports: hub().reports.filter((r) => r.id !== id) })
}
function peersNow() {
  const { host, pc, connected } = local()
  const now = Date.now()
  const list: Peer[] = []
  const add = (peer: Peer) => {
    const rule = hub().rules[peerKey(peer)]
    if (rule) peer.permission = { ...peer.permission, ...rule }
    if (peer.channel === 'lan' && isDesktop) {
      const active = host?.devices.find((d) => d.id === peer.device)
      if (active) peer.permission = { ...peer.permission, ...active.access }
    }
    list.push(peer)
  }
  if (host?.active) {
    for (const device of host.devices)
      add({
        name: device.name,
        channel: 'lan',
        device: device.id,
        platform: 'android',
        linkId: device.id,
        online: now - device.lastSeen < 30000,
        lastSeen: device.lastSeen,
        permission: { share: true, ...device.access },
      })
  }
  if (pc)
    add({
      name: pc.name,
      channel: 'lan',
      device: pc.id,
      linkId: pc.deviceId,
      platform: 'desktop',
      online: connected,
      lastSeen: connected ? now : pc.paired,
      permission: allowDefault(),
    })
  const cloud = hub().cloud
  if (data().sync && cloud) {
    for (const device of cloud.devices)
      if (device.id !== cloud.selfId && device.trusted && device.linked && device.linkId) {
        add({
          channel: 'account',
          device: device.id,
          linkId: device.linkId,
          name: device.name,
          platform: device.platform,
          lastSeen: device.lastSeen * 1000,
          online: hub().online && now - device.lastSeen * 1000 < 50000,
          permission: allowDefault(),
        })
      }
  }
  return list
}
const stillPaired = (peer: PeerRef) => !!addr(peer) && peersNow().some((p) => peerKey(p) === peerKey(peer))
const filePort = {
  state: hub,
  set,
  persist,
  generation: () => generation,
  forward,
  ready: (peer: PeerRef) =>
    !!addr(peer)?.permission.share &&
    peersNow().some((p) => p.permission.share && peerKey(p) === peerKey(peer)),
}
export const fileSender = createFileSender({
  ...filePort,
  transfer: (peer, title, bytes, control) =>
    sendFile(peer, title, 'application/zip', bytes, undefined, undefined, control),
})
export const conversationAccess = createAccess({ ...filePort, share: shareThread })
export const fileReceiver = createFileReceiver({
  ...filePort,
  report,
  read: openReceivedFile,
  add: addInbox,
  async download(peer, file) {
    if (!stillPaired(peer)) throw Error('请重新连接原来的局域网设备。')
    const serial = generation
    const bytes = await downloadLocal(peer.device, file)
    if (serial !== generation || !stillPaired(peer)) throw Error('配对已变化，请重新申请。')
    return bytes
  },
})
// Retire unfinished account chunks on cancellation, expiry and receipt
// removal. A confirmed ZIP remains subject to the usual inbox deletion.
useHub.subscribe((next, previous) => {
  if (!next.loaded || !previous.loaded || next.reports === previous.reports) return
  for (const old of previous.reports) {
    if (!old.files || !old.progress || terminal(old.stage)) continue
    const row = next.reports.find((r) => r.id === old.id)
    if (row && (!terminal(row.stage) || row.stage === 'confirmed')) continue
    void dropFileParts(old.peer, old.files.offer.ticket, old.progress.total, scope()).catch(warn)
  }
})

// Reconcile only a confirmed roster. An empty list during startup, a paused
// host or a connection error does not mean that a pairing has been revoked.
const rosters = new Map<PeerRef['channel'], string>()
function reconcilePairings(channel: PeerRef['channel'], peers: Peer[]) {
  const keys = new Set(peers.filter((p) => p.channel === channel).map(peerKey))
  const signature = [...keys].sort().join(',')
  if (rosters.get(channel) === signature) return
  rosters.set(channel, signature)
  const retiredKey = (key: string) => key.startsWith(channel + '/') && !keys.has(key)
  const retired = (p: PeerRef) => p.channel === channel && !keys.has(peerKey(p))
  for (const key of hub().known) if (retiredKey(key)) conversationAccess.forget(key)
  fileSender.revoke((g) => retiredKey(g.target), false)
  const quick = hub().quickRecipient
  if (quick && retiredKey(quick.peer)) void patch({ quickRecipient: undefined }).catch(warn)
  const stale = (t: Thread) => !!t.origin && !t.sourceUnavailable && retired(t.origin)
  if (data().threads.some(stale)) {
    update((s) => ({
      threads: s.threads.map((t) =>
        stale(t) ? { ...t, sourceUnavailable: true, needsShare: undefined, historyWait: undefined } : t,
      ),
    }))
  }
  const { outgoing, requests, reports, rules, known, hosts, rooms } = hub()
  const interrupted = (r: DispatchRecord) => !terminal(r.stage) && retired(r.peer)
  if (
    !known.some(retiredKey) &&
    !Object.keys(rules).some(retiredKey) &&
    !outgoing.some((i) => retired(i.peer)) &&
    !requests.some((i) => retired(i.peer)) &&
    !hosts.some((i) => retired(i.peer)) &&
    !rooms.some((i) => retired(i.peer)) &&
    !reports.some(interrupted)
  )
    return
  void patch({
    known: known.filter((k) => !retiredKey(k)),
    hosts: hosts.filter((h) => !retired(h.peer)),
    rooms: rooms.filter((h) => !retired(h.peer)),
    rules: Object.fromEntries(Object.entries(rules).filter(([k]) => !retiredKey(k))),
    requests: requests.filter((r) => !retired(r.peer)),
    outgoing: outgoing.filter((r) => !retired(r.peer)),
    reports: reports.map((r) =>
      interrupted(r) ? { ...r, stage: 'unpaired', note: '配对已解除。如已发出，请在原设备核对进度。' } : r,
    ),
  }).catch(warn)
}
function refreshPeers() {
  if (!hub().loaded) return
  const peers = peersNow()
  const fresh = peers.filter((p) => !hub().known.includes(peerKey(p)))
  const reconnected = peers.filter((p) => p.online && !addr(p)?.online)
  set({ peers })
  slidePeers(peers)
  conversationAccess.recover(peers)
  if (local().host?.active || local().phoneLoaded) reconcilePairings('lan', peers)
  if (data().sync && hub().cloud && hub().online) reconcilePairings('account', peers)
  // Replace any old in-flight approval with a stopped snapshot for known peers.
  // A new pairing still uses the user's explicit history selection.
  if (repairedTasks().length)
    for (const peer of peers) {
      const key = peerKey(peer)
      if (restoreSent.has(key)) continue
      restoreSent.add(key)
      if (!hub().known.includes(key) || !peer.permission.share || !data().syncConversations) continue
      for (const tid of repairedTasks()) {
        const t = threadById(tid)
        if (t && !t.private && !t.origin && !t.archived) void shareThread(peer, t).catch(warn)
      }
    }
  if (standbyActive() && !peers.some((p) => p.permission.share)) stopStandby()
  if (!inBackground()) refreshPlanLinks(peers)
  for (const peer of reconnected) {
    const needs = data().threads.filter(
      (t) =>
        t.origin && peerKey(t.origin) === peerKey(peer) && !t.archived && (busy(t) || t.id === ui().thread),
    )
    for (const thread of needs.slice(0, 24)) void refreshThread(thread).catch(warn)
  }
  if (fresh.length) {
    void patch({ known: [...hub().known, ...fresh.map(peerKey)].slice(-200) }).catch(warn)
    for (const p of fresh) {
      const threads = data().threads.filter((t) => !t.private && !t.origin && !t.archived)
      for (const t of threads.filter((t) => !!busy(t))) scheduleThread(t.id, true)
      if (data().syncHistory && data().syncConversations && p.permission.share)
        void shareRecent(p).catch(warn)
    }
  }
}
export async function setPermission(peer: PeerRef, edit: Partial<Permissions>) {
  const old = addr(peer)
  if (!old) throw new Error('设备连接已更改')
  const permission = { ...old.permission, ...edit }
  if (edit.share === false) {
    conversationAccess.forget(peerKey(peer))
    conversationAccess.prune(peerKey(peer))
    fileSender.revoke((g) => g.target === peerKey(peer))
  }
  if (!permission.share) permission.recent = false
  if (old.channel === 'lan' && isDesktop) {
    await hostCommand({
      op: 'access',
      id: old.device,
      access: { autoStart: permission.autoStart, review: permission.review },
    })
  }
  await patch({ rules: { ...hub().rules, [peerKey(peer)]: permission } })
  refreshPeers()
  if (edit.share === false) {
    fileSender.revoke((g) => g.target === peerKey(peer))
    for (const grant of hub().hosts.filter((h) => peerKey(h.peer) === peerKey(peer)))
      await endSpaceLink(grant).catch(warn)
    await patch({
      outgoing: hub().outgoing.filter(
        (v) => !(peerKey(v.peer) === peerKey(peer) && ['thread', 'history'].includes(v.wire.body.type)),
      ),
    })
    for (const t of data().threads) {
      if (!t.origin && !t.private && busy(t)) stopSharing(t, [old])
    }
  }
  if (edit.share === true && data().syncConversations) {
    for (const t of data().threads) {
      if (!t.origin && !t.private && busy(t)) void shareThread(peer, t).catch(warn)
    }
  }
  if (edit.review !== undefined)
    for (const t of data().threads.filter((t) => !t.origin && busy(t)?.approval)) scheduleThread(t.id, true)
}
export function cloudDevices() {
  return hub().cloud?.devices.filter((d) => d.id !== hub().cloud?.selfId) || []
}
const time = () => Date.now()
useData.subscribe((state, previous) => {
  if (
    hub().loaded &&
    (state.threads !== previous.threads || state.syncConversations !== previous.syncConversations)
  ) {
    if (!state.syncConversations) conversationAccess.forget()
    conversationAccess.prune()
    fileSender.prune()
    for (const r of hub().reports)
      if (r.files && !terminal(r.stage) && !fileReceiver.pending(r.peer, r.id, r.files))
        void fileReceiver.cancel(r).catch(warn)
  }
  if (hub().loaded && state.projects !== previous.projects && hub().hosts.length) {
    for (const host of hub().hosts) {
      if (!state.projects.some((p) => p.id === host.project)) void endSpaceLink(host).catch(warn)
    }
  }
  if (
    hub().loaded &&
    hub().requests.some((r) => r.part) &&
    (state.threads !== previous.threads || state.syncConversations !== previous.syncConversations)
  ) {
    const stale = hub().requests.filter((r) => {
      if (!r.part) return false
      const original = threadById(r.thread)
      if (original?.entries.some((e) => e.role === 'user' && e.id === r.id)) return false
      return !state.syncConversations || !resolveStep(original, r.part)
    })
    if (stale.length) {
      void patch({ requests: hub().requests.filter((r) => !stale.includes(r)) }).catch(warn)
      for (const row of stale)
        void receipt(row.peer, row.id, '原计划或任务进度已更新，旧请求已失效，请刷新。').catch(warn)
    }
  }
  if (hub().loaded && state.syncConversations !== previous.syncConversations) {
    for (const t of state.threads) {
      if (t.origin || t.private || !busy(t)) continue
      if (state.syncConversations) scheduleThread(t.id, true)
      else stopSharing(t)
    }
  }
  if (
    !hub().loaded ||
    !hub().outgoing.length ||
    (state.threads === previous.threads && state.syncConversations === previous.syncConversations)
  )
    return
  const next = hub().outgoing.filter((row) => {
    const packet = row.wire.body
    if (packet.type === 'handoff' || (packet.type === 'note' && packet.excerpt)) {
      const source = threadById(row.fromThread)
      if (state.syncConversations && source && !source.private && !source.origin) return true
      if (hub().inFlight === row.wire.id) return true
      report(row.wire.id, {
        stage: 'stopped',
        note: '原对话已停止共享，已移出待发队列。',
        draft: undefined,
      })
      return false
    }
    if (packet.type !== 'thread' && packet.type !== 'history' && packet.type !== 'space-label') return true
    const item = threadById(packet.type === 'history' ? packet.snapshot.thread : packet.thread)
    return !!(state.syncConversations && item && !item.private)
  })
  if (next.length !== hub().outgoing.length) void patch({ outgoing: next }).catch(warn)
})
const ttl = 7 * 86400000
export async function checkLink(target: PeerRef, signal: AbortSignal) {
  const peer = addr(target)
  if (!peer) throw new Error('设备配对已改变，请重新选择。')
  const ref = id()
  return measureLink(
    peer,
    ref,
    () =>
      transmit({
        peer: copyPeer(peer),
        wire: { v: 1, id: ref, time: time(), body: { type: 'check-link' } },
      }),
    signal,
  )
}
async function transmit(row: Out) {
  const { peer, wire } = row
  const text = JSON.stringify(wire)
  if (peer.channel === 'account') {
    if (!peer.linkId) throw new Error('请先连接设备。')
    await client.send(peer.device, text, { expectedLinkId: peer.linkId, id: wire.id })
  } else {
    if (text.length > 196608) throw new Error('这段对话过长，请先导出后作为文件发送。')
    await localSend(peer.device, {
      id: wire.id,
      kind: 'chat',
      title: '灵元接力',
      text,
      ref: wire.body.type === 'thread' ? wire.body.thread : undefined,
    })
  }
}
function expireQueue() {
  conversationAccess.prune()
  fileSender.prune()
  const t = Date.now()
  const keep = hub().outgoing.filter(({ wire }) => t - wire.time < timeLimit(wire.body))
  const expired = hub().reports.filter((r) =>
    r.files
      ? !terminal(r.stage) && !fileReceiver.pending(r.peer, r.id, r.files)
      : !terminal(r.stage) &&
        (r.stage === 'sending' || r.stage === 'sent' || !!r.key || !!r.work) &&
        t - r.at >
          (r.key && !(r.key.startsWith('plan/') && !['sending', 'sent'].includes(r.stage)) ? 180000 : ttl),
  )
  if (keep.length === hub().outgoing.length && !expired.length) return
  for (const r of expired) report(r.id, { stage: 'failed', note: '未收到确认。请在原设备核对状态后重试。' })
  return patch({ outgoing: keep })
}
function blocked(row: Out) {
  const peer = addr(row.peer)
  return (
    !peer ||
    committing.has(row.wire) ||
    row.failed ||
    (peer.channel === 'account' && !hub().online) ||
    (peer.channel === 'lan' && !peer.online)
  )
}
function drain() {
  if (sending) return sending
  const serial = generation
  const failed = new Set<string>()
  const cycle = async () => {
    await expireQueue()
    while (serial === generation && hub().loaded) {
      const row = hub().outgoing.find(
        (v) =>
          !blocked(v) &&
          !failed.has(peerKey(v.peer)) &&
          (!inBackground() || (standbyActive() && !foregroundOnly(v.wire.body))),
      )
      if (!row) break
      const { id: mid, body } = row.wire
      set({ inFlight: mid })
      try {
        const target = addr(row.peer)
        const source =
          body.type === 'thread'
            ? body.thread
            : body.type === 'history'
              ? body.snapshot.thread
              : row.fromThread
        const roomLost =
          body.type === 'space-share'
            ? !data().syncConversations || !target?.permission.share || !hostSpace(row.peer, body.space)
            : body.type === 'space-task' && !pairedSpace(row.peer, body.space)
        const drop =
          (body.type === 'unavailable' &&
            body.renew &&
            conversationAccess.allowed(row.peer, body.thread)) ||
          (body.type === 'history' && !conversationAccess.allowed(row.peer, body.snapshot.thread)) ||
          (body.type === 'thread' &&
            !row.publishFiles &&
            !conversationAccess.allowed(row.peer, body.thread)) ||
          (body.type === 'request-files' && !fileReceiver.pending(row.peer, mid, body)) ||
          roomLost ||
          (source &&
            (!data().syncConversations ||
              !target?.permission.share ||
              !threadById(source) ||
              threadById(source)?.private))
        if (!drop) {
          await transmit(row)
          if (
            serial === generation &&
            row.publishFiles &&
            body.type === 'thread' &&
            hub().outgoing.some((o) => o.wire.id === mid)
          )
            fileSender.published(row.peer, body.thread, body.created)
        } else if (
          body.type === 'request-files' ||
          body.type === 'handoff' ||
          (body.type === 'note' && body.excerpt) ||
          roomLost
        )
          report(mid, { stage: 'stopped', note: '共享权限已移除，未发送。', draft: undefined })
        if (serial !== generation) break
        if (hub().reports.some((r) => r.id === mid && r.stage === 'sending')) report(mid, { stage: 'sent' })
        await patch({ outgoing: hub().outgoing.filter((v) => v.wire.id !== mid) })
      } catch (error) {
        if (serial !== generation) break
        const message = safeError(error)
        if (!hub().outgoing.some((v) => v.wire.id === mid)) continue
        failed.add(peerKey(row.peer))
        if (error instanceof CloudError && !error.retryable) {
          report(mid, { stage: 'failed', note: message })
          await patch({
            outgoing: hub().outgoing.map((v) => (v.wire.id === mid ? { ...v, failed: message } : v)),
          })
        } else {
          report(mid, { stage: 'sent', note: '上次发送结果待确认，恢复后重试。' })
          await patch({
            outgoing: hub().outgoing.map((v) => (v.wire.id === mid ? { ...v, uncertain: true } : v)),
          })
        }
        set({ status: message })
      } finally {
        if (serial === generation && hub().inFlight === mid) set({ inFlight: undefined })
      }
    }
  }
  sending = cycle().finally(() => {
    if (serial === generation) sending = undefined
  })
  return sending
}
export async function retryPending() {
  for (const item of hub().outgoing) report(item.wire.id, { stage: 'sending', note: undefined })
  await patch({ outgoing: hub().outgoing.map(({ failed: _, ...v }) => v) })
  set({ status: undefined })
  await drain()
}
export async function clearPending(mid: string) {
  if (hub().inFlight === mid) throw new Error('正在传输，等待送达后可以申请取回。')
  const row = hub().outgoing.find((i) => i.wire.id === mid)
  if (!row) return
  if (row.wire.body.type === 'request-files') {
    const record = hub().reports.find((r) => r.id === mid)
    if (record?.files && !terminal(record.stage)) return fileReceiver.cancel(record)
  }
  report(
    mid,
    row.uncertain
      ? { stage: 'sent', note: '已停止重试，原请求可能已经送达。' }
      : { stage: 'stopped', note: '已取消等待发送' },
  )
  await patch({ outgoing: hub().outgoing.filter((v) => v.wire.id !== mid) })
}
async function forward(
  peer: PeerRef,
  body: Message,
  key?: string,
  fromThread?: string,
  publishFiles?: boolean,
) {
  const serial = generation
  if (!addr(peer)) throw new Error('设备不在已配对列表中，请检查设备接力。')
  const identity = body.type === 'command' && body.command.kind === 'reply' ? body.command.id : id()
  const row: Out = {
    peer: copyPeer(peer),
    key,
    publishFiles,
    fromThread,
    wire: { v: 1, id: identity, time: time(), body },
  }
  const queue = hub().outgoing.filter(
    (v) => v.wire.time > time() - ttl && (!key || v.key !== key || peerKey(v.peer) !== peerKey(peer)),
  )
  if (queue.length >= 150) throw new Error('待发送的内容已满，请先恢复设备连接。')
  const original =
    body.type === 'withdraw'
      ? hub().reports.find((v) => v.id === body.ref && peerKey(v.peer) === peerKey(peer))
      : undefined
  const record = queuedReport(peer, row.wire, original)
  if (record) {
    if (fromThread) record.fromThread = fromThread
    const key = record.key
    if (key && hub().reports.some((r) => peerKey(r.peer) === peerKey(peer) && waitingFor(r, key)))
      throw new Error('已经发出请求，正在等待原设备回复。')
  }
  queue.push(row)
  committing.add(row.wire)
  try {
    set((s) => ({
      outgoing: queue,
      reports: record
        ? [record, ...s.reports].filter(
            (r, i) =>
              i < 100 ||
              !!(
                r.files &&
                (!terminal(r.stage) ||
                  (r.stage === 'confirmed' &&
                    s.inbox.some((m) => m.id === r.file && peerKey(m.peer) === peerKey(r.peer))))
              ),
          )
        : s.reports,
    }))
    await persist(row.wire)
  } catch (error) {
    if (serial === generation)
      set((s) => ({
        outgoing: s.outgoing.filter((e) => e.wire.id !== identity),
        reports: s.reports.filter((e) => e.id !== identity),
      }))
    throw error
  } finally {
    committing.delete(row.wire)
  }
  if (serial !== generation) return row.wire.id
  // A locked phone can keep its native status ticket while its WebView is
  // paused. Announce the waiting message, keeping the actual packet in the
  // persistent outbox until the authenticated client resumes.
  if (
    isDesktop &&
    peer.channel === 'lan' &&
    addr(peer)?.online === false &&
    body.type !== 'refresh' &&
    body.type !== 'earlier' &&
    hub().outgoing.some((entry) => entry.wire.id === row.wire.id)
  )
    void call('host.queued', peer.device).catch(warn)
  void drain().catch(warn)
  return row.wire.id
}
export async function shareThread(ref: PeerRef, t: Thread, refresh = false) {
  if (!data().syncConversations) return
  const p = addr(ref)
  if (!p || !p.permission.share || t.private || t.origin || !t.entries.length) return
  const snapshot = snapshotFor(t, p)
  if (!(await fileSender.project(t, p, snapshot, refresh))) return
  snapshot.sourceNode = hub().nodeId
  if (t.project)
    snapshot.space = hub().hosts.find((h) => h.project === t.project && peerKey(h.peer) === peerKey(p))?.id
  await forward(p, snapshot, 'thread/' + t.id, undefined, !refresh)
}
window.addEventListener('lingyuan:space-move', (event) => {
  const change = (event as CustomEvent<{ id: string; from?: string; previous: number }>).detail
  const t = threadById(change.id)
  if (!hub().loaded || !data().syncConversations || !t || t.origin || t.private) return
  for (const peer of hub().peers) {
    if (!peer.permission.share) continue
    const links = hub().hosts.filter((h) => peerKey(h.peer) === peerKey(peer))
    const label = links.find((h) => h.project === t.project)
    if (!label && !links.some((h) => h.project === change.from)) continue
    void forward(
      peer,
      {
        type: 'space-label',
        thread: t.id,
        space: label?.id,
        previous: change.previous,
        updated: t.updated,
      },
      'space-label/' + t.id,
      t.id,
    ).catch(warn)
  }
})

// The pairing owns an opaque label. Project IDs, instructions, file names and
// routing preferences stay in the initiating profile. Any new task must be
// approved there, even when ordinary chat replies are allowed to auto-start.
function hostSpace(peer: PeerRef, key: string) {
  const host = hub().hosts.find((h) => sameLink(h, peer, key))
  return host && data().projects.find((p) => p.id === host.project)
}
function pairedSpace(peer: PeerRef, key: string) {
  return hub().rooms.find((r) => !r.closed && sameLink(r, peer, key))
}

export async function startSpaceLink(
  project: string,
  recipient: PeerRef,
  title: string,
  threads: string[],
) {
  const serial = generation
  const peer = addr(recipient)
  const source = data().projects.find((p) => p.id === project)
  if (!source || source.done) throw Error('请先打开一个进行中的项目。')
  if (!peer?.permission.share || !data().syncConversations) throw Error('请先允许向该设备同步对话。')
  const label = redactShare(title.trim())
  if (!label || label.length > 96) throw Error('请填写 96 字以内的接力名称。')
  const selected = new Set(threads)
  if (selected.size > 40) throw Error('一次最多补发 40 条历史对话。')
  const prior = hub().hosts.find((h) => h.project === project && peerKey(h.peer) === peerKey(peer))
  const link: SpaceHost = prior ?? { id: id(), project, peer: copyPeer(peer), at: time(), title: label }
  if (!prior) set((s) => ({ hosts: [link, ...s.hosts] }))
  try {
    await forward(peer, { type: 'space-share', space: link.id, title: link.title }, 'space/' + link.id)
  } catch (e) {
    if (!prior && serial === generation) await patch({ hosts: hub().hosts.filter((h) => h !== link) })
    throw e
  }
  let count = 0
  for (const key of [...selected].reverse()) {
    if (serial !== generation) return count
    if (!hostSpace(peer, link.id) || !addr(peer)?.permission.share || !data().syncConversations)
      throw Error('项目接力已暂停，部分任务可能已经发送。')
    const item = threadById(key)
    if (
      !item ||
      item.project !== project ||
      item.origin ||
      item.archived ||
      item.private ||
      !item.entries.length
    )
      continue
    await shareThread(peer, item)
    count++
  }
  return count
}

export async function endSpaceLink(link: SpaceLink) {
  const serial = generation
  const matches = (peer: PeerRef, key?: string) => key === link.id && peerKey(peer) === peerKey(link.peer)
  if (!hub().hosts.some((h) => matches(h.peer, h.id))) return
  const retired = hub().requests.filter((r) => matches(r.peer, r.space))
  const outgoing = hub().outgoing.filter((row) => {
    const packet = row.wire.body
    if (packet.type !== 'space-share' || !matches(row.peer, packet.space)) return true
    report(row.wire.id, { stage: 'stopped', note: '已停止项目接力。' })
    return false
  })
  await patch({
    hosts: hub().hosts.filter((h) => !matches(h.peer, h.id)),
    requests: hub().requests.filter((r) => !matches(r.peer, r.space)),
    outgoing,
  })
  if (serial !== generation || !addr(link.peer)) return
  await forward(link.peer, { type: 'space-end', space: link.id }, 'space/' + link.id)
  for (const r of retired) {
    if (serial !== generation) return
    await receipt(r.peer, r.id, '原设备已停止项目接力。')
  }
}

async function receiveSpace(
  peer: Peer,
  wire: Wire,
  packet: Extract<Message, { type: 'space-share' | 'space-end' }>,
) {
  const serial = generation
  const same = (s: RemoteSpace) => sameLink(s, peer, packet.space)
  const existing = hub().rooms.find(same)
  const closing = packet.type === 'space-end'
  if (!closing && existing?.closed) return receipt(peer, wire.id, '该项目接力入口已关闭。')
  const room: RemoteSpace = {
    id: packet.space,
    peer: copyPeer(peer),
    title: closing ? '' : packet.title,
    at: time(),
    closed: closing,
  }
  // A delayed retry of the old invitation cannot republish the label.
  const rooms = [room, ...hub().rooms.filter((r) => !same(r) && (!r.closed || r.at > time() - ttl))]
  const outgoing = hub().outgoing.filter((row) => {
    const body = row.wire.body
    if (!closing || body.type !== 'space-task' || !sameLink(room, row.peer, body.space)) return true
    report(row.wire.id, { stage: 'stopped', note: '对方已停止本项目的接力。' })
    return false
  })
  await patch({ rooms, outgoing })
  if (serial !== generation) return
  if (!closing && !existing) {
    toast(peer.name + ' 共享了项目「' + room.title + '」')
    remind('灵元设备接力', '有新项目可在项目空间中继续。', 'tasks')
  }
  await receipt(peer, wire.id, closing ? '已移除项目入口。' : '对方已收到项目入口。', 'confirmed')
}

export async function launchSpaceTask(
  link: SpaceLink,
  text: string,
  mode: HandOff['mode'],
  skill?: string,
) {
  if (!text.trim() || text.length > 60000) throw Error('请填写 1 至 60000 字的任务内容。')
  if (!pairedSpace(link.peer, link.id)) throw Error('对方已停止项目接力。')
  return forward(link.peer, {
    type: 'space-task',
    space: link.id,
    text: redactShare(text.trim()),
    mode,
    skill: skill || undefined,
  })
}
// Retire the controls on other screens without sending another snapshot.
// Existing text on those devices stays there. Each channel has its own queue.
export function stopSharing(t: Thread, peers = hub().peers) {
  for (const peer of peers) conversationAccess.forget(peerKey(peer))
  fileSender.revoke((g) => g.thread === t.id && peers.some((p) => peerKey(p) === g.target))
  if (t.origin || t.private || !t.entries.length) return
  for (const peer of peers) {
    if (!peer.permission.share) continue
    void forward(peer, { type: 'unavailable', thread: t.id }, 'thread/' + t.id).catch(warn)
  }
}
export async function shareRecent(ref: PeerRef, limit = 20, automatic = false) {
  if (!data().syncConversations) throw new Error('请先允许本机对话接力。')
  const peer = addr(ref)
  if (!peer?.permission.share) throw new Error('请先允许共享本机的新对话。')
  const list = data()
    .threads.filter((t) => !t.private && !t.origin && !t.archived && t.entries.length)
    .sort((a, b) => b.updated - a.updated)
    .slice(0, Math.min(limit, 20))
  if (!list.length) return 0
  const key = peerKey(peer)
  const owner = generation
  let sent = 0
  for (const original of list.reverse()) {
    const current = hub().peers.find((p) => peerKey(p) === key)
    if (
      owner !== generation ||
      !current?.permission.share ||
      !data().syncConversations ||
      (automatic && !current.permission.recent)
    )
      break
    const t = threadById(original.id)
    if (!t || t.private || t.archived || t.origin) continue
    await shareThread(current, t)
    sent++
  }
  return sent
}
function scheduleThread(tid: string, force = false) {
  if (!hub().loaded || !data().syncConversations) return
  const old = sentTimers.get(tid)
  if (old && !force) return
  if (old) clearTimeout(old)
  const serial = generation
  sentTimers.set(
    tid,
    setTimeout(
      () => {
        sentTimers.delete(tid)
        if (serial !== generation || !data().syncConversations) return
        const t = threadById(tid)
        if (!t || t.origin || t.private) return
        for (const peer of hub().peers) {
          if (!peer.permission.share) continue
          void shareThread(peer, t).catch((e) => set({ status: safeError(e) }))
        }
      },
      force ? 50 : 1350,
    ),
  )
}
window.addEventListener('lingyuan:thread', (event) => {
  const { threadId, final } = (event as CustomEvent<{ threadId: string; final: boolean }>).detail
  scheduleThread(threadId, final)
})
function rememberSnapshot(peer: Peer, body: Snapshot) {
  const tid = remoteId(peer, body.thread)
  const existing = threadById(tid)
  if (existing?.originAt && existing.originAt > body.updated) return
  const { entries, historyGaps } = joinLive(existing, body)
  const head = body.sharedPlan
  const anchor = head ? entries.findIndex((e) => e.id === head.origin) : -1
  if (head && anchor >= 0) entries[anchor] = { ...entries[anchor], plan: head.plan }
  for (const r of hub().reports.filter((r) => peerKey(r.peer) === peerKey(peer))) {
    if (r.key === renewing(body.thread) && r.thread === tid && !terminal(r.stage)) {
      report(r.id, { stage: 'confirmed', note: '原设备已更新对话，旧回复没有重发。' })
      continue
    }
    const next = progressFor(r, entries, tid)
    if (next) report(r.id, next)
  }
  const copy: Thread = {
    id: tid,
    created: body.created,
    updated: Math.min(Date.now() + 60000, body.updated),
    title: existing?.localAlias || body.title,
    localAlias: existing?.localAlias,
    originAt: body.updated,
    remoteSpace: (existing?.remoteSpaceAt ?? 0) > body.updated ? existing?.remoteSpace : body.space,
    remoteSpaceAt: Math.max(body.updated, existing?.remoteSpaceAt ?? 0),
    sharedPlan: anchor >= 0 ? undefined : head,
    historyEnabled: body.historyEnabled,
    entries,
    historyGaps,
    historyWait:
      existing?.historyWait && historyGaps.includes(existing.historyWait.before)
        ? existing.historyWait
        : undefined,
    origin: linkFor(peer, body.thread),
    originNode: body.sourceNode || existing?.originNode,
    archived: existing?.archived,
    pinned: existing?.pinned,
    mode: body.mode,
    skill: body.skill,
  }
  const sibling = copy.originNode
    ? data().threads.find((t) => t.id !== copy.id && sameTask(t, copy))
    : undefined
  if (sibling && !existing) {
    copy.localAlias = sibling.localAlias
    if (sibling.localAlias) copy.title = sibling.localAlias
    copy.pinned = sibling.pinned
    copy.archived = sibling.archived
  }
  copy.activity = activityFor(copy.entries, copy.updated, existing, sibling)
  replaceThread(copy)
  if (sibling && copy.activity !== sibling.activity)
    patchThread(sibling.id, () => ({ activity: copy.activity }))
  const pending = busy(copy)?.approval
  const inquiry = pendingQuestion(busy(copy))
  // A short operation can finish entirely between Android background polls.
  const last = entries.at(-1)
  const freshEnd =
    inBackground() &&
    !copy.archived &&
    !!last &&
    last.role === 'assistant' &&
    (last.state === 'done' || last.state === 'failed' || last.state === 'stopped') &&
    Math.abs(Date.now() - body.updated) < 180000 &&
    ![existing, sibling].some((t) => t?.entries.some((e) => e.id === last.id && e.state === last.state))
  if (
    inquiry &&
    pendingQuestion(busy(existing))?.id !== inquiry.id &&
    pendingQuestion(busy(sibling))?.id !== inquiry.id
  ) {
    toast(peer.name + ' 有任务需要补充信息')
    remind('灵元设备接力', '配对设备有一项任务正在等待回答。', 'thread', tid)
  } else if (
    pending &&
    busy(existing)?.approval?.id !== pending.id &&
    busy(sibling)?.approval?.id !== pending.id
  ) {
    toast(peer.name + ' 正在等待确认')
    remind('灵元设备接力', '有新的操作等待审核。', 'thread', tid)
  } else if (
    (busy(existing) || freshEnd) &&
    !busy(copy) &&
    (!sibling || !!busy(sibling) || (sibling.originAt || 0) < body.updated) &&
    (document.hidden || ui().thread !== tid)
  ) {
    remind('灵元设备接力', '配对设备上的任务已结束。点击查看结果。', 'thread', tid)
  }
}
function findRequest(originId: string) {
  return data().threads.find((t) => !t.origin && t.entries.some((e) => e.id === originId))
}
async function executeRequest(item: HandOff, confirmed = false) {
  if (item.renew !== undefined) throw Error('重新共享对话不会执行任务。')
  if (item.files) throw Error('文件申请仅可在本机核对清单，不能作为任务执行。')
  if (item.thread && !conversationAccess.allowed(item.peer, item.thread)) throw Error(shareHint)
  const existing = findRequest(item.id)
  if (existing) {
    if (!sameSubmission(existing, item)) throw Error('请求与原记录不符，请核对原设备。')
    await shareThread(item.peer, existing, true)
    return existing.id
  }
  const peer = addr(item.peer)
  if (!peer || !peer.permission.share || !data().syncConversations) throw new Error('该设备的同步已经关闭')
  const original = item.thread ? threadById(item.thread) : undefined
  if (item.thread && (!original || original.origin || original.private))
    throw new Error('原始对话已删除或停止共享。')
  const action = item.part && resolveStep(original, item.part)
  const project = item.space ? hostSpace(peer, item.space) : undefined
  if (item.space && (!confirmed || !project || project.done || item.thread))
    throw Error('请核对原项目和此设备的项目接力设置。已结项的项目需重新打开。')
  if (item.part && !action) throw new Error('原计划已变化，请拒绝这次旧请求，再让对方刷新。')
  const actor = action && original && currentActor(original, action.step)
  if (action && original) {
    if (missingSources(action.plan, action.step)) throw Error('请先在原计划重新选择缺少的资料。')
    if (action.sources.length && !confirmed) throw Error('计划需在本机确认使用文字资料。')
    if (usePlanJobs.getState().active[original.id])
      throw Error('本机正在执行这个计划，请稍后核对最新进度。')
    const message = planBlock(original, action.step) || actor?.problem
    if (message) throw Error(message)
  }
  const bound = actor
    ? actor.binding
    : selectConversation(original, project?.id ?? original?.project, undefined, true)
  if (!bound) throw new Error('原设备的对话方案不可用，请在本机检查模型、分组和令牌。')
  const tid = await submit({
    thread: original?.id,
    text: action?.text ?? item.text,
    planStep: action?.planStep,
    carryFiles: action ? false : undefined,
    files: item.excerpt
      ? [
          {
            id: id(),
            kind: 'file',
            name: '接力对话摘录',
            text: item.excerpt,
            size: new Blob([item.excerpt]).size,
            reuse: false,
          },
        ]
      : undefined,
    mode: action?.mode ?? original?.mode ?? item.mode,
    binding: bound,
    quiet: true,
    project: project?.id ?? original?.project,
    origin: peer.name,
    sentBy: peerKey(peer),
    skill: actor ? actor.skill?.id : original?.skill || item.skill,
    refId: item.id,
  })
  await saveLocal()
  if (tid) scheduleThread(tid, true)
  return tid
}
function addInbox(item: InboxItem) {
  // File contents live in separate encrypted chunks. Keep their index until
  // the user removes the copy, even when newer messages fill the text feed.
  let messages = 0
  const key = inboxKey(item)
  const entries = [{ ...item, read: false }, ...hub().inbox.filter((v) => inboxKey(v) !== key)]
  set({ inbox: entries.filter((v) => v.filename || ++messages <= 120) })
}
export async function markReceived(items: InboxItem[]) {
  const keys = new Set(items.map(inboxKey))
  if (!hub().inbox.some((v) => v.read === false && keys.has(inboxKey(v)))) return
  await patch({
    inbox: hub().inbox.map((v) => (v.read === false && keys.has(inboxKey(v)) ? { ...v, read: true } : v)),
  })
}
async function receipt(
  peer: PeerRef,
  ref: string,
  text: string,
  stage: Extract<Message, { type: 'notice' }>['stage'] = 'declined',
) {
  if (addr(peer)) await forward(peer, { type: 'notice', ref, text, stage })
}
window.addEventListener('lingyuan:unqueue', (event) => {
  const { entry, sender } = (event as CustomEvent<{ entry: string; sender: string }>).detail
  const p = hub().peers.find((peer) => peerKey(peer) === sender)
  if (p) void receipt(p, entry, '原设备已将这项要求从队列移除。', 'stopped').catch(warn)
})
export async function refreshThread(t: Thread) {
  if (!t.origin) return
  await forward(
    t.origin,
    { type: 'refresh', thread: t.origin.originalId, guidance: true },
    'refresh/' + t.origin.originalId,
  )
}
export async function loadEarlier(t: Thread, before: string) {
  const origin = t.origin
  if (!origin || t.sourceUnavailable || !t.historyGaps?.includes(before)) return
  if (!addr(origin)) throw new Error('原设备未连接，请检查配对状态。')
  const nonce = id()
  patchThread(t.id, () => ({ historyWait: { before, nonce, at: Date.now() } }))
  try {
    await forward(
      origin,
      { type: 'earlier', thread: origin.originalId, before, nonce },
      'previous/' + origin.originalId,
    )
    await saveLocal()
  } catch (e) {
    if (threadById(t.id)?.historyWait?.nonce === nonce)
      patchThread(t.id, () => ({ historyWait: undefined }))
    throw e
  }
}
function acceptHistory(peer: Peer, packet: Extract<Message, { type: 'history' }>) {
  const { snapshot, before, nonce } = packet
  const tid = remoteId(peer, snapshot.thread)
  const current = threadById(tid)
  if (
    !current?.origin ||
    current.sourceUnavailable ||
    current.created !== snapshot.created ||
    current.historyWait?.before !== before ||
    current.historyWait.nonce !== nonce
  )
    return
  if (snapshot.sourceNode && current.originNode && snapshot.sourceNode !== current.originNode) return
  const joined = joinEarlier(current, before, snapshot)
  if (!joined) return
  const { added, ...change } = joined
  const header = current.sharedPlan
  const recovered = header ? change.entries.findIndex((e) => e.id === header.origin) : -1
  if (header && recovered >= 0)
    change.entries[recovered] = { ...change.entries[recovered], plan: header.plan }
  patchThread(tid, () => ({ ...change, sharedPlan: recovered >= 0 ? undefined : header }))
  if (ui().thread === tid && added.length && !ui().draft && !document.hidden)
    show({ focusEntry: added.at(-1)!.id })
  toast(added.length ? '已取回 ' + added.length + ' 条较早的消息。' : '已与原设备核对，前面没有更多消息。')
}
export async function requestRecent(peer: PeerRef, limit: 5 | 10 | 20) {
  if (!data().syncConversations) throw new Error('请先开启本机任务接力。')
  return forward(peer, { type: 'request-recent', limit }, 'request-recent')
}
export async function requestPlanStep(thread: Thread, part: StepRequest) {
  const origin = thread.origin
  if (!origin || thread.sourceUnavailable || !addr(origin)) throw new Error('请重新连接原设备。')
  if (!data().syncConversations) throw new Error('请先开启本机任务接力。')
  if (threadById(thread.id)?.originAt !== part.seen) throw new Error('任务进度已变化，请重新查看。')
  return forward(origin, { type: 'run-step', thread: origin.originalId, part })
}
async function receiveStep(peer: Peer, wire: Wire, body: Extract<Message, { type: 'run-step' }>) {
  const task = threadById(body.thread)
  const part = resolveStep(task, body.part)
  if (!task || !part || busy(task) || Math.abs(Date.now() - wire.time) > 180000) {
    await receipt(peer, wire.id, '计划已变化、已执行或请求已过期，请刷新后再核对。')
    if (task && !task.origin) await shareThread(peer, task, true)
    return
  }
  if (
    hub().requests.some(
      (r) =>
        r.thread === body.thread && r.part?.origin === body.part.origin && r.part.step === body.part.step,
    )
  )
    return receipt(peer, wire.id, '原设备已收到这一步的请求，请等待确认。')
  await takeTask({
    id: wire.id,
    when: wire.time,
    peer: copyPeer(peer),
    thread: task.id,
    part: body.part,
    text: part.text,
    mode: part.mode,
  })
}
async function takeRecent(peer: Peer, wire: Wire, limit: 5 | 10 | 20) {
  if (!data().syncConversations || !peer.permission.share)
    return receipt(peer, wire.id, '该设备已关闭任务共享。')
  if (!data().threads.some((t) => !t.origin && !t.private && !t.archived && t.entries.length))
    return receipt(peer, wire.id, '原设备暂无可共享的本机任务。', 'confirmed')
  if (peer.permission.recent && Math.abs(Date.now() - wire.time) < 180000) {
    const serial = generation
    const sent = await shareRecent(peer, limit, true)
    if (serial === generation)
      await receipt(peer, wire.id, '原设备已安排发送 ' + sent + ' 条任务。', 'confirmed')
    return
  }
  if (hub().requests.some((r) => !!r.recent && peerKey(r.peer) === peerKey(peer)))
    return receipt(peer, wire.id, '已有同一设备的请求等待选择，请在原设备查看。')
  if (hub().requests.length >= 60) return receipt(peer, wire.id, '原设备的待接收列表已满。')
  const item: HandOff = {
    id: wire.id,
    when: wire.time,
    peer: copyPeer(peer),
    recent: limit,
    text: '想取回最近 ' + limit + ' 条任务。请在本机选择可以分享的对话。',
    mode: 'chat',
  }
  await patch({ requests: [item, ...hub().requests] })
  await receipt(peer, wire.id, '请在原设备选择要同步的对话。', 'waiting')
  toast(peer.name + ' 想取回已有任务')
  remind('灵元设备接力', '有设备请求同步已有任务，请选择可共享的对话。', 'tasks')
}

export async function finishRecent(item: HandOff, count: number) {
  if (
    !item.recent ||
    !hub().requests.some((r) => r.id === item.id && peerKey(r.peer) === peerKey(item.peer))
  )
    return
  const serial = generation
  await receipt(
    item.peer,
    item.id,
    count > 0 ? '原设备已选择 ' + count + ' 条任务，正在同步。' : '对方未分享已有对话。',
    count > 0 ? 'confirmed' : 'declined',
  )
  if (serial === generation) await patch({ requests: hub().requests.filter((r) => r.id !== item.id) })
}
export async function respond(item: HandOff, allow: boolean, selection?: DeckSelection) {
  const serial = generation
  if (item.renew !== undefined || hub().requests.some((r) => r.id === item.id && r.renew !== undefined))
    throw Error('请在原设备核对这次共享范围。')
  if (item.files || hub().requests.some((r) => r.id === item.id && r.files))
    throw Error('请先在原设备查看文件清单。')
  if (!hub().requests.some((r) => r.id === item.id && peerKey(r.peer) === peerKey(item.peer)))
    throw new Error('这次请求已经处理或撤回。')
  if (item.recent) {
    if (allow) throw new Error('请先选择可以分享的对话。')
    await finishRecent(item, 0)
    return
  }
  if (item.work) {
    let file: string | undefined
    if (allow) {
      const check = () => {
        if (
          serial !== generation ||
          !item.thread ||
          !conversationAccess.allowed(item.peer, item.thread) ||
          !hub().requests.includes(item)
        )
          throw Error(shareHint)
      }
      check()
      const payload = await packResult(item, selection)
      file = await sendFile(
        item.peer,
        payload.name,
        payload.mime,
        payload.bytes,
        undefined,
        undefined,
        undefined,
        check,
      )
    }
    if (serial !== generation) return
    await forward(item.peer, {
      type: 'notice',
      ref: item.id,
      file,
      stage: allow ? 'confirmed' : 'declined',
      text:
        item.work.kind === 'study'
          ? allow
            ? '所选学习卡片已发送，请从任务中核对并导入。'
            : '对方没有同意发送学习卡片。'
          : allow
            ? '已发送可编辑作品，请点击对话里的作品打开。'
            : '对方没有同意发送作品。',
    })
    if (serial === generation) await patch({ requests: hub().requests.filter((r) => r.id !== item.id) })
    return
  }
  const tid = allow ? await executeRequest(item, true) : undefined
  if (serial !== generation) return
  await patch({ requests: hub().requests.filter((r) => r.id !== item.id) })
  await receipt(
    item.peer,
    item.id,
    allow ? '已接受，任务将在原设备运行。' : '对方没有接受这次请求。',
    allow ? 'running' : 'declined',
  )
  return tid
}
function sameSubmission(t: Thread, item: HandOff) {
  return (
    (!item.thread || t.id === item.thread) &&
    conversationAccess.allowed(item.peer, t.id) &&
    t.entries.some((e) => e.id === item.id && e.role === 'user' && e.sentBy === peerKey(item.peer))
  )
}
async function takeTask(item: HandOff) {
  if (item.files || item.renew !== undefined) return
  const peer = addr(item.peer)
  if (!peer) return
  if (!peer.permission.share || !data().syncConversations) {
    await receipt(peer, item.id, '该设备已关闭任务同步。')
    return
  }
  const found = findRequest(item.id)
  if (found) {
    if (sameSubmission(found, item)) await shareThread(item.peer, found, true)
    return
  }
  if (hub().requests.some((i) => i.id === item.id)) return
  if (hub().requests.length >= 60) {
    await receipt(peer, item.id, '原设备待接收列表已满，请先处理已有请求。')
    return
  }
  if (item.skill && !builtin.some((s) => s.id === item.skill)) {
    await receipt(peer, item.id, '原设备没有这项内置技能，请更新灵元或选择通用助手。')
    return
  }
  if (item.space) {
    const project = hostSpace(peer, item.space)
    if (!project || project.done) return receipt(peer, item.id, '原设备已停止项目接力或项目已结项。')
  }
  if (
    !item.work &&
    !item.space &&
    !inBackground() &&
    peer.permission.autoStart &&
    (item.part
      ? !resolveStep(threadById(item.thread), item.part)?.sources.length
      : selectConversation(threadById(item.thread), undefined, undefined, true)) &&
    Math.abs(Date.now() - item.when) < 300000
  ) {
    try {
      await executeRequest(item)
      return
    } catch (e) {
      set({ status: safeError(e) })
    }
  }
  set({ requests: [item, ...hub().requests].slice(0, 60) })
  await receipt(peer, item.id, item.work ? '等待原设备确认分享作品。' : '等待对方确认是否执行。', 'waiting')
  toast(peer.name + (item.work ? ' 请求一份作品副本' : ' 请求在此设备处理任务'))
  remind('灵元设备接力', item.work ? '收到一份作品分享请求。' : '有新的任务等待你接收。', 'tasks')
}
async function processCommand(peer: Peer, wire: Wire, target: string, cmd: RemoteInput) {
  const thread = threadById(target)
  if (!thread || thread.origin || thread.private || !peer.permission.share || !data().syncConversations) {
    await receipt(peer, wire.id, '当前对话已停止共享。')
    await forward(peer, { type: 'unavailable', thread: target }, 'thread/' + target)
    return
  }
  const running = busy(thread)
  if (cmd.kind === 'reply') {
    return takeTask({
      id: cmd.id,
      thread: thread.id,
      mode: thread.mode || 'chat',
      peer: copyPeer(peer),
      text: cmd.text,
      when: wire.time,
    })
  }
  if (!running || running.id !== cmd.run || Math.abs(wire.time - Date.now()) > 180000) {
    await receipt(peer, wire.id, '操作已过期。请查看最新任务状态。')
    await shareThread(peer, thread, true)
    return
  }
  if (cmd.kind === 'stop') {
    stopEntry(thread, cmd.run)
    await receipt(peer, wire.id, '任务已停止。', 'stopped')
  } else if (cmd.kind === 'answer') {
    if (pendingQuestion(running)?.id !== cmd.id) {
      await receipt(peer, wire.id, '问题已回答或已过期，未重复提交。')
      scheduleThread(thread.id, true)
      return
    }
    await answerQuestion(thread, cmd.run, cmd.id, cmd.answer)
    await receipt(
      peer,
      wire.id,
      cmd.answer === null ? '已跳过问题。' : '原设备已收到补充，正在继续。',
      'confirmed',
    )
  } else if (cmd.kind === 'decision') {
    if (caseReview(running.approval)) {
      await receipt(peer, wire.id, caseHint)
      return
    }
    if (npmReview(running.approval)) {
      await receipt(peer, wire.id, reviewOnDesktop)
      return
    }
    if (cmd.allow && inBackground()) {
      await receipt(peer, wire.id, '手机在后台，未执行确认。请在手机中查看或回到前台后重试。')
      return
    }
    if (
      !peer.permission.review ||
      running.approval?.name === 'analyze_table' ||
      gitLocalOnly(running.approval?.name) ||
      mcpOperation(running.approval?.name) ||
      pythonLocalOnly(running.approval?.name) ||
      running.approval?.name === 'query_tasks' ||
      running.approval?.name === 'consult_team' ||
      running.approval?.name === 'search_project_chats' ||
      deliveryTool(running.approval?.name ?? '') ||
      running.approval?.name.startsWith('computer_') ||
      running.approval?.id !== cmd.id
    ) {
      await receipt(peer, wire.id, '此设备没有审核权限或请求已结束。')
      return
    }
    decide(thread, running.id, cmd.id, cmd.allow, cmd.note)
    await receipt(peer, wire.id, cmd.allow ? '已向原设备确认。' : '已拒绝此次操作。', 'confirmed')
  }
}
export async function withdrawRequest(peer: PeerRef, ref: string) {
  const original = hub().reports.find((r) => r.id === ref && peerKey(r.peer) === peerKey(peer))
  if (!original?.draft || !['waiting', 'sent'].includes(original.stage))
    throw new Error('仅可取回尚未执行的请求。')
  await forward(peer, { type: 'withdraw', ref })
  toast('已请求取回。原设备确认后，可在对话草稿或设备回执中找回内容。')
}
async function takeBack(peer: Peer, wire: Wire, ref: string) {
  if (Math.abs(Date.now() - wire.time) > 180000) return receipt(peer, wire.id, '取回请求已超时。')
  const match = hub().requests.find((r) => r.id === ref && peerKey(r.peer) === peerKey(peer))
  if (match?.files) return
  if (match) {
    set({ requests: hub().requests.filter((r) => r !== match) })
  } else {
    const t = findRequest(ref)
    const user = t?.entries.find(
      (m) => m.id === ref && m.role === 'user' && m.state === 'queued' && m.sentBy === peerKey(peer),
    )
    if (!t || !user || !dequeue(t.id, ref, false))
      return receipt(peer, wire.id, '消息已开始处理或不在队列，未撤回。')
  }
  await receipt(peer, wire.id, '已从原设备取回。', 'confirmed')
}
function restoreWithdrawn(peer: PeerRef, ref: string) {
  const original = hub().reports.find((r) => r.id === ref && peerKey(r.peer) === peerKey(peer))
  if (!original) return
  const restore =
    !!original.draft &&
    !ui().draft &&
    !ui().attachments.length &&
    ui().page === 'thread' &&
    ui().thread === original.thread
  if (restore) show({ draft: original.draft })
  report(ref, {
    stage: 'stopped',
    note: restore ? '已取回到输入框' : '已取回',
    draft: restore ? undefined : original.draft,
  })
}
function foregroundOnly(body: Message) {
  return (
    body.type === 'bundle' ||
    body.type === 'schedule' ||
    (body.type === 'command' && body.command.kind === 'answer')
  )
}
async function deliver(peer: Peer, wire: Wire) {
  const serial = generation
  const body = wire.body
  if (!addr(peer) || hub().noticed.includes(wire.id)) return
  const target = localTarget(body)
  if (target && !conversationAccess.allowed(peer, target))
    await conversationAccess.missing(peer, wire, target)
  else if (body.type === 'check-link') {
    // Cloud sends share a serial connection with delivery. A reply must not
    // hold up the receive loop, nor should a failed check block user messages.
    const source = addr(peer)
    if (source && Math.abs(Date.now() - wire.time) < 180000) {
      const access = permissionsFor(source, data().syncConversations)
      void transmit({
        peer: copyPeer(source),
        wire: { v: 1, id: id(), time: time(), body: { type: 'link-result', ref: wire.id, access } },
      }).catch(() => {})
    }
  } else if (body.type === 'link-result') acceptCheck(peer, body.ref, body.access)
  else if (body.type === 'space-share' || body.type === 'space-end') await receiveSpace(peer, wire, body)
  else if (body.type === 'space-label') {
    const t = threadById(remoteId(peer, body.thread))
    if (t?.origin && !t.sourceUnavailable && (t.remoteSpaceAt ?? t.originAt ?? 0) < body.updated)
      patchThread(t.id, () => ({
        remoteSpace: body.space,
        remoteSpaceAt: body.updated,
        originAt: t.originAt === body.previous ? body.updated : t.originAt,
      }))
  } else if (body.type === 'thread') rememberSnapshot(peer, body)
  else if (body.type === 'history') acceptHistory(peer, body)
  else if (body.type === 'earlier') {
    const t = threadById(body.thread)
    if (!t || t.origin || t.private || !data().syncConversations || !peer.permission.share) {
      await forward(peer, { type: 'unavailable', thread: body.thread }, 'thread/' + body.thread)
    } else {
      const index = t.entries.findIndex((m) => m.id === body.before)
      if (index < 0) await shareThread(peer, t, true)
      else {
        const snapshot = snapshotFor({ ...t, entries: t.entries.slice(0, index) }, peer, t)
        if (await fileSender.project(t, peer, snapshot, true)) {
          snapshot.sourceNode = hub().nodeId
          await forward(
            peer,
            { type: 'history', snapshot, before: body.before, nonce: body.nonce },
            'history/' + body.thread + '/' + body.before,
          )
        }
      }
    }
  } else if (body.type === 'refresh') {
    const t = threadById(body.thread)
    if (!t || t.origin || t.private || !data().syncConversations || !peer.permission.share)
      await forward(peer, { type: 'unavailable', thread: body.thread }, 'thread/' + body.thread)
    else {
      await shareThread(peer, t)
      if (body.renew) await receipt(peer, wire.id, '这条对话已经重新共享。', 'confirmed')
    }
  } else if (body.type === 'unavailable') {
    const tid = remoteId(peer, body.thread)
    if (threadById(tid)?.origin) {
      patchThread(tid, () => ({
        sourceUnavailable: true,
        needsShare: body.renew,
        historyWait: undefined,
      }))
      // A later manual re-share must not revive an old queued instruction.
      const stale = hub().outgoing.filter(
        (o) =>
          peerKey(o.peer) === peerKey(peer) &&
          localTarget(o.wire.body) === body.thread &&
          o.wire.body.type !== 'refresh',
      )
      if (stale.length) {
        set({ outgoing: hub().outgoing.filter((o) => !stale.includes(o)) })
        for (const o of stale)
          report(o.wire.id, { stage: 'declined', note: '共享已停止，请核对后重新发送。' })
      }
    }
  } else if (body.type === 'run-step') await receiveStep(peer, wire, body)
  else if (body.type === 'request-recent') await takeRecent(peer, wire, body.limit)
  else if (body.type === 'schedule') await receivePlan(peer, body)
  else if (body.type === 'request-files') await fileSender.take(peer, wire, body)
  else if (body.type === 'request-work') {
    const work = ownedResult(body.thread, body.entry, body.work)
    if (!work) await receipt(peer, wire.id, '该作品已移除或不再共享。')
    else
      await takeTask({
        id: wire.id,
        peer: copyPeer(peer),
        thread: body.thread,
        when: wire.time,
        text:
          work.kind === 'study'
            ? '申请取回学习卡组《' + work.title + '》中的问答'
            : '申请取回《' + work.title + '》的可编辑副本',
        mode: 'chat',
        work: { ...work, entry: body.entry },
      })
  } else if (body.type === 'withdraw' && body.files) await fileSender.withdraw(peer, body.ref, body.files)
  else if (body.type === 'withdraw') await takeBack(peer, wire, body.ref)
  else if (body.type === 'command') await processCommand(peer, wire, body.thread, body.command)
  else if (body.type === 'launch' || body.type === 'handoff' || body.type === 'space-task')
    await takeTask({
      id: wire.id,
      space: body.type === 'space-task' ? body.space : undefined,
      text: body.text,
      excerpt: body.type === 'handoff' ? body.excerpt : undefined,
      mode: body.mode,
      skill: body.skill,
      when: wire.time,
      peer: copyPeer(peer),
    })
  else if (body.type === 'notice' || body.type === 'note') {
    const title = body.type === 'note' ? body.title : '任务反馈'
    if (body.type === 'notice') {
      const record = hub().reports.find((r) => r.id === body.ref && peerKey(r.peer) === peerKey(peer))
      if (record?.files) await fileReceiver.notice(peer, body)
      else if (
        record &&
        body.stage &&
        ['waiting', 'running', 'stopped', 'declined', 'confirmed'].includes(body.stage)
      ) {
        if (!terminal(record.stage)) {
          const file = record.work && body.stage === 'confirmed' ? body.file : undefined
          report(record.id, { stage: body.stage, note: short(body.text, 120), file })
          if (file) remind('灵元设备接力', '申请的作品已送达。点击查看。', 'thread', record.thread)
          if (record.withdraws && body.stage === 'confirmed') restoreWithdrawn(peer, record.withdraws)
        }
      } else addInbox({ id: wire.id, peer: copyPeer(peer), when: wire.time, text: body.text, title })
      if (!record?.files) toast(peer.name + ' · ' + short(body.text, 90))
    } else {
      addInbox({
        id: wire.id,
        peer: copyPeer(peer),
        when: wire.time,
        text: body.text,
        title,
        excerpt: body.excerpt,
      })
      if (body.excerpt) {
        await persist()
        if (serial === generation)
          await receipt(peer, wire.id, '摘录已送达设备的接收记录，未启动任务。', 'confirmed')
      }
      remind('灵元设备接力', '收到一条新留言。', 'link')
    }
  } else if (body.type === 'bundle') await receiveFile(peer, wire, body)
  if (serial !== generation) return
  await saveLocal()
  if (serial !== generation) return
  await patch({ noticed: [wire.id, ...hub().noticed].slice(0, 4096) })
}
function dispatch(peer: Peer, wire: Wire, slot?: string) {
  if (wire.body.type === 'slide-live') {
    receiveSlide(peer, wire.body, wire.id, wire.time, slot)
    return Promise.resolve()
  }
  const serial = generation
  const op = delivery.then(async () => {
    if (serial === generation) await deliver(peer, wire)
    else throw new Error('账号已切换，已暂停接收。')
  })
  delivery = op.catch(() => {})
  return op
}
function linkedTask(peer: Peer | undefined, tid?: string) {
  if (!tid || !peer?.permission.share || !data().syncConversations) return
  const task = threadById(tid)
  if (task && !task.origin && !task.private) return task
}
function notifyTaskFile(t: Thread) {
  toast('收到任务文件 · ' + short(t.title, 24))
  remind('灵元设备接力', '配对设备为一条对话发来了文件。', 'thread', t.id)
}
function noticeLocalFile(peer: Peer | undefined, packet: Packet) {
  const seen = 'file/' + packet.id
  if (packet.kind !== 'file' || hub().noticed.includes(seen)) return
  const t = linkedTask(peer, packet.ref)
  if (!t) return
  void patch({ noticed: [seen, ...hub().noticed].slice(0, 4096) }).catch(warn)
  notifyTaskFile(t)
}
async function onLocal() {
  if (!hub().loaded) return
  if (inBackground() && !standbyActive()) return
  refreshPeers()
  const { host, room, pc } = local()
  if (isDesktop && host?.active) {
    for (const m of host.packets) {
      if (m.kind === 'file' && m.from === 'phone' && m.ref)
        noticeLocalFile(
          hub().peers.find((p) => p.channel === 'lan' && p.device === m.deviceId),
          m,
        )
      if (m.kind !== 'chat' || m.from !== 'phone' || hub().noticed.includes(m.id)) continue
      const p = hub().peers.find((p) => p.channel === 'lan' && p.device === m.deviceId)
      const wire = parseWire(m.text)
      if (p && wire?.id === m.id) await dispatch(p, wire, m.ref)
    }
  } else if (pc && room) {
    const p = hub().peers.find((p) => p.channel === 'lan' && p.device === pc.id)
    if (p)
      for (const m of room.items) {
        if (m.kind === 'file' && m.from === 'desktop' && m.ref) noticeLocalFile(p, m)
        if (m.kind !== 'chat' || m.from !== 'desktop' || hub().noticed.includes(m.id)) continue
        const wire = parseWire(m.text)
        if (wire && inBackground() && foregroundOnly(wire.body)) continue
        if (wire?.id === m.id) await dispatch(p, wire, m.ref)
      }
  }
  if (pc && room?.cursor && local().pc?.id === pc.id) didReceive('lan', room.cursor)
  if (hub().outgoing.some((o) => o.peer.channel === 'lan')) void drain().catch(warn)
}
window.addEventListener('lingyuan:local-update', () => {
  void onLocal().catch(warn)
})
registerRemoteHandler(
  async (origin, command) => {
    const peer = addr(origin)
    if (!peer) throw new Error('原设备未连接。请先恢复配对，或复制到本机继续。')
    if (command.kind === 'reply' && command.text.length > 60000)
      throw new Error('跨设备回复请控制在 6 万字以内。')
    await forward(peer, { type: 'command', thread: origin.originalId, command })
  },
  (tid, sender) =>
    !!linkedTask(
      hub().peers.find((peer) => peerKey(peer) === sender),
      tid,
    ),
)
export async function handOffText(peer: Peer, tid: string, text: string) {
  const t = threadById(tid)
  if (
    !t ||
    t.origin ||
    t.private ||
    t.archived ||
    !data().syncConversations ||
    !addr(peer)?.permission.share
  )
    throw Error('请先核对原对话和配对设备的共享范围。')
  const content = redactShare(text.trim())
  if (!content || content.length > 36000) throw Error('请先把摘录整理到 1 至 36,000 字符内。')
  return forward(peer, { type: 'note', title: '对话摘录', text: content, excerpt: true }, undefined, tid)
}
export async function handOver(
  peer: Peer,
  tid: string,
  text: string,
  excerpt: string,
  mode: HandOff['mode'],
  skill?: string,
) {
  const t = threadById(tid)
  if (!t || t.origin || t.private || !data().syncConversations || !addr(peer)?.permission.share)
    throw new Error('原对话或目标设备已停止共享。')
  const body: Message = {
    type: 'handoff',
    mode,
    text: redactShare(text.trim()),
    excerpt: redactShare(excerpt.trim()),
    skill: skill || undefined,
  }
  if (
    !body.text ||
    body.text.length > 14000 ||
    !body.excerpt ||
    body.excerpt.length > 36000 ||
    JSON.stringify(body).length > 180000
  )
    throw new Error('请核对要求和对话摘录，过长的内容可以先精简。')
  return forward(peer, body, undefined, tid)
}
export async function newRemoteTask(
  peer: Peer,
  text: string,
  mode: HandOff['mode'] = 'chat',
  skill?: string,
) {
  if (!text.trim() || text.length > 60000) throw new Error('任务内容应为 1 到 60000 字')
  return forward(peer, { type: 'launch', mode, text: redactShare(text.trim()), skill: skill || undefined })
}
export async function requestWork(thread: Thread, entry: string, work: string) {
  const origin = thread.origin
  if (threadById(thread.id)?.needsShare) throw Error(shareHint)
  if (!origin || !thread.entries.find((e) => e.id === entry)?.sharedWorks?.some((a) => a.id === work))
    throw new Error('这份作品当前不可用。')
  if (hub().reports.some((r) => r.thread === thread.id && r.work === work && !terminal(r.stage)))
    throw new Error('已经申请，正在等待原设备确认。')
  await forward(origin, { type: 'request-work', thread: origin.originalId, entry, work })
  toast('已申请取回，原设备确认后可打开。')
}
export async function openSharedWork(record: DispatchRecord) {
  const serial = generation
  if (!record.file || !record.work) throw new Error('请等待原设备发送作品。')
  const copy = await importResult(
    record.peer,
    record.file,
    async () => {
      const item = hub().inbox.find(
        (i) =>
          i.id === record.file &&
          peerKey(i.peer) === peerKey(record.peer) &&
          i.filename?.endsWith('.lywork'),
      )
      if (!item) throw new Error('作品已从收件箱移除，可重新申请。')
      return openReceivedFile(item)
    },
    record.imported,
  )
  if (serial !== generation) return
  report(record.id, { imported: copy })
  await persist()
  if (serial === generation) return copy
}

export async function receivedDeck(record: DispatchRecord) {
  const serial = generation
  const file = record.file
  if (record.stage !== 'confirmed' || !file || !record.work) throw Error('请等待原设备发送卡片。')
  let bytes: Uint8Array
  if (record.peer.channel === 'lan') bytes = await downloadLocal(record.peer.device, file)
  else {
    const item = hub().inbox.find(
      (i) =>
        i.id === file && peerKey(i.peer) === peerKey(record.peer) && i.filename?.endsWith('.lycards.json'),
    )
    if (!item) throw Error('卡片文件已从收件箱移除，可以重新申请。')
    bytes = await openReceivedFile(item)
  }
  if (serial !== generation) throw Error('资料空间已切换。')
  const { inspectCopy } = await import('../study/handoff')
  return inspectCopy(bytes)
}
export async function rememberDeck(record: DispatchRecord, deck: string) {
  const evidence = hub().reports.find(
    (r) =>
      r.id === record.id &&
      r.file === record.file &&
      r.thread === record.thread &&
      peerKey(r.peer) === peerKey(record.peer),
  )
  if (!evidence) return
  report(record.id, { importedDeck: deck })
  await persist()
}

function schedulePoll(ms?: number) {
  clearTimeout(pollTimer)
  if (!data().sync || !hub().loaded || !account().snapshot?.profile) return
  if (inBackground() && !ms) return
  const delay = hub().online ? (document.hidden ? 9400 : ui().page === 'link' ? 2100 : 4900) : 17000
  pollTimer = setTimeout(() => void pollCloud(), ms ?? delay)
}
export async function setCloudEnabled(enabled: boolean, newName?: string) {
  const profile = account().snapshot?.profile
  if (enabled && !profile) throw new Error('请先登录灵元账号')
  if (newName?.trim()) await patch({ name: newName.trim().slice(0, 48) })
  update({ sync: enabled })
  await saveLocal()
  if (enabled) await pollCloud()
  else {
    client.disconnect()
    clearTimeout(pollTimer)
    set({ cloud: undefined, online: false, busy: false, problem: '' })
    refreshPeers()
  }
}
export async function pollCloud() {
  if (loop) return loop
  if (inBackground() && (!standbyActive() || waitingForApp())) return
  const profile = account().snapshot?.profile
  if (!hub().loaded || !profile || !data().sync || scope() !== 'account-' + profile.id) return
  const serial = generation
  const run = async () => {
    try {
      if (!client.state) {
        set({ busy: true })
        const state = await client.connect({
          userId: profile.id,
          platform: isAndroid ? 'android' : 'desktop',
          name: hub().name || appName,
        })
        if (serial !== generation || !data().sync) return
        set({ cloud: state, online: true })
        refreshPeers()
      }
      const before = hub().cloud
      const value = await client.poll(async (delivery) => {
        if (serial !== generation || !data().sync) return false
        if (inBackground() && !standbyActive()) return false
        set({ cloud: client.state || undefined })
        refreshPeers()
        const peer = hub().peers.find(
          (p) => p.channel === 'account' && p.device === delivery.from && p.linkId === delivery.linkId,
        )
        const wire = parseWire(delivery.text)
        if (wire && peer && wire.id === delivery.id && inBackground() && foregroundOnly(wire.body))
          return false
        if (wire && peer && wire.id === delivery.id) await dispatch(peer, wire)
      })
      if (serial !== generation || !data().sync) return
      set({ cloud: value, online: true, lastSync: Date.now(), problem: '' })
      if (!value.held) didReceive('account', String(value.cursor))
      if (value.held && inBackground() && standbyActive() && !waitingForApp()) {
        holdForApp()
        remind('灵元设备接力', '有文件或日程待接收，请回到灵元继续。', 'link')
      }
      if (value.rejected.length)
        set({ status: '有 ' + value.rejected.length + ' 条消息的配对身份无法核实，未导入。' })
      refreshPeers()
      const invitation = value.invites.find(
        (i) => i.to === value.selfId && !before?.invites.some((p) => p.id === i.id),
      )
      if (invitation) {
        toast('收到设备配对请求，请核对两端校验码。')
        remind('灵元设备接力', '收到新的配对请求。', 'link')
      }
      void drain().catch(warn)
      schedulePoll(value.more || (value.held && !inBackground()) ? 140 : undefined)
    } catch (error) {
      if (serial !== generation || !data().sync) return
      set({ problem: safeError(error), online: false })
      refreshPeers()
      if (error instanceof CloudError && (error.code === 'identity' || error.code === 'access'))
        client.disconnect()
      schedulePoll()
    } finally {
      if (serial === generation) set({ busy: false })
    }
  }
  loop = run().finally(() => {
    if (serial === generation) loop = undefined
  })
  return loop
}
export async function inviteCloud(deviceId: string, pub: string) {
  await client.invite(deviceId, undefined, pub)
  set({ cloud: client.state || undefined })
  schedulePoll(900)
}
export async function answerCloud(request: string, allow: boolean, pub: string) {
  await client.answer(request, allow, undefined, pub)
  set({ cloud: client.state || undefined })
  await pollCloud()
}
export async function forgetDevice(deviceId: string) {
  await client.forget(deviceId)
  stopStandby()
  set({ cloud: client.state || undefined })
  refreshPeers()
  if (hub().cloud) reconcilePairings('account', hub().peers)
}
export async function removeDevice() {
  await client.removeDevice()
  await setCloudEnabled(false)
  reconcilePairings('account', [])
}
export async function initHub() {
  const serial = generation
  const saved = await readData(storeName(), blank())
  appName = (await platform.deviceName?.().catch(() => '')) || (isAndroid ? '灵元手机' : '灵元电脑')
  if (serial !== generation) return
  await startPlanLinks({
    canSend: (p) => !!addr(p),
    emit: async (p, msg) => {
      if (serial !== generation) throw new Error('账号已切换')
      await forward(p, msg, 'schedule/' + msg.link)
    },
  }).catch(warn)
  if (serial !== generation) return
  const repaired = new Set(repairedTasks())
  if (!saved.fileAudience) conversationAccess.start(saved.known || [])
  const outgoing = (saved.outgoing || []).filter((item) => {
    const body = item.wire.body
    if (!saved.fileAudience && (body.type === 'thread' || body.type === 'history')) {
      const packet = body.type === 'thread' ? body : body.snapshot
      protectQueued(packet, threadById(packet.thread))
    }
    return body.type === 'thread'
      ? !repaired.has(body.thread)
      : body.type === 'history'
        ? !repaired.has(body.snapshot.thread)
        : true
  })
  set({
    ...blank(),
    ...saved,
    hosts: (saved.hosts ?? []).filter((h) => data().projects.some((p) => p.id === h.project)),
    outgoing,
    loaded: true,
    name: saved.name || appName,
    nodeId: saved.nodeId || id(),
  })
  if (!saved.nodeId || !saved.fileAudience || repaired.size) await persist()
  if (serial !== generation) return
  await expireQueue()
  await onLocal()
  void pollCloud()
}
function reset() {
  generation++
  conversationAccess.reset()
  cancelChecks()
  stopPlanLinks()
  loop = undefined
  sending = undefined
  client.disconnect()
  clearTimeout(pollTimer)
  for (const timeout of sentTimers.values()) clearTimeout(timeout)
  sentTimers.clear()
  restoreSent.clear()
  rosters.clear()
  set(initial(), true)
}
window.addEventListener('lingyuan:scope-leave', reset)
window.addEventListener('lingyuan:sign-out', reset)
let lastResume = 0
let resumedInBackground = false
function resumeSync() {
  if (inBackground() && !standbyActive()) return
  if (!hub().loaded || (resumedInBackground === inBackground() && Date.now() - lastResume < 900)) return
  resumedInBackground = inBackground()
  lastResume = Date.now()
  void resumeLocal().catch(warn)
  if (isAndroid && !document.hidden) void onLocal().then(drain).catch(warn)
  void pollCloud()
}
bindStandby(
  () => hub().loaded && hub().peers.some((p) => p.permission.share),
  resumeSync,
  async (minutes, signal) => {
    const channels = new Set(
      hub()
        .peers.filter((p) => p.permission.share)
        .map((p) => p.channel),
    )
    const pending: Promise<RelaySource>[] = []
    if (channels.has('lan')) pending.push(watchPC(minutes, signal))
    if (channels.has('account') && data().sync) pending.push(client.watch(minutes, signal))
    const sources = (await Promise.allSettled(pending)).flatMap((r) =>
      r.status === 'fulfilled' ? [r.value] : [],
    )
    const current = new Set(
      hub()
        .peers.filter((p) => p.permission.share)
        .map((p) => p.channel),
    )
    return { sources: sources.filter((s) => current.has(s.channel)), expected: current.size }
  },
)
platform.onResume?.(resumeSync)
window.addEventListener('online', resumeSync)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resumeSync()
})
useAccount.subscribe((s, p) => {
  if (s.online && s.snapshot?.profile && (!p.online || p.snapshot?.profile?.id !== s.snapshot.profile.id))
    void pollCloud()
})

async function dropFileParts(peer: PeerRef, file: string, total: number, owner: string) {
  const key = peerKey(peer) + '/' + file
  for (let i = -2; i < total; i++) await writeData(fileName(key, i, owner), null)
}
async function receiveFile(peer: Peer, wire: Wire, part: Extract<Message, { type: 'bundle' }>) {
  const serial = generation
  const prefix = scope()
  if (part.request && !fileReceiver.partRecord(peer, part)) return
  if (
    !part.request &&
    hub().reports.some((r) => r.files?.offer.ticket === part.id && peerKey(r.peer) === peerKey(peer))
  )
    return
  const key = peerKey(peer) + '/' + part.id
  const path = (part: number) => fileName(key, part, prefix)
  const current = await readData(path(-1), { seen: [] as number[] })
  if (part.request && (serial !== generation || !fileReceiver.partRecord(peer, part))) return
  if (!part.request || !current.seen.includes(part.part)) await writeData(path(part.part), part.body)
  const seen = Array.from(new Set([...current.seen, part.part]))
  await writeData(path(-1), { seen })
  if (part.request) {
    if (seen.length === part.total) await writeData(path(-2), part.total)
    if (serial === generation && !fileReceiver.progress(peer, part, seen.length))
      await dropFileParts(peer, part.id, part.total, prefix)
    return
  }
  if (seen.length === part.total) {
    await writeData(path(-2), part.total)
    if (serial !== generation) return
    const t = linkedTask(addr(peer), part.thread)
    addInbox({
      id: part.id,
      thread: t?.id,
      peer: copyPeer(peer),
      when: wire.time,
      title: part.title.slice(0, 180),
      text: '',
      filename: part.title.slice(0, 180),
      size: part.size,
      mime: part.mime.slice(0, 140),
    })
    if (t) notifyTaskFile(t)
    else {
      toast('收到文件 ' + short(part.title, 34))
      remind('灵元设备接力', '收到一个新文件。', 'link')
    }
  }
}
export async function openReceivedFile(item: InboxItem) {
  const owner = scope()
  const key = inboxKey(item)
  const total = await readData(fileName(key, -2, owner), 0)
  if (!total || !item.size) throw new Error('文件没有完整接收')
  const bytes = new Uint8Array(item.size)
  let cursor = 0
  for (let i = 0; i < total; i++) {
    const chunk = base64Decode(await readData(fileName(key, i, owner), ''))
    bytes.set(chunk, cursor)
    cursor += chunk.length
  }
  if (owner !== scope()) throw new Error('账号已切换。')
  if (cursor !== bytes.length) throw new Error('文件没有完整接收')
  return bytes
}
export async function removeReceived(item: InboxItem) {
  const owner = scope()
  if (item.filename) {
    const key = inboxKey(item)
    const total = await readData(fileName(key, -2, owner), 0)
    for (let i = -2; i < total; i++) await writeData(fileName(key, i, owner), null)
  }
  if (owner !== scope()) return
  await patch({ inbox: hub().inbox.filter((v) => inboxKey(v) !== inboxKey(item)) })
}
export async function sendText(peer: PeerRef, text: string, title = '收到一段文字') {
  if (!text.trim() || text.length > 60000) throw new Error('一次可发送 1 到 60000 字')
  await forward(peer, { type: 'note', title, text: redactShare(text) })
}
export async function sendFile(
  peer: PeerRef,
  title: string,
  mime: string,
  bytes: Uint8Array,
  progress?: (sent: number, total: number) => void,
  remoteTask?: string,
  control?: FileSendControl,
  check?: () => void,
) {
  if (!bytes.length || bytes.length > MAX_TRANSFER) throw new Error('当前单个文件需在 16 MB 以内。')
  if (!addr(peer) || !peersNow().some((p) => peerKey(p) === peerKey(peer)))
    throw new Error('接收设备的配对已变化，请重新选择。')
  const task = remoteTask ? threadById(remoteTask) : undefined
  const thread = task?.origin?.originalId
  if (
    remoteTask &&
    (!task?.origin || task.sourceUnavailable || peerKey(task.origin) !== peerKey(peer) || !addr(peer))
  )
    throw new Error('原设备连接已变化，请回到对话重新选择。')
  const fid = control?.ticket ?? id()
  if (peer.channel === 'lan') {
    check?.()
    control?.check()
    await localSend(peer.device, {
      id: fid,
      kind: 'file',
      ref: thread,
      filename: title,
      title,
      mime,
      text: '',
      base64: base64Encode(bytes),
    })
    if (control) await control.checkpoint(1)
    return fid
  }
  const w = CHUNK,
    total = Math.ceil(bytes.length / w)
  if (!hub().online) throw new Error('请先连接账号设备服务。')
  const serial = generation
  for (let i = control?.upload.sent ?? 0; i < total; i++) {
    if (serial !== generation || !addr(peer)) throw new Error('配对已更改，停止发送')
    check?.()
    control?.check()
    const body: Message = {
      type: 'bundle',
      request: control?.request,
      thread,
      title,
      mime,
      id: fid,
      part: i,
      total,
      size: bytes.length,
      body: base64Encode(bytes.slice(i * w, (i + 1) * w)),
    }
    await transmit({
      peer,
      wire: {
        v: 1,
        id: control?.upload.parts[i] ?? id(),
        time: control?.upload.at ?? time(),
        body,
      },
    })
    if (control) await control.checkpoint(i + 1)
    progress?.(i + 1, total)
  }
  return fid
}

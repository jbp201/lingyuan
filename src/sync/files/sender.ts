import { data, threadById, toast, warn } from '../../core/app'
import type { Thread } from '../../core/types'
import type { FileSet } from '../../delivery/files'
import type { HubState } from '../coordinator'
import {
  copyPeer,
  peerKey,
  redactShare,
  type HandOff,
  type Message,
  type PeerRef,
  type Snapshot,
  type Wire,
} from '../wire'
import {
  archiveName,
  CHUNK,
  OFFER_MS,
  expires,
  fileLabel,
  sameClaim,
  type FileAudience,
  type FileClaim,
  type FileGrant,
  type FileRequest,
  type FileSendControl,
  type FileUpload,
} from './protocol'
import { advertise, currentSet, eligibleSets, identical, reviewSet } from './source'
import { archiveProof, makeArchive } from './archive'
import { remind } from '../../core/notifications'

export type RelayPort = {
  state: () => HubState
  set: (next: Partial<HubState>) => void
  generation: () => number
  persist: () => Promise<void>
  forward: (peer: PeerRef, body: Message) => Promise<string>
  ready: (peer: PeerRef) => boolean
}
type SenderPort = RelayPort & {
  transfer: (peer: PeerRef, name: string, bytes: Uint8Array, control: FileSendControl) => Promise<string>
}
export const matching = (a: HandOff, b: HandOff) =>
  a.id === b.id &&
  peerKey(a.peer) === peerKey(b.peer) &&
  !!a.files &&
  !!b.files &&
  sameClaim(a.files, b.files) &&
  a.files.revision === b.files.revision

const stale = () => Error('申请已过期、已处理或共享范围有变，请重新申请。')
type Audience = Pick<FileAudience, 'target' | 'thread'>
const visible = (thread: Thread | undefined) =>
  !!thread && !thread.private && !thread.origin && data().syncConversations

export function createFileSender(port: SenderPort) {
  const { state, set, persist, forward, ready, generation } = port
  const wasSent = (claim: Audience) => {
    const origin = threadById(claim.thread)
    return (
      visible(origin) &&
      state().fileAudience.some(
        (a) => a.thread === claim.thread && a.target === claim.target && a.created === origin?.created,
      )
    )
  }
  const available = (grant: FileGrant, when: number) =>
    when >= grant.offer.until - OFFER_MS - 120000 &&
    threadById(grant.thread)?.created === grant.created &&
    expires(when, grant.offer) > Date.now() &&
    wasSent(grant)
  function published(peer: PeerRef, thread: string, created: number) {
    const origin = threadById(thread)
    if (!origin || origin.created !== created || !visible(origin) || !ready(peer)) return
    const target = peerKey(peer)
    const rest = state().fileAudience.filter((a) => a.thread !== thread || a.target !== target)
    set({ fileAudience: [{ thread, target, created: origin.created }, ...rest].slice(0, 1024) })
  }
  const inProgress = (request: HandOff) => state().requests.find((r) => matching(request, r))
  const active = (request: HandOff) => {
    const row = inProgress(request)
    if (
      !row?.files ||
      row.files.target !== peerKey(row.peer) ||
      !available(row.files, row.when) ||
      !ready(row.peer)
    )
      throw stale()
    return row
  }
  const reply = async (
    peer: PeerRef,
    ref: string,
    text: string,
    stage: 'waiting' | 'stopped' | 'declined' = 'declined',
  ) => forward(peer, { type: 'notice', ref, text, stage })
  function revoke(test: (g: Audience) => boolean, notify = true) {
    const { grants, requests, fileAudience } = state()
    if (!fileAudience.length && !grants.length && !requests.some((r) => r.files)) return
    const threads = new Map(data().threads.map((t) => [t.id, t]))
    const valid = (g: FileAudience) => {
      const thread = threads.get(g.thread)
      return !test(g) && visible(thread) && thread?.created === g.created
    }
    const audience = fileAudience.filter(valid)
    const keep = grants.filter((g) => valid(g) && g.offer.until > Date.now())
    const pending = requests.filter((r) => !r.files || (!test(r.files) && available(r.files, r.when)))
    if (
      keep.length === grants.length &&
      pending.length === requests.length &&
      audience.length === fileAudience.length
    )
      return
    set({ grants: keep, requests: pending, fileAudience: audience })
    void persist().catch(warn)
    if (notify)
      for (const row of requests) {
        if (
          !row.files ||
          pending.includes(row) ||
          !state().peers.some((p) => peerKey(p) === peerKey(row.peer))
        )
          continue
        void reply(row.peer, row.id, '申请已过期或原设备停止了共享。', 'stopped').catch(warn)
      }
  }
  async function project(thread: Thread, peer: PeerRef, packet: Snapshot, refresh = false) {
    const serial = generation()
    const target = peerKey(peer)
    const eligible = () => !refresh || wasSent({ target, thread: thread.id })
    if (!eligible()) return true
    const rows = await eligibleSets(thread, packet)
    if (
      serial !== generation() ||
      !eligible() ||
      !visible(thread) ||
      threadById(thread.id) !== thread ||
      !ready(peer)
    )
      return false
    if (rows.length) {
      const pending = state().requests.flatMap((r) => (r.files ? [r.files] : []))
      set({ grants: advertise(packet, peerKey(peer), rows, state().grants, pending) })
    }
    return true
  }
  // Claim the one-time ticket before yielding. A source request never enters
  // the task runner or the ordinary auto-start / peer-review approval path.
  async function take(peer: PeerRef, wire: Wire, request: FileRequest) {
    const { grants, requests } = state()
    const target = peerKey(peer)
    const grant = grants.find((g) => g.target === target && sameClaim(g, request))
    if (requests.some((r) => r.id === wire.id)) return
    if (!grant || !ready(peer) || !available(grant, wire.time) || wire.time > Date.now() + 120000)
      return reply(peer, wire.id, '这份交付已更新或停止共享，请刷新后再申请。')
    if (requests.length >= 60) return reply(peer, wire.id, '原设备待接收列表已满。')
    const row: HandOff = {
      peer: copyPeer(peer),
      id: wire.id,
      when: wire.time,
      thread: grant.thread,
      mode: 'chat',
      files: grant,
      text: '申请' + fileLabel(grant.offer) + ' · ' + grant.offer.count + ' 个文件，需你核对并确认。',
    }
    set({ grants: grants.filter((g) => g !== grant), requests: [row, ...requests] })
    const serial = generation()
    await persist()
    if (serial !== generation() || !inProgress(row)) return
    await reply(peer, wire.id, '等待原设备核对文件清单。', 'waiting')
    if (serial !== generation() || !inProgress(row)) return
    toast(peer.name + ' 申请取回文件副本')
    remind('灵元设备接力', '收到文件副本申请，请在本机核对。', 'tasks')
  }
  async function withdraw(peer: PeerRef, ref: string, claim: FileClaim) {
    const { grants, requests } = state()
    const target = peerKey(peer)
    const match = requests.find(
      (r) => r.id === ref && peerKey(r.peer) === target && r.files && sameClaim(r.files, claim),
    )
    // A withdrawal can reach the owner before the original request.
    const unused = grants.find((g) => g.target === target && sameClaim(g, claim))
    if (!match && !unused) return
    set({ grants: grants.filter((g) => g !== unused), requests: requests.filter((r) => r !== match) })
    await persist()
  }
  async function refuse(request: HandOff) {
    const pending = inProgress(request)
    if (!pending) throw stale()
    const uploading = pending.upload
    if (uploading && uploading.sent >= uploading.parts.length) throw Error('文件已送出，请补发回执。')
    const serial = generation()
    set({ requests: state().requests.filter((r) => r !== pending) })
    await persist()
    if (serial === generation())
      await reply(
        request.peer,
        request.id,
        uploading ? '对方停止了文件传输。' : '对方未同意发送文件副本。',
        uploading ? 'stopped' : 'declined',
      )
  }
  async function review(request: HandOff) {
    const row = active(request)
    const serial = generation()
    const set = await reviewSet(threadById(row.thread), row.files!)
    if (serial !== generation()) throw stale()
    active(request)
    return set
  }
  async function approve(request: HandOff, reviewed: FileSet) {
    const serial = generation()
    if (state().sendingFiles) throw Error('请等待当前文件传输结束。')
    const { files, id, peer } = active(request)
    if (!files) throw stale()
    set({ sendingFiles: id })
    try {
      const source = await review(request)
      if (!identical(source, reviewed)) throw Error('清单已变化，请重新查看。')
      if (
        source.files.some(
          (file) => redactShare(file.text) !== file.text || redactShare(file.path) !== file.path,
        )
      )
        throw Error('文件可能含有访问令牌。请拒绝这次申请，移除敏感内容后再交付。')
      const bytes = await makeArchive(source.files)
      const proof = await archiveProof(id, files, bytes)
      const check = () => {
        if (serial !== generation() || state().sendingFiles !== id) throw stale()
        active(request)
        if (!identical(currentSet(threadById(files.thread), files), source)) throw stale()
      }
      check()
      const total = peer.channel === 'lan' ? 1 : Math.ceil(bytes.length / CHUNK)
      const upload = active(request).upload ?? {
        proof,
        at: Date.now(),
        sent: 0,
        parts: Array.from({ length: total }, () => crypto.randomUUID()),
      }
      if (
        upload.proof !== proof ||
        upload.parts.length !== total ||
        !Number.isInteger(upload.sent) ||
        upload.sent < 0 ||
        upload.sent > total
      )
        throw stale()
      async function checkpoint(sent: number) {
        check()
        const next: FileUpload = { ...upload, sent }
        set({ requests: state().requests.map((r) => (matching(request, r) ? { ...r, upload: next } : r)) })
        await persist()
        check()
      }
      // Persist stable packet IDs before sending. No content is ever queued
      // for automatic retries. A second approval resumes at the next receipt.
      await checkpoint(upload.sent)
      if (upload.sent < total) {
        await port.transfer(peer, archiveName(files.offer), bytes, {
          ticket: files.offer.ticket,
          request: id,
          upload,
          check,
          checkpoint,
        })
      }
      check()
      if (active(request).upload?.sent !== total) throw Error('上传中断，请在此处继续传送。')
      await forward(peer, {
        type: 'notice',
        ref: id,
        stage: 'confirmed',
        text: '文件副本已发出，请在原对话核对。',
        file: files.offer.ticket,
        proof,
      })
      if (serial === generation()) {
        set({ requests: state().requests.filter((r) => !matching(r, request)) })
        await persist()
      }
    } finally {
      if (serial === generation()) set({ sendingFiles: undefined })
    }
  }
  return {
    project,
    published,
    take,
    withdraw,
    refuse,
    review,
    approve,
    revoke,
    prune: () => revoke(() => false),
  }
}

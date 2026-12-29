import { data, threadById, toast } from '../../core/app'
import { remind } from '../../core/notifications'
import type { Thread } from '../../core/types'
import { terminal } from '../dispatch'
import {
  copyPeer,
  peerKey,
  remoteId,
  type DispatchRecord,
  type InboxItem,
  type Message,
  type PeerRef,
} from '../wire'
import {
  archiveName,
  CHUNK,
  claimOf,
  expires,
  sameClaim,
  sameOffer,
  validProof,
  ZIP_LIMIT,
  type FileClaim,
  type FileOffer,
} from './protocol'
import { inspectArchive } from './archive'
import type { RelayPort } from './sender'

type ReceiverPort = RelayPort & {
  download: (peer: PeerRef, id: string) => Promise<Uint8Array>
  read: (item: InboxItem) => Promise<Uint8Array>
  add: (item: InboxItem) => void
  report: (id: string, patch: Partial<DispatchRecord>) => void
}
type Part = Extract<Message, { type: 'bundle' }>
type Notice = Extract<Message, { type: 'notice' }>
const unchanged = (r: DispatchRecord, claim: FileClaim, peer: PeerRef) =>
  peerKey(r.peer) === peerKey(peer) &&
  r.thread === remoteId(peer, claim.thread) &&
  !!r.files &&
  sameClaim(r.files, claim)
const expired = (record: DispatchRecord) =>
  !record.files || expires(record.at, record.files.offer) <= Date.now()
function offered(thread: Thread | undefined, claim: FileClaim, peer: PeerRef) {
  const origin = thread?.origin
  return (
    !!origin &&
    !thread?.sourceUnavailable &&
    origin.originalId === claim.thread &&
    peerKey(origin) === peerKey(peer) &&
    thread.id === remoteId(peer, claim.thread) &&
    !!thread.entries
      .find((m) => m.id === claim.entry && m.role === 'assistant' && m.state === 'done')
      ?.sharedFiles?.some((f) => sameOffer(f, claim.offer))
  )
}
const invalid = () => Error('这次申请已失效，请刷新对话中的文件清单。')

export function createFileReceiver(port: ReceiverPort) {
  const { state, set, generation, forward, persist, report } = port
  const current = (peer: PeerRef, id: string) =>
    state().reports.find((r) => r.id === id && r.files && peerKey(r.peer) === peerKey(peer))
  const active = (peer: PeerRef, id: string) => {
    const record = current(peer, id)
    if (
      record?.files &&
      !terminal(record.stage) &&
      !expired(record) &&
      data().syncConversations &&
      offered(threadById(record.thread), record.files, peer)
    )
      return record
  }
  function pending(peer: PeerRef, id: string, claim: FileClaim) {
    const record = active(peer, id)
    return !!record && unchanged(record, claim, peer)
  }
  async function request(thread: Thread, entry: string, offer: FileOffer) {
    const origin = thread.origin
    if (!data().syncConversations) throw Error('请先允许本机对话接力。')
    if (!origin || offer.until <= Date.now() || !state().loaded) throw invalid()
    const claim = { entry, offer, thread: origin.originalId }
    if (!offered(threadById(thread.id), claim, origin)) throw invalid()
    if (
      state().reports.some(
        (r) =>
          r.thread === thread.id &&
          r.files?.entry === entry &&
          r.files.offer.id === offer.id &&
          !terminal(r.stage) &&
          !expired(r),
      )
    )
      throw Error('已经申请，正在等待原设备确认。')
    const serial = generation()
    await forward(origin, { type: 'request-files', ...claim })
    if (serial === generation()) toast('已申请副本，等待原设备核对。')
  }
  async function cancel(record: DispatchRecord) {
    const row = current(record.peer, record.id)
    if (!row?.files || !record.files || !sameClaim(row.files, record.files) || terminal(row.stage))
      throw invalid()
    const serial = generation()
    const { inFlight, outgoing } = state()
    const queued = outgoing.find((o) => o.wire.id === row.id)
    const localOnly = !!queued && !queued.uncertain && inFlight !== row.id
    set({
      outgoing: outgoing.filter((o) => o.wire.id !== row.id),
      reports: state().reports.map((r) =>
        r !== row
          ? r
          : {
              ...r,
              stage: 'stopped',
              note: localOnly ? '已取消申请。' : '已请求停止，已发出的文件无法召回。',
            },
      ),
    })
    await persist()
    if (!localOnly && serial === generation())
      await forward(row.peer, { type: 'withdraw', ref: row.id, files: claimOf(row.files) })
  }

  // Only the expected sender and the exact one-time ticket can populate the
  // pending packet. Partial files never appear in the normal file inbox.
  function partRecord(peer: PeerRef, part: Part) {
    const record = part.request && active(peer, part.request)
    if (
      !record ||
      !record.files ||
      peer.channel !== 'account' ||
      part.id !== record.files.offer.ticket ||
      part.thread !== undefined ||
      part.mime !== 'application/zip' ||
      part.title !== archiveName(record.files.offer) ||
      !Number.isInteger(part.size) ||
      part.size > ZIP_LIMIT ||
      part.size < record.files.offer.size ||
      part.total !== Math.ceil(part.size / CHUNK) ||
      part.part < 0 ||
      part.part >= part.total ||
      part.body.length !== 4 * Math.ceil(Math.min(CHUNK, part.size - part.part * CHUNK) / 3) ||
      (record.progress && record.progress.size !== part.size) ||
      state().inbox.some((i) => i.id === part.id && peerKey(i.peer) === peerKey(peer))
    )
      return
    return record
  }
  function progress(peer: PeerRef, part: Part, sent: number) {
    const r = partRecord(peer, part)
    if (!r) return false
    report(r.id, { progress: { sent, total: part.total, size: part.size } })
    return true
  }
  async function notice(peer: PeerRef, message: Notice) {
    const record = active(peer, message.ref)
    if (!record?.files) return
    const { stage, file, proof } = message
    if (stage === 'waiting' || stage === 'stopped' || stage === 'declined') {
      const note =
        stage === 'waiting'
          ? '等待原设备核对清单。'
          : stage === 'stopped'
            ? '原设备停止了传输。'
            : '原设备未同意或这份交付已失效。'
      report(record.id, { stage, note })
      if (stage !== 'waiting') toast(note)
      return
    }
    const { offer } = record.files
    if (stage !== 'confirmed' || file !== offer.ticket || !validProof(proof)) return
    const serial = generation()
    if (peer.channel === 'account') {
      const p = record.progress
      if (!p || p.sent !== p.total) return
      const name = archiveName(offer)
      const item: InboxItem = {
        peer: copyPeer(peer),
        id: file,
        when: Date.now(),
        title: name,
        text: '',
        filename: name,
        size: p.size,
        mime: 'application/zip',
      }
      try {
        await inspectArchive(record.id, record.files, proof, await port.read(item))
      } catch {
        if (serial === generation() && active(peer, record.id))
          report(record.id, { stage: 'failed', note: '文件校验未通过，请重新申请。' })
        return
      }
      if (serial !== generation() || !active(peer, record.id)) return
      port.add(item)
    }
    report(record.id, { stage, file, proof, note: '已收到文件副本，在对话中核对后可另存。' })
    remind('灵元设备接力', '申请的副本已送达，打开对话核对。', 'thread', record.thread)
    toast('文件副本已送达。')
  }

  async function inspect(record: DispatchRecord) {
    const serial = generation()
    const { peer, id, file, files, proof } = record
    if (!files || !file || file !== files.offer.ticket || !validProof(proof)) throw invalid()
    const check = () => {
      const row = current(peer, id)
      if (
        serial !== generation() ||
        row?.stage !== 'confirmed' ||
        row.proof !== proof ||
        row.file !== file ||
        !unchanged(row, files, peer)
      )
        throw invalid()
    }
    check()
    const item = state().inbox.find(
      (i) => i.id === file && peerKey(i.peer) === peerKey(peer) && i.filename === archiveName(files.offer),
    )
    let bytes: Uint8Array
    if (peer.channel === 'lan') bytes = await port.download(peer, file)
    else {
      if (!item) throw Error('这个 ZIP 已从接收记录移除，请重新申请。')
      bytes = await port.read(item)
    }
    check()
    const result = await inspectArchive(id, files, proof, bytes)
    check()
    return result
  }
  return { request, pending, cancel, partRecord, progress, notice, inspect }
}

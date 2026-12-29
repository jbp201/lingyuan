import { useEffect, useRef, useState } from 'react'
import { Code2, Download, FileArchive, Globe2, RefreshCw, Send, X } from 'lucide-react'
import { go, safeError, scope, toast, useData, warn, when } from '../../core/app'
import type { Thread } from '../../core/types'
import { getWorkspace } from '../../core/workspace'
import { downloadable } from '../../delivery/FileSetCard'
import type { Source } from '../../delivery/files'
import { platform } from '../../platform'
import { formatBytes } from '../../shared/lan'
import { Modal, Spinner } from '../../ui/primitives'
import { fileReceiver, hub, markReceived, refreshThread, useHub } from '../coordinator'
import { terminal } from '../dispatch'
import { peerKey, type DispatchRecord } from '../wire'
import { archiveName, expires, fileLabel, type FileOffer } from './protocol'
import { Reader, preferred, useExpiry } from './Reader'

type Copy = Awaited<ReturnType<typeof fileReceiver.inspect>>

function ReceivedFiles({
  record,
  close,
  retry,
}: {
  record: DispatchRecord
  close: () => void
  retry: () => void
}) {
  const [owner] = useState(scope)
  const [source, store] = useState<Copy>()
  const [issue, problem] = useState('')
  const [busy, wait] = useState(false)
  const live = useRef(true)
  const claim = record.files!
  const expected = claim.offer
  const lan = record.peer.channel === 'lan'
  useEffect(() => {
    let active = true
    live.current = true
    void fileReceiver
      .inspect(record)
      .then((copy) => {
        if (!active || scope() !== owner) return
        store(copy)
        const file = hub().inbox.find(
          (m) => m.id === record.file && peerKey(m.peer) === peerKey(record.peer),
        )
        if (file) void markReceived([file]).catch(warn)
      })
      .catch((e) => {
        if (active && scope() === owner) problem(safeError(e))
      })
    return () => {
      active = false
      live.current = false
    }
  }, [record, owner])
  async function useCopy(action: 'sandbox' | 'zip' | Source) {
    if (!source || busy || owner !== scope() || !live.current) return
    wait(true)
    problem('')
    try {
      if (action === 'sandbox') {
        const workspace = await getWorkspace()
        if (scope() !== owner || !live.current) return
        if (workspace.getContext().dirty) throw Error('编程台还有未保存的更改，请先保存后再导入。')
        await workspace.fromFiles(
          archiveName(expected).slice(0, -4),
          source.files,
          preferred(source.files).path,
        )
        if (scope() === owner && live.current) {
          close()
          go('code')
          toast('已导入新的沙盒项目。')
        }
      } else {
        const file =
          action === 'zip'
            ? { name: archiveName(expected), mime: 'application/zip', bytes: source.bytes }
            : downloadable(action)
        await platform.saveFile(file.name, file.mime, file.bytes)
      }
    } catch (e) {
      if (live.current && scope() === owner) problem(safeError(e))
    } finally {
      if (live.current) wait(false)
    }
  }
  return (
    <Modal
      title={fileLabel(expected)}
      wide
      extra="ly-copy-modal"
      hint={'来自 ' + record.peer.name + ' · ' + when(record.at) + ' 申请'}
      close={() => {
        if (!busy) close()
      }}
      foot={
        source ? (
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => void useCopy('zip')}>
              <Download size={15} />
              另存 ZIP
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void useCopy('sandbox')}
            >
              {busy ? <Spinner /> : <Code2 size={15} />} 导入新沙盒
            </button>
          </>
        ) : (
          issue && (
            <button className="btn" onClick={retry}>
              <RefreshCw size={15} />
              重新核对清单
            </button>
          )
        )
      }
    >
      <div className="ly-copy-stack">
        {source ? (
          <>
            <div className="ly-copy-head">
              <strong>已核对原设备回执</strong>
              <small>
                {expected.count} 个文件 · {formatBytes(expected.size)}
              </small>
            </div>
            <p>本机只读预览。导入会在编程台新建沙盒，保留原项目，不运行程序，也不会把内容加入对话。</p>
            <Reader files={source.files} save={(file) => void useCopy(file)} busy={busy} />
            {lan && <small>局域网文件临时保留在电脑上，关闭连接前请另存或导入。</small>}
          </>
        ) : (
          !issue && (
            <p role="status">
              <Spinner /> 正在核对原设备交付的文件…
            </p>
          )
        )}
        {issue && (
          <p className="alert-panel" role="alert">
            {issue}
          </p>
        )}
      </div>
    </Modal>
  )
}

type Listing = { thread: Thread; entry: string; offers: FileOffer[] }
function FileCard({
  thread,
  entry,
  offer,
  number,
}: Omit<Listing, 'offers'> & {
  offer: FileOffer
  number?: number
}) {
  const [owner] = useState(scope)
  const [busy, wait] = useState(false)
  const [issue, problem] = useState('')
  const [view, open] = useState<DispatchRecord>()
  const [missing, invalidate] = useState('')
  const [refreshed, refreshedFor] = useState<{ offer: FileOffer; until: number }>()
  const origin = thread.origin!
  const sharing = useData((s) => s.syncConversations)
  const paired = useHub((s) => s.peers.some((p) => peerKey(p) === peerKey(origin)))
  const record = useHub((s) =>
    s.reports.find(
      (r) =>
        r.thread === thread.id &&
        peerKey(r.peer) === peerKey(origin) &&
        r.files?.entry === entry &&
        r.files.offer.id === offer.id,
    ),
  )
  const stored = useHub(
    (s) =>
      !!record?.file &&
      (origin.channel === 'lan' ||
        s.inbox.some((i) => peerKey(i.peer) === peerKey(origin) && i.id === record.file)),
  )
  const waiting = record && !terminal(record.stage)
  const received = record?.stage === 'confirmed' && record.proof && stored && missing !== record.id
  const current = record?.files?.offer.ticket === offer.ticket
  const expired = useExpiry(waiting ? expires(record.at, offer) : offer.until)
  const timedOut = useExpiry(refreshed?.until ?? 0)
  if (thread.sourceUnavailable && !received) return null
  const refreshing = refreshed?.offer === offer && !timedOut
  // A queued refresh is not a new offer. Wait for a newly received snapshot.
  const refresh =
    expired ||
    (current && !waiting && (refreshed?.offer.ticket !== offer.ticket || refreshed.offer === offer))
  const pending = waiting && !expired
  const disabled = busy || refreshing || (!received && !pending && (!sharing || !paired))
  const progress = pending && record.progress
  const note = received
    ? '副本已送达 · 本机只读预览'
    : !sharing
      ? '请先开启对话接力'
      : !paired
        ? '请先连接原设备'
        : progress
          ? '正在接收 · ' + progress.sent + ' / ' + progress.total + ' 段'
          : pending
            ? record.stage === 'sending'
              ? '等待发送'
              : '等待原设备核对 · 最长 30 分钟'
            : expired
              ? '申请已到期，请刷新清单'
              : current && record?.stage === 'confirmed'
                ? '副本已不可用，请重新申请'
                : current && record?.note
                  ? record.note
                  : '需要原设备确认 · 仅取回这次交付'
  const Icon = offer.kind === 'web' ? Globe2 : FileArchive

  async function refreshOffer() {
    await refreshThread(thread)
    if (scope() !== owner) return
    refreshedFor({ offer, until: Date.now() + 15000 })
    toast('已请原设备更新这条对话，清单更新后可重新申请。')
  }
  async function action(retry = false) {
    if (busy || owner !== scope()) return
    wait(true)
    problem('')
    try {
      if (retry && record) {
        open(undefined)
        invalidate(record.id)
        await refreshOffer()
      } else if (received) open(record)
      else if (pending) await fileReceiver.cancel(record)
      else if (refresh) await refreshOffer()
      else {
        refreshedFor(undefined)
        await fileReceiver.request(thread, entry, offer)
      }
    } catch (e) {
      if (owner === scope()) problem(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <article className="ly-copy-card">
        <Icon size={22} strokeWidth={1.65} />
        <div>
          <strong>
            {fileLabel(offer)}
            {number ? ' ' + number : ''}
          </strong>
          <small>
            {offer.count} 个文件 · {formatBytes(offer.size)}
          </small>
          <small role="status">{refreshing ? '等待原设备更新清单…' : note}</small>
        </div>
        <button type="button" className="btn sm" disabled={disabled} onClick={() => void action()}>
          {busy ? (
            <Spinner />
          ) : received ? (
            <FileArchive size={15} />
          ) : pending ? (
            <X size={15} />
          ) : refresh ? (
            <RefreshCw size={15} />
          ) : (
            <Send size={15} />
          )}
          {received ? '核对副本' : pending ? '取消申请' : refresh ? '刷新清单' : '申请副本'}
        </button>
        {issue && <p role="alert">{issue}</p>}
      </article>
      {view && (
        <ReceivedFiles record={view} close={() => open(undefined)} retry={() => void action(true)} />
      )}
    </>
  )
}

export default function SharedFiles({ thread, entry, offers }: Listing) {
  return offers.map((offer, i) => (
    <FileCard
      key={offer.id}
      thread={thread}
      entry={entry}
      offer={offer}
      number={offers.length > 1 ? i + 1 : undefined}
    />
  ))
}

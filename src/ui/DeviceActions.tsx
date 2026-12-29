import { lazy, Suspense, useState } from 'react'
import {
  ArrowUpRight,
  ArrowLeftRight,
  ChevronDown,
  FileDown,
  FileText,
  History,
  FolderOpen,
  Laptop,
  RefreshCw,
  SendHorizontal,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react'
import {
  discardDraft,
  go,
  openStudio,
  openThread,
  saveAside,
  short,
  ui,
  useData,
  warn,
  toast,
  safeError,
  when,
} from '../core/app'
import { useDraftList } from '../core/drafts'
import type { Artifact, Thread, SharedResult } from '../core/types'
import { busy, forkThread } from '../core/runner'
import { pendingQuestion } from '../core/questions'
import { builtin } from '../core/skills'
import { kindLabels } from '../core/tools'
import { openSharedWork, requestRecent, requestWork, useHub, refreshThread } from '../sync/coordinator'
import { peerKey, type Peer } from '../sync/wire'
import { sameTask, visibleThreads } from '../sync/paths'
import { terminal, waitingFor } from '../sync/dispatch'
import { beginSend } from './Reach'
import { IconButton, Modal, Spinner, errorCaption } from './primitives'
import './device-actions.css'

function composeAt(peer: Peer, fromHome: boolean) {
  const { draft, mode, skillId, attachments } = ui()
  const sendDraft = fromHome && !attachments.length && !ui().localOnly
  const role = builtin.find((s) => s.id === skillId)
  beginSend({
    peer: peerKey(peer),
    task: sendDraft
      ? { text: draft, mode: mode === 'auto' ? 'chat' : mode, skill: role?.id, fromHome: true }
      : {},
  })
}
function PullRecent({ peer, close }: { peer: Peer; close: () => void }) {
  const [limit, take] = useState<5 | 10 | 20>(10)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const ask = async () => {
    wait(true)
    fail('')
    try {
      await requestRecent(peer, limit)
      close()
      toast('已请求 ' + peer.name + ' 同步最近任务。')
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="取回已有任务"
      small
      hint={'来源 · ' + peer.name + ' · ' + (peer.channel === 'account' ? '账号连接' : '局域网')}
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void ask()}>
            {busy ? <Spinner /> : <History size={16} />}请求同步
          </button>
        </>
      }
    >
      <div className="ly-recent-count" role="group" aria-label="请求数量">
        {([5, 10, 20] as const).map((n) => (
          <button key={n} aria-pressed={limit === n} onClick={() => take(n)}>
            最近 {n} 条
          </button>
        ))}
      </div>
      <p className="ly-recent-how">
        对方可在任务中心选择要同步的对话。若原设备已允许你按需取回，就会直接分享最近的可用记录。你可以在收到的对话中继续翻阅较早的消息。
      </p>
      <p className="footnote">
        跳过仅本机、已归档的对话和原始附件。两端均需使用支持此功能的版本。未在线时，请等对方打开灵元后再确认进度。
      </p>
      {errorCaption(error)}
    </Modal>
  )
}

export function DeviceActions({ home = false }: { home?: boolean }) {
  const peers = useHub((s) => s.peers)
  const threads = useData((s) => s.threads)
  const [choice, change] = useState<string>()
  const [request, pull] = useState<Peer>()
  const shared = useData((s) => s.syncConversations)
  const reports = useHub((s) => s.reports)
  const peer = peers.find((p) => peerKey(p) === choice) || peers.find((p) => p.online) || peers[0]
  if (!peer) return null
  const key = peerKey(peer)
  const record = reports.find((r) => peerKey(r.peer) === key && r.key === 'request-recent')
  const pending = record && waitingFor(record, 'request-recent')
  const running = threads.filter((t) => t.origin && peerKey(t.origin) === key && busy(t)).length
  const Icon = peer.platform === 'desktop' ? Laptop : Smartphone
  return (
    <div className={'ly-peer-quick' + (home ? ' ly-peer-home' : ' ly-peer-task')}>
      <span className="ly-peer-device" data-online={peer.online}>
        <Icon size={19} />
      </span>
      <div className="ly-peer-slot">
        <label className="ly-peer-label">
          <strong>{peer.name}</strong>
          {peers.length > 1 && (
            <>
              <ChevronDown size={14} />
              <select aria-label="选择接力设备" value={key} onChange={(e) => change(e.target.value)}>
                {peers.map((p) => (
                  <option key={peerKey(p)} value={peerKey(p)}>
                    {p.name} · {p.channel === 'account' ? '账号' : '局域网'} · {p.online ? '在线' : '离线'}
                  </option>
                ))}
              </select>
            </>
          )}
        </label>
        <small>
          {peer.channel === 'account' ? '账号连接' : '局域网'} · {peer.online ? '在线' : '等待重连'}
          {running ? ' · ' + running + ' 项进行中' : ''}
        </small>
      </div>
      <button className="btn sm" onClick={() => composeAt(peer, home)}>
        <SendHorizontal size={14} />
        {peer.platform === 'desktop' ? '交给电脑' : '交给手机'}
      </button>
      {!home && (
        <IconButton label="设备接力设置" icon={ArrowUpRight} onClick={() => go('link')} size={16} />
      )}
      {!home && shared && (
        <div className="ly-peer-recent">
          <span>
            {record && Date.now() - record.at < 86400000
              ? record.note || record.text
              : '继续另一台设备上的对话'}
          </span>
          <button className="text-btn" disabled={!!pending} onClick={() => pull(peer)}>
            <History size={14} />
            {pending ? '等待对方同步' : '取回已有任务'}
          </button>
        </div>
      )}
      {request && <PullRecent peer={request} close={() => pull(undefined)} />}
    </div>
  )
}

function SwitchRoute({
  current,
  other,
  peer,
  suggest,
}: {
  current: Thread
  other: Thread
  peer: Peer
  suggest: boolean
}) {
  const [confirming, confirm] = useState(false)
  const pending = useHub(
    (s) =>
      s.reports.filter((r) => r.thread === current.id && ['sending', 'sent', 'waiting'].includes(r.stage))
        .length,
  )
  const destination = peer.channel === 'account' ? '账号' : '局域网'
  const label = '切换到' + destination + '连接'
  const change = (carry: boolean) => {
    const { thread, draft, attachments } = ui()
    if (thread !== current.id) return
    confirm(false)
    if (carry && draft.trim() && !attachments.length && !other.sourceUnavailable) {
      // Only the unsent text moves. Keep permissions and the outbox bound to the original pairing.
      saveAside(other.id)
      go('thread', { thread: other.id, draft, attachments: [] })
      discardDraft(current.id)
      toast('已将草稿移到' + destination + '连接。核对后再发送。')
    } else {
      openThread(other.id)
      toast('已切换到' + destination + '连接。' + (draft.trim() ? '草稿保留在原通道。' : ''))
    }
    void refreshThread(other).catch(warn)
  }
  const choose = () => (ui().draft.trim() || pending ? confirm(true) : change(false))
  return (
    <>
      {suggest ? (
        <button className="ly-route-ready" aria-label={label} title={label} onClick={choose}>
          <ArrowLeftRight size={14} />用{destination}
        </button>
      ) : (
        <IconButton icon={ArrowLeftRight} label={label} size={15} onClick={choose} />
      )}
      {confirming && (
        <RouteDialog
          label={label}
          peer={peer}
          target={other}
          pending={pending}
          change={change}
          close={() => confirm(false)}
        />
      )}
    </>
  )
}

function RouteDialog({
  label,
  peer,
  target,
  pending,
  change,
  close,
}: {
  label: string
  peer: Peer
  target: Thread
  pending: number
  change: (carry: boolean) => void
  close: () => void
}) {
  const occupied = useDraftList((s) => s.items.some((r) => r.key === target.id))
  const { draft, attachments } = ui()
  const canMove = !!draft.trim() && !attachments.length && !target.sourceUnavailable
  return (
    <Modal
      title={label}
      small
      close={close}
      hint={
        peer.name +
        ' · ' +
        (target.sourceUnavailable ? '共享已停止' : peer.online ? '在线' : '等待重连') +
        ' · 更新于' +
        when(target.updated)
      }
      foot={
        <>
          <button className={'btn' + (canMove ? '' : ' primary')} onClick={() => change(false)}>
            {draft.trim() ? '只切换连接' : '继续切换'}
          </button>
          {canMove && (
            <button className="btn primary" onClick={() => change(true)}>
              <ArrowLeftRight size={16} /> 带上草稿
            </button>
          )}
        </>
      }
    >
      {!!pending && (
        <p className="ly-route-pending" role="status">
          原连接有 {pending} 项消息或操作等待处理。切换后仍由原连接投递，请先核对回执，避免重复发送。
        </p>
      )}
      {!!draft.trim() && (
        <>
          <div className="ly-route-draft">
            <b>未发送的回复</b>
            <p>{short(draft, 144)}</p>
          </div>
          <p className="footnote">
            {canMove ? '带上草稿会把文字移到新连接的输入框，仍需手动发送。' : '草稿会留在原连接。'}
            {canMove && occupied && '新连接原有的草稿将单独存入草稿箱。'}
          </p>
        </>
      )}
    </Modal>
  )
}

export function RemoteStrip({ thread }: { thread: Thread }) {
  const origin = thread.origin!
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(origin)))
  const peers = useHub((s) => s.peers)
  const threads = useData((s) => s.threads)
  const [other] = visibleThreads(
    threads.filter(
      (t) =>
        t.id !== thread.id &&
        t.origin &&
        origin.channel !== t.origin.channel &&
        sameTask(thread, t) &&
        peers.some((p) => peerKey(p) === peerKey(t.origin!)),
    ),
    peers,
  )
  const via = other && peers.find((p) => peerKey(p) === peerKey(other.origin!))
  const channel = origin.channel === 'lan' ? '局域网' : '账号'
  const working = busy(thread)
  const Icon = peer?.online ? Wifi : WifiOff
  const status = thread.sourceUnavailable
    ? peer
      ? thread.needsShare
        ? '需重新共享'
        : '共享已停止'
      : '配对已解除'
    : !peer
      ? '未连接，点此恢复配对'
      : !peer.online
        ? '离线，回复将排队'
        : working?.state === 'review'
          ? pendingQuestion(working)
            ? '等待回答'
            : '等待审核'
          : working
            ? '正在执行'
            : '在线，回复发回原设备'
  return (
    <div className="remote-strip ly-peer-strip">
      <button className="ly-peer-status" onClick={() => go('link')} title={status}>
        <Icon size={14} />
        <strong>{origin.name}</strong>
        <span>
          {channel} · {status}
        </span>
      </button>
      {other && via && (
        <SwitchRoute
          key={thread.id + '|' + other.id}
          current={thread}
          other={other}
          peer={via}
          suggest={via.online && !other.sourceUnavailable && (!peer?.online || !!thread.sourceUnavailable)}
        />
      )}
      {peer && (
        <IconButton
          icon={RefreshCw}
          label="刷新原设备任务"
          size={14}
          onClick={() =>
            void refreshThread(thread)
              .then(() => toast('已请求原设备的最新进度'))
              .catch(warn)
          }
        />
      )}
      <button className="text-btn" onClick={() => forkThread(thread)}>
        在本机继续
      </button>
    </div>
  )
}

const StudyTile = lazy(() => import('../study/PeerCards').then((m) => ({ default: m.StudyTile })))
export function WorkTile({ work, thread, entry }: { work: SharedResult; thread: Thread; entry: string }) {
  return work.kind === 'study' ? (
    <Suspense fallback={<Spinner />}>
      <StudyTile work={work} thread={thread} entry={entry} />
    </Suspense>
  ) : (
    <StudioTile work={work} thread={thread} entry={entry} />
  )
}
function StudioTile({ work, thread, entry }: { work: Artifact; thread: Thread; entry: string }) {
  const record = useHub((s) => s.reports.find((r) => r.thread === thread.id && r.work === work.id))
  const [loading, setLoading] = useState(false)
  const hasFile = !!record?.file && record.stage === 'confirmed'
  const waiting = !!record && !terminal(record.stage)
  const unavailable = !!thread.sourceUnavailable
  const label =
    unavailable && !hasFile
      ? thread.needsShare
        ? '请在原设备重新共享一次'
        : '原设备已停止共享'
      : hasFile
        ? record.imported
          ? '打开本机副本'
          : '接收并打开'
        : waiting
          ? '等待原设备发送'
          : record?.stage === 'declined'
            ? '已拒绝，可重新申请'
            : '申请可编辑副本'
  const transfer = async (force = false) => {
    if (loading || waiting) return
    setLoading(true)
    try {
      if (hasFile && !force && record) {
        const result = await openSharedWork(record)
        if (result) openStudio({ kind: result.kind, itemId: result.id })
      } else await requestWork(thread, entry, work.id)
    } catch (e) {
      warn(e)
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="ly-transfer-work">
      <button
        className="artifact-link"
        disabled={waiting || loading || (unavailable && !hasFile)}
        onClick={() => void transfer()}
      >
        <FileText size={22} />
        <span className="row-data">
          <strong>{work.title}</strong>
          <small>
            {kindLabels[work.kind]} · {label}
          </small>
        </span>
        {loading ? (
          <Spinner />
        ) : record?.imported ? (
          <FolderOpen size={17} />
        ) : waiting ? (
          <RefreshCw size={16} />
        ) : (
          <FileDown size={18} />
        )}
      </button>
      {hasFile && !unavailable && (
        <IconButton
          icon={RefreshCw}
          label="申请最新版本"
          disabled={loading}
          onClick={() => void transfer(true)}
          size={15}
        />
      )}
    </div>
  )
}

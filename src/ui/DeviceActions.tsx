import { useState } from 'react'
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
import { go, openStudio, ui, useData, warn, toast, safeError } from '../core/app'
import type { Artifact, Thread } from '../core/types'
import { busy, forkThread } from '../core/runner'
import { builtin } from '../core/skills'
import { kindLabels } from '../core/tools'
import { openSharedWork, requestRecent, requestWork, useHub, refreshThread } from '../sync/coordinator'
import { peerKey, type Peer } from '../sync/wire'
import { sameTask } from '../sync/paths'
import { openThread } from '../core/app'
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
    task: sendDraft ? { text: draft, mode, skill: role?.id, fromHome: true } : {},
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

export function RemoteStrip({ thread }: { thread: Thread }) {
  const origin = thread.origin!
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(origin)))
  const peers = useHub((s) => s.peers)
  const threads = useData((s) => s.threads)
  const other = threads.find(
    (t) =>
      t.id !== thread.id &&
      t.origin &&
      origin.channel !== t.origin.channel &&
      sameTask(thread, t) &&
      peers.some((p) => peerKey(p) === peerKey(t.origin!)),
  )
  const channel = origin.channel === 'lan' ? '局域网' : '账号'
  const alternative = origin.channel === 'lan' ? '账号' : '局域网'
  const working = busy(thread)
  const Icon = peer?.online ? Wifi : WifiOff
  const status = thread.sourceUnavailable
    ? '共享已停止'
    : !peer
      ? '未连接，点此恢复配对'
      : !peer.online
        ? '离线，回复将排队'
        : working?.state === 'review'
          ? '等待审核'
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
      {other && (
        <IconButton
          icon={ArrowLeftRight}
          label={'切换到' + alternative + '连接'}
          size={15}
          onClick={() => {
            const hasDraft = !!ui().draft.trim()
            openThread(other.id)
            void refreshThread(other).catch(warn)
            toast('已切换到' + alternative + '连接。' + (hasDraft ? '未发送的草稿保留在原通道。' : ''))
          }}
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

export function WorkTile({ work, thread, entry }: { work: Artifact; thread: Thread; entry: string }) {
  const record = useHub((s) => s.reports.find((r) => r.thread === thread.id && r.work === work.id))
  const [loading, setLoading] = useState(false)
  const hasFile = !!record?.file && record.stage === 'confirmed'
  const waiting = !!record && !terminal(record.stage)
  const label = hasFile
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
      <button className="artifact-link" disabled={waiting || loading} onClick={() => void transfer()}>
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
      {hasFile && (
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

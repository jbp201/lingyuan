import { useMemo, useState } from 'react'
import { ChevronRight, History, ListChecks, Search } from 'lucide-react'
import { markSeen, unread } from '../core/activity'
import { data, newest, openThread, safeError, scope, short, toast, useData, when } from '../core/app'
import { busy } from '../core/runner'
import { pendingQuestion } from '../core/questions'
import type { Thread } from '../core/types'
import { latestPlan } from '../plans/state'
import { requestRecent, useHub } from '../sync/coordinator'
import { waitingFor } from '../sync/dispatch'
import { visibleThreads } from '../sync/paths'
import { peerKey, type Peer } from '../sync/wire'
import { Modal, Spinner, errorCaption } from './primitives'
import './device-tasks.css'

const status: Record<string, string> = {
  planned: '按计划推进',
  stopped: '已停止',
  running: '进行中',
  review: '待确认',
  done: '已完成',
  failed: '未完成',
  queued: '已排队',
  unavailable: '共享已停止',
}

const states = new WeakMap<Thread, string>()
export function stateOf(t: Thread) {
  const existing = states.get(t)
  if (existing) return existing
  const state = t.sourceUnavailable
    ? 'unavailable'
    : busy(t)?.state || (latestPlan(t) ? 'planned' : t.entries.at(-1)?.state || 'done')
  states.set(t, state)
  return state
}

export function taskStatus(t: Thread) {
  const state = stateOf(t)
  if (!busy(t) && t.queueHold && t.entries.some((e) => e.state === 'queued')) return '等待继续'
  return state === 'review' && pendingQuestion(busy(t)) ? '待回答' : status[state]
}

export function taskPreview(t: Thread) {
  const last = busy(t) ?? t.entries.at(-1)
  const state = stateOf(t)
  const next = state === 'planned' && latestPlan(t)?.summary.next
  return (
    (!t.sourceUnavailable && pendingQuestion(last)?.title) ||
    (!t.sourceUnavailable && last?.approval?.summary) ||
    (next && '下一步　' + next.step.title) ||
    last?.error ||
    (state === 'running' && last?.info?.trim()) ||
    last?.text ||
    last?.info ||
    (state === 'running' ? '整理中…' : '暂无正文')
  )
}

// Keep recency within a group. Pinned tasks remain first within their own state.
export function urgentFirst(a: Thread, b: Thread) {
  return priority(a) - priority(b) || Number(!!b.pinned) - Number(!!a.pinned)
}
function priority(t: Thread) {
  switch (stateOf(t)) {
    case 'review':
      return 0
    case 'running':
      return 1
    case 'queued':
      return 2
    default:
      return 3
  }
}

export function taskDuration(t: Thread) {
  const row = t.entries.at(-1)
  if (
    !row ||
    row.role !== 'assistant' ||
    !row.duration ||
    !Number.isFinite(row.duration) ||
    row.duration < 0 ||
    !['done', 'failed', 'stopped'].includes(stateOf(t))
  )
    return
  const seconds = Math.round(row.duration / 1000)
  if (!seconds) return '不足 1 秒'
  return seconds < 60 ? seconds + ' 秒' : Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒'
}

// Match the current pairing before deduplicating, including in the dual-channel case.
// A shared node ID or a matching device name never substitutes for a current link.
function inPair(t: Thread, peer: Peer) {
  return !!(
    peer.linkId &&
    t.origin?.originalId &&
    peerKey(t.origin) === peerKey(peer) &&
    !t.sourceUnavailable &&
    !t.needsShare &&
    !t.private &&
    !t.archived
  )
}

export function deviceThreads(threads: Thread[], peer: Peer) {
  return newest(
    visibleThreads(
      threads.filter((t) => inPair(t, peer)),
      [peer],
    ),
  ).sort(urgentFirst)
}

export function PullRecent({ peer, close }: { peer: Peer; close: () => void }) {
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

export function DeviceTasks({ peer }: { peer: Peer }) {
  const threads = useData((s) => s.threads)
  const shared = useData((s) => s.syncConversations)
  const key = peerKey(peer)
  const items = useMemo(() => deviceThreads(threads, peer), [threads, peer])
  const record = useHub((s) => s.reports.find((r) => peerKey(r.peer) === key && r.key === 'request-recent'))
  const waiting = record && waitingFor(record, 'request-recent')
  const [panel, show] = useState<'list' | 'pull'>()
  const [query, search] = useState('')
  const [limit, extend] = useState(24)
  const [owner] = useState(scope)
  const close = () => {
    show(undefined)
    search('')
    extend(24)
  }
  if (!peer.linkId || !shared || !peer.permission.share || owner !== scope()) return null
  const reviews = items.filter((t) => stateOf(t) === 'review').length
  const active = items.filter((t) => stateOf(t) === 'running').length
  const fresh = items.filter(unread).length
  const text = reviews
    ? reviews + ' 项待确认'
    : active
      ? active + ' 项进行中'
      : fresh
        ? fresh + ' 项未读'
        : ''
  const action = items.length ? '查看任务 · ' + items.length : waiting ? '等待对方同步' : '取回已有任务'
  const term = query.toLocaleLowerCase().trim()
  const found = term ? items.filter((t) => t.title.toLocaleLowerCase().includes(term)) : items
  const enter = (id: string) => {
    const live = useHub.getState().peers.find((p) => peerKey(p) === key)
    const task = data().threads.find((t) => t.id === id)
    if (
      scope() !== owner ||
      !data().syncConversations ||
      !live?.permission.share ||
      !task ||
      !inPair(task, live)
    ) {
      close()
      toast('这份共享已变化，请重新查看。', 'alert')
      return
    }
    close()
    markSeen(task.id)
    openThread(task.id)
  }
  return (
    <>
      <button
        className="ly-paired-jump"
        type="button"
        disabled={!items.length && !!waiting}
        aria-label={[action, peer.name, text].filter(Boolean).join(' · ')}
        aria-haspopup="dialog"
        onClick={() => show(items.length ? 'list' : 'pull')}
      >
        {items.length ? <ListChecks size={18} /> : <History size={18} />}
        <strong>{action}</strong>
        <span>{text}</span>
        <ChevronRight size={16} />
      </button>
      {panel === 'list' && (
        <Modal
          title="设备任务"
          hint={
            peer.name +
            ' · ' +
            (peer.channel === 'lan' ? '局域网' : '账号连接') +
            (peer.online ? '' : ' · 离线，仅显示上次收到的进度')
          }
          extra="ly-paired-list"
          close={close}
          foot={
            <button className="btn" disabled={!!waiting} onClick={() => show('pull')}>
              <History size={16} />
              {waiting ? '等待对方同步' : '取回已有任务'}
            </button>
          }
        >
          {(items.length > 5 || !!query) && (
            <label className="search-box">
              <Search size={16} />
              <input
                type="search"
                aria-label="搜索本次配对的任务"
                placeholder="搜索任务标题"
                value={query}
                onChange={(e) => {
                  search(e.currentTarget.value)
                  extend(24)
                }}
              />
            </label>
          )}
          {!found.length && (
            <p className="footnote">{query ? '没有匹配的任务。' : '这次配对没有可继续的任务。'}</p>
          )}
          {found.slice(0, limit).map((t) => {
            const duration = taskDuration(t)
            return (
              <button key={t.id} type="button" className="ly-paired-item" onClick={() => enter(t.id)}>
                <span>
                  <strong>{t.title}</strong>
                  {unread(t) && <i role="img" aria-label="未读" />}
                </span>
                <small>{short(taskPreview(t), 80)}</small>
                <span>
                  <b data-state={stateOf(t)}>{taskStatus(t)}</b>
                  {duration && '用时 ' + duration}
                  <time>{when(t.updated)}</time>
                </span>
              </button>
            )
          })}
          {found.length > limit && (
            <button type="button" className="text-btn" onClick={() => extend(limit + 24)}>
              显示更多任务
            </button>
          )}
        </Modal>
      )}
      {panel === 'pull' && <PullRecent peer={peer} close={close} />}
    </>
  )
}

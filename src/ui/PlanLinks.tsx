import { useState, useSyncExternalStore } from 'react'
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  Link2,
  MonitorSmartphone,
  RefreshCw,
  X,
} from 'lucide-react'
import { openPlan, safeError, scope, toast } from '../core/app'
import { dateLabel } from '../planner/dates'
import type { Task } from '../planner/contracts'
import { priorities, states } from '../planner/tasks'
import { planner } from '../planner/store'
import { useHub } from '../sync/coordinator'
import { pairedPlans, usePlanLinks } from '../sync/plan-bridge'
import type { PlanLink } from '../sync/plan-ledger'
import type { SharedTask } from '../sync/plan-wire'
import { peerKey } from '../sync/wire'
import { Spinner } from './primitives'
import './plan-links.css'

function usePlanAction() {
  const [busy, set] = useState(false)
  const [error, issue] = useState('')
  const run = async (action: () => Promise<void>, feedback?: string) => {
    if (busy) return
    set(true)
    issue('')
    try {
      await action()
      if (feedback) toast(feedback)
    } catch (e) {
      issue(safeError(e))
    } finally {
      set(false)
    }
  }
  return { busy, run, error }
}
const status = (link: PlanLink) =>
  link.phase === 'declined'
    ? '已拒绝'
    : link.phase === 'closed'
      ? '已解除'
      : link.conflict
        ? '有两份修改'
        : link.phase === 'invite'
          ? '待接收'
          : link.phase === 'offered'
            ? '等待对方接收'
            : link.issue
              ? '等待重试'
              : link.pending
                ? '正在同步'
                : '已同步'
function Outline({ value, label }: { value: SharedTask; label?: string }) {
  return (
    <div className="lys-plan-outline">
      {label && <b>{label}</b>}
      <strong>{value.title}</strong>
      <small>
        {dateLabel(value, true)} · {states[value.state]} · {priorities[value.priority]}{' '}
        {value.milestone ? '· 里程碑' : ''}
      </small>
      {value.location && <p>{value.location}</p>}
      {value.details && <p>{value.details}</p>}
      {value.checklist.map((step) => (
        <span key={step.id}>
          {step.done ? '☑' : '☐'} {step.title}
        </span>
      ))}
    </div>
  )
}
function Operations({ link, local, editor = false }: { link: PlanLink; local?: Task; editor?: boolean }) {
  const { busy, run, error } = usePlanAction()
  const [confirm, ask] = useState(false)
  const done = link.phase === 'closed' || link.phase === 'declined'
  const invite = link.phase === 'invite'
  const conflict = link.conflict
  return (
    <div className="lys-plan-actions">
      {invite && (
        <>
          <Outline value={link.agreed} />
          <p>接收后双方都可以更新这条日程。各自设置提醒，删除或解除联动不会删除对方的待办。</p>
        </>
      )}
      {conflict && local && (
        <>
          <p>{conflict.reason} 请比较后选择一版继续同步。</p>
          <div className="lys-plan-choice">
            <Outline value={local} label="本机" />
            <Outline value={conflict.value} label={link.peer.name} />
          </div>
        </>
      )}
      {link.issue && <p className="danger">{link.issue}</p>}
      {confirm && <p>另一端会保留已收到的内容，此后两端可以分别编辑。</p>}
      <div className="row wrap">
        {busy && <Spinner />}
        {invite && (
          <button
            type="button"
            className="btn sm primary"
            disabled={busy}
            onClick={() => void run(() => pairedPlans().accept(link.id), '已保存到日程与待办')}
          >
            <Check size={14} />
            接收并联动
          </button>
        )}
        {conflict && local && !confirm && (
          <>
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={() => void run(() => pairedPlans().resolve(link.id, 'local'), '将本机版本发给对方')}
            >
              保留本机修改
            </button>
            <button
              type="button"
              className="btn sm primary"
              disabled={busy}
              onClick={() => void run(() => pairedPlans().resolve(link.id, 'remote'), '已使用对方版本')}
            >
              采用对方修改
            </button>
          </>
        )}
        {!editor && local && !invite && !confirm && (
          <button type="button" className="text-btn" onClick={() => openPlan({ taskId: local.id })}>
            打开待办
            <ArrowRight size={14} />
          </button>
        )}
        {!confirm && !!link.pending && !done && (
          <button
            type="button"
            className="text-btn"
            disabled={busy}
            onClick={() => void run(() => pairedPlans().sync(link.id))}
          >
            <RefreshCw size={13} />
            重试
          </button>
        )}
        {confirm && (
          <button type="button" className="text-btn" onClick={() => ask(false)}>
            取消
          </button>
        )}
        <button
          type="button"
          className="text-btn subtle"
          disabled={busy}
          onClick={() => {
            if (!invite && !confirm && !done) ask(true)
            else void run(() => pairedPlans().detach(link.id))
          }}
        >
          <X size={13} />
          {invite ? '拒绝' : done ? '移除记录' : confirm ? '确认解除' : '解除联动'}
        </button>
      </div>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </div>
  )
}

export function PlanSharing({ task }: { task: Task }) {
  const { links, ready } = usePlanLinks()
  const existing = links.find((l) => l.task === task.id && !['declined', 'closed'].includes(l.phase))
  const peers = useHub((s) => s.peers)
  const [key, choose] = useState('')
  const peer =
    peers.find((p) => peerKey(p) === key) || (!key ? peers.find((p) => p.online) || peers[0] : undefined)
  const { busy, run, error } = usePlanAction()
  if (!ready || (!existing && !peers.length)) return null
  return (
    <details className="lys-plan-share" data-link-phase={existing?.phase}>
      <summary>
        <Link2 size={16} />
        <span>{existing ? existing.peer.name + ' · ' + status(existing) : '与配对设备联动'}</span>
        <ChevronDown size={14} />
      </summary>
      {existing ? (
        <Operations link={existing} local={task} editor />
      ) : (
        <div className="lys-plan-actions">
          <select
            className="input"
            aria-label="日程接收设备"
            value={peer ? peerKey(peer) : ''}
            onChange={(e) => choose(e.target.value)}
          >
            {!peer && <option value="">请选择设备</option>}
            {peers.map((p) => (
              <option key={peerKey(p)} value={peerKey(p)}>
                {p.name} · {p.channel === 'account' ? '账号' : '局域网'} · {p.online ? '在线' : '离线'}
              </option>
            ))}
          </select>
          <p>
            邀请会附带这条待办的标题、时间、地点、说明和清单。对方接受后可双向更新。项目、提醒与来源笔记留在本机。
          </p>
          <div className="row">
            <button
              type="button"
              className="btn sm primary"
              disabled={busy || !peer}
              onClick={() => peer && void run(() => pairedPlans().offer(task, peer), '已发出日程联动邀请')}
            >
              {busy ? <Spinner /> : <MonitorSmartphone size={15} />}邀请联动
            </button>
          </div>
          {error && (
            <p className="danger" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </details>
  )
}

export function PlanLinks({ all = false }: { all?: boolean }) {
  const links = usePlanLinks((s) => s.links)
  const store = planner(scope())
  const items = useSyncExternalStore(store.subscribe, store.read).items
  const shown = links.filter((l) => all || l.conflict || l.phase === 'invite' || l.issue)
  if (!shown.length) return null
  return (
    <section className="lys-plan-list">
      <h2 className="section-title">日程联动 · {shown.length}</h2>
      {shown.map((l) => {
        const local = items.find((t) => t.id === l.task)
        return (
          <details
            key={l.id}
            className="lys-plan-share"
            open={l.phase === 'invite' || !!l.conflict}
            data-link-phase={l.phase}
          >
            <summary>
              <CalendarClock size={17} />
              <span>
                {local?.title || l.agreed.title}
                <small>
                  {l.peer.name} · {status(l)}
                </small>
              </span>
              <ChevronDown size={14} />
            </summary>
            <Operations link={l} local={local} />
          </details>
        )
      })}
    </section>
  )
}

import { maskText } from '../shared/credential-preview'
import { useState } from 'react'
import { Check, MonitorSmartphone, Search } from 'lucide-react'
import { data, newest, scope, short, toast, useData, safeError, when } from '../core/app'
import { hub, shareThread, useHub, finishRecent } from '../sync/coordinator'
import type { Peer, HandOff } from '../sync/wire'
import { peerKey } from '../sync/wire'
import { Field, Modal, Spinner, errorCaption } from './primitives'
import './share-history.css'

const max = 40
const canShare = (t: { private?: boolean; archived?: boolean; origin?: unknown; entries: unknown[] }) =>
  !t.private && !t.archived && !t.origin && t.entries.length
export function ShareHistory({
  fixed,
  task,
  initial,
  request,
  close,
}: {
  fixed?: Peer
  task?: string
  initial?: string[]
  request?: HandOff
  close: () => void
}) {
  const peers = useHub((s) => s.peers).filter((p) => p.permission.share)
  const all = useData((s) => s.threads)
  const projects = useData((s) => s.projects)
  const [key, choose] = useState(() => (fixed ? peerKey(fixed) : peers[0] ? peerKey(peers[0]) : ''))
  const peer = peers.find((p) => peerKey(p) === key)
  const [query, set] = useState('')
  const [project, group] = useState('')
  const [picked, mark] = useState<Set<string>>(
    () =>
      new Set(
        task
          ? [task]
          : request?.recent
            ? newest(all.filter(canShare))
                .slice(0, request.recent)
                .map((t) => t.id)
            : initial?.slice(0, max),
      ),
  )
  const [issue, problem] = useState('')
  const [count, show] = useState<number>()
  const submitting = count !== undefined
  const available = newest(all.filter((t) => !!canShare(t)))
  const ids = available.map((t) => t.id).filter((k) => picked.has(k))
  const q = query.toLowerCase().trim()
  const candidates = available.filter(
    (t) =>
      (!project || t.project === project) &&
      (!q || t.title.toLowerCase().includes(q) || t.entries.some((e) => e.text.toLowerCase().includes(q))),
  )
  const [limit, more] = useState(50)
  const [review, reviewOnly] = useState(false)
  const selected = review && ids.length > 0
  const shown = selected ? available.filter((t) => picked.has(t.id)) : candidates.slice(0, limit)
  const hidden = ids.length - shown.filter((t) => picked.has(t.id)).length
  const send = async () => {
    if (submitting || !peer || !ids.length || hidden) return
    const owner = scope()
    problem('')
    const left = new Set(ids)
    show(0)
    let sent = 0
    try {
      for (const taskId of [...ids].reverse()) {
        if (scope() !== owner) return
        if (request && !hub().requests.some((r) => r.id === request.id && peerKey(r.peer) === key))
          throw new Error('这次请求已撤回。')
        const thread = data().threads.find((t) => t.id === taskId)
        if (!thread || !canShare(thread)) continue
        if (!data().syncConversations || !hub().peers.some((p) => peerKey(p) === key && p.permission.share))
          throw new Error('连接或权限已变化。')
        await shareThread(peer, thread)
        left.delete(taskId)
        show(++sent)
      }
      if (owner !== scope()) return
      if (request) await finishRecent(request, sent)
      toast('已将 ' + sent + ' 条对话加入 ' + peer.name + ' 的发送队列。')
      close()
    } catch (e) {
      if (owner === scope()) {
        mark(left)
        problem((sent ? '已安排 ' + sent + ' 条。' : '') + safeError(e))
      }
    } finally {
      show(undefined)
    }
  }
  return (
    <Modal
      title="同步本机任务"
      close={() => {
        if (!submitting) close()
      }}
      hint={
        (request ? '根据对方请求已预选最近任务，可调整。' : '') +
        '先发送所选对话的近期消息，配对端可以分批请求更早记录。不会自动发送原始附件。'
      }
      foot={
        <>
          <button className="btn" disabled={submitting} onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={submitting || !ids.length || !peer}
            onClick={() => (hidden ? reviewOnly(true) : void send())}
          >
            {submitting ? (
              <>
                <Spinner />
                {count} / {ids.length}
              </>
            ) : hidden ? (
              <>核对已选 {ids.length} 条</>
            ) : (
              <>同步 {ids.length} 条</>
            )}
          </button>
        </>
      }
    >
      {errorCaption(issue)}
      {fixed ? (
        <div className="ly-range-peer">
          <MonitorSmartphone size={17} />
          {fixed.name} · {fixed.channel === 'lan' ? '局域网' : '账号'}
        </div>
      ) : (
        <Field label="接收设备">
          <select value={key} disabled={submitting} onChange={(e) => choose(e.target.value)}>
            {!peer && <option value="">请选择允许同步的设备</option>}
            {peers.map((p) => (
              <option value={peerKey(p)} key={peerKey(p)}>
                {p.name} · {p.channel === 'lan' ? '局域网' : '账号'}
                {p.online ? '' : ' · 离线'}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!selected && (
        <div className="ly-range-filter">
          <div className="search-box">
            <Search size={15} />
            <input
              type="search"
              disabled={submitting}
              value={query}
              placeholder="搜索本机对话"
              aria-label="搜索本机对话"
              onChange={(e) => {
                reviewOnly(false)
                set(e.target.value)
                more(50)
              }}
            />
          </div>
          {projects.length > 0 && (
            <select
              className="input"
              aria-label="按项目选择"
              disabled={submitting}
              value={project}
              onChange={(e) => {
                reviewOnly(false)
                group(e.target.value)
                more(50)
              }}
            >
              <option value="">所有项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="ly-range-select">
        {selected ? (
          <strong role="status">已选 {ids.length} 条</strong>
        ) : (
          <button
            className="text-btn"
            disabled={submitting}
            onClick={() => {
              reviewOnly(false)
              mark(new Set(candidates.slice(0, 20).map((t) => t.id)))
            }}
          >
            选中最近 20 条
          </button>
        )}
        <button
          className="text-btn"
          disabled={submitting || !ids.length}
          onClick={() => {
            reviewOnly(false)
            mark(new Set())
          }}
        >
          清空选择
        </button>
        <button
          className="text-btn ly-range-review"
          disabled={!ids.length || submitting}
          aria-pressed={selected}
          onClick={() => reviewOnly(!selected)}
        >
          {selected ? '返回列表' : '已选 ' + ids.length + ' / ' + max}
        </button>
      </div>
      {hidden > 0 && (
        <p role="status" className="footnote">
          还有 {hidden} 条已选对话不在当前列表，先核对再同步。
        </p>
      )}
      <div className="ly-range-list" key={selected ? 'chosen' : 'all'}>
        {!shown.length && <p>没有可选对话。已归档、仅本机、其他设备上的任务不会列在这里。</p>}
        {shown.map((t) => (
          <label key={t.id}>
            <input
              type="checkbox"
              checked={picked.has(t.id)}
              aria-checked={picked.has(t.id)}
              aria-label={t.title || '未命名对话'}
              disabled={submitting || (!picked.has(t.id) && ids.length >= max)}
              onChange={(e) => {
                const next = new Set(picked)
                if (e.target.checked) next.add(t.id)
                else next.delete(t.id)
                mark(next)
              }}
            />
            <span className="row-data">
              <strong>{t.title}</strong>
              <small>
                {when(t.updated)} · {short(maskText(t.entries.at(-1)?.text || '处理中'), 48)}
              </small>
            </span>
            {picked.has(t.id) && (
              <span className="ly-range-picked">
                <Check aria-hidden size={14} />
                已选
              </span>
            )}
          </label>
        ))}
        {!selected && candidates.length > limit && (
          <button className="text-btn" onClick={() => more(limit + 50)}>
            查看更多
          </button>
        )}
      </div>
      <p className="footnote">
        {selected
          ? '取消勾选可移出本次同步，不影响原对话。'
          : '筛选保留勾选。点「已选」可核对全部。选中最近 20 条会替换当前选择。'}
      </p>
    </Modal>
  )
}

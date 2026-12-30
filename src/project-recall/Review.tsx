import { useDeferredValue, useMemo, useState } from 'react'
import { Check, History, Search, X } from 'lucide-react'
import { safeError, useData } from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import { getReview, authorize, type Review } from './ticket'
import { viewClip, payload, currentClip, search, type Clip } from './rows'
import { EditClip } from './EditClip'
import './panel.css'

const when = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    year: new Date(at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export default function HistoryReview({
  thread,
  entry,
  resolve,
}: {
  thread: Thread
  entry: ChatEntry
  resolve: (value: boolean) => void
}) {
  const ticket = getReview(thread.id, entry.id, entry.approval?.id || '')
  const [draft, update] = useState<Review>(
    () => ticket?.draft ?? { query: '', selections: [], selectionOnly: false },
  )
  const [problem, warn] = useState('')
  const [limit, show] = useState(5)
  const [editing, edit] = useState<string>()
  const threads = useData((s) => s.threads)
  const query = useDeferredValue(draft.query)
  const ready = !!ticket?.current()
  const result = useMemo(
    () => (ready ? search(threads, thread, query) : { items: [], more: false }),
    [ready, threads, thread, query],
  )
  if (!ticket || !ready)
    return (
      <section className="approval ly-history-card">
        <p>本次选择已失效。可以跳过，不发送旧对话。</p>
        <button className="btn" onClick={() => resolve(false)}>
          跳过
        </button>
      </section>
    )
  const picks = draft.selections
  const count = picks.length
  const selected = editing
    ? picks.find((p) => p.id === editing && currentClip(threads, thread, p))
    : undefined
  const items = draft.selectionOnly ? picks : result.items
  const stale = picks.some((item) => !currentClip(threads, thread, item))
  const excessive = payload(picks).length > ticket.budget
  function patch(changes: Partial<Review>) {
    if (!ticket || ticket !== getReview(thread.id, entry.id, entry.approval?.id || '')) return
    const next = { ...draft, ...changes }
    ticket.draft = next
    update(next)
    warn('')
  }
  const change = (candidate: Clip) => {
    const next = picks.some((o) => o.id === candidate.id)
      ? picks.filter((o) => o.id !== candidate.id)
      : [...picks, candidate]
    if (next.length > 4) return warn('一次最多选 4 段。')
    patch({ selections: next, selectionOnly: next.length > 0 && draft.selectionOnly })
  }
  const confirm = () => {
    try {
      authorize(ticket)
      resolve(true)
    } catch (error) {
      warn(safeError(error))
    }
  }
  return (
    <section className="approval ly-history-card" aria-label="选择项目对话片段">
      <div className="ly-history-head">
        <History size={17} />
        <strong>从项目对话中选取</strong>
        {!!count && (
          <button
            type="button"
            className="text-btn"
            aria-pressed={draft.selectionOnly}
            onClick={() => patch({ selectionOnly: !draft.selectionOnly })}
          >
            {draft.selectionOnly ? '返回搜索' : '查看已选 ' + count + '/4'}
          </button>
        )}
      </div>
      {!draft.selectionOnly && (
        <div className="ly-history-field">
          <Search size={16} />
          <input
            type="text"
            maxLength={80}
            value={draft.query}
            placeholder="搜索正文，留空看最近记录"
            aria-label="搜索项目对话正文"
            onChange={(e) => {
              show(5)
              patch({ query: e.target.value })
            }}
          />
          {draft.query && (
            <button
              type="button"
              aria-label="清除项目对话关键词"
              onClick={() => {
                show(5)
                patch({ query: '' })
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}
      <div className="ly-history-results" aria-busy={query !== draft.query}>
        {items.slice(0, limit).map((candidate) => {
          const number = picks.findIndex((p) => p.id === candidate.id)
          const item = picks[number] ?? candidate
          const changed = number >= 0 && !currentClip(threads, thread, item)
          return (
            <div key={item.id}>
              <button
                type="button"
                className="ly-history-item"
                role="checkbox"
                aria-checked={number >= 0}
                aria-label={
                  (number >= 0 ? '移除' : '选择') +
                  item.speaker +
                  ' · ' +
                  (changed ? '原对话不可用' : item.title) +
                  ' · ' +
                  (changed ? '来源已变化' : viewClip(item).slice(0, 55))
                }
                disabled={number < 0 && query !== draft.query}
                onClick={() => change(item)}
              >
                <span className="ly-history-check">{number >= 0 && <Check size={14} />}</span>
                <span>
                  <small>
                    <bdi>{changed ? '来源已变化' : item.title || '本机对话'}</bdi>
                    <span>
                      {item.speaker} · {when(item.when)}
                    </span>
                  </small>
                  <span>{changed ? '来源已变化，请移除这段再重新选择。' : viewClip(item)}</span>
                </span>
              </button>
              {draft.selectionOnly && !changed && (
                <div className="ly-clip-tools">
                  <small>
                    H{number + 1} · {item.end - item.start} 字
                  </small>
                  <button type="button" className="text-btn" onClick={() => edit(item.id)}>
                    调整引用范围
                  </button>
                </div>
              )}
            </div>
          )
        })}
        {!items.length && <p className="footnote">没找到可用片段。可换关键词或清空搜索。</p>}
        {items.length > limit ? (
          <button className="text-btn" type="button" onClick={() => show(limit + 8)}>
            更多结果
          </button>
        ) : result.more && !draft.selectionOnly ? (
          <small>只列出部分记录。也可以回到对话，用 @ 手动查找。</small>
        ) : null}
      </div>
      <p className="footnote">
        只发送勾选片段及发言角色。「查看已选」可调整范围。
        {!thread.private && '回复仍按原设置同步。'}
      </p>
      {(problem || stale || excessive) && (
        <p role="alert" className="ly-history-note">
          {stale ? '已选来源有变化，请检查已选片段。' : excessive ? '超过可用范围，请少选几段。' : problem}
        </p>
      )}
      {selected && (
        <EditClip
          pick={selected}
          close={() => edit(undefined)}
          apply={(next) => {
            patch({ selections: picks.map((v) => (v.id === next.id ? next : v)) })
            edit(undefined)
          }}
        />
      )}
      <div className="ly-history-actions">
        <button type="button" className="btn" onClick={() => resolve(false)}>
          跳过
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!count || stale || excessive}
          onClick={confirm}
        >
          {count ? '引用 ' + count + ' 段并继续' : '选好后继续'}
        </button>
      </div>
    </section>
  )
}

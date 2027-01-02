import type { Thread } from '../core/types'
import { useUI } from '../core/app'
import { inspectContext } from './ContextPanel'
import './context-status.css'

/** Use the recorded prompt size only. Re-estimating the whole conversation
 * on every keystroke would be expensive and could look like live billing. */
export function ContextStatus({ thread }: { thread: Thread }) {
  const attached = useUI((s) => !!s.attachments.length)
  if (thread.origin || thread.sourceUnavailable) return null
  const last = thread.entries.findLast((m) => m.role === 'assistant' && m.state !== 'queued')
  const record = last?.contextSources && !last.contextForeign ? last.rounds?.at(-1)?.context : undefined
  const material = attached || !!record?.materials || !!record?.images
  if (!record || !last || !(record.limit > 0) || !Number.isFinite(record.used))
    return material ? <div className="hint">引文和数据请核对原文</div> : null
  const part = Math.min(1, Math.max(0, record.used / record.limit))
  const compact = part >= 0.85 || record.omitted > 0
  const usage =
    part > 0 && part < 0.01 ? '<1%' : part < 1 && part > 0.99 ? '>99%' : Math.round(part * 100) + '%'
  const short = record.omitted ? '已略去 ' + record.omitted + ' 条历史消息' : ''
  const names =
    '上次请求占用 ' +
    record.used.toLocaleString('zh-CN') +
    ' / ' +
    record.limit.toLocaleString('zh-CN') +
    ' 字符，查看上下文'
  return (
    <div className="hint ly-context-foot" data-compact={compact}>
      <button
        type="button"
        className="ly-context-read"
        onClick={() => inspectContext(thread, 'record', last.id)}
        aria-label={names}
        title={names}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" strokeWidth="2.3">
          <circle r="6" cx="8" cy="8" stroke="currentColor" opacity=".22" />
          <circle
            r="6"
            cx="8"
            cy="8"
            stroke="currentColor"
            pathLength="100"
            strokeDasharray={String(part * 100) + ' 100'}
            transform="rotate(-90 8 8)"
          />
        </svg>
        <span>上次请求 · 上下文 {usage}</span>
        {short && <span> · {short}</span>}
      </button>
      {compact && last.state !== 'running' && last.state !== 'review' ? (
        <button
          className="ly-context-adjust"
          type="button"
          onClick={() => inspectContext(thread, 'compact')}
        >
          整理
        </button>
      ) : material ? (
        <span className="ly-context-reminder">引文和数据请核对原文</span>
      ) : null}
    </div>
  )
}

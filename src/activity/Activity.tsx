import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, Copy, Clock3, Ellipsis } from 'lucide-react'
import type { ChatEntry } from '../core/types'
import { copyText } from '../core/clipboard'
import { toast, warn } from '../core/app'
import { maskText } from '../shared/credential-preview'
import { Modal } from '../ui/primitives'
import { states, displayStep, localReadLabel } from './labels'
import {
  elapsed,
  phaseNames,
  phaseOrder,
  plainReport,
  timeline,
  type Detail,
  type RecordRow,
} from './model'
import './activity.css'

const headings = { all: '全部', model: '模型请求', action: '工具调用', issues: '需核对' } as const
type Filter = keyof typeof headings
function Split({ report, active }: { report: Detail; active?: number }) {
  const bar = report.overview
  if (!bar) return <p className="ly-time-note">部分时间记录缺失，只列出已知用时。</p>
  return (
    <div className="ly-time-share">
      <div className="ly-time-bar" aria-hidden="true">
        {bar.slices.map(({ kind, id, start, end }) => (
          <i
            key={start}
            data-type={kind}
            data-dim={active !== undefined && id !== active}
            style={{ flexGrow: end - start }}
          />
        ))}
      </div>
      <ul>
        {phaseOrder
          .filter((kind) => bar.totals[kind] > 0)
          .map((kind) => (
            <li key={kind}>
              <i data-type={kind} />
              {phaseNames[kind]} <bdi>{elapsed(bar.totals[kind])}</bdi>
            </li>
          ))}
      </ul>
    </div>
  )
}
function Numbers({ row, jump }: { row: RecordRow; jump: (num: number) => void }) {
  if (row.kind === 'model') {
    const { usage, requestId, context, model, outputLimit } = row.request
    return (
      <div className="ly-time-info">
        <strong>
          <bdi>{maskText(model || '模型未记录')}</bdi>
        </strong>
        {usage ? (
          <dl>
            <div>
              <dt>输入</dt>
              <dd>{usage.input.toLocaleString()}</dd>
            </div>
            <div>
              <dt>输出</dt>
              <dd>{usage.output.toLocaleString()}</dd>
            </div>
            <div>
              <dt>缓存命中</dt>
              <dd>{usage.cached.toLocaleString()}</dd>
            </div>
            <div>
              <dt>思考</dt>
              <dd>{usage.reasoning.toLocaleString()}</dd>
            </div>
          </dl>
        ) : (
          <span>模型服务未返回本次用量。</span>
        )}
        {context && (
          <span>
            本次带入 {context.included} 条历史消息，省略 {context.omitted} 条。
          </span>
        )}
        {outputLimit && <span>本次输出上限 {outputLimit.toLocaleString('zh-CN')} Token</span>}
        {requestId && (
          <button
            className="text-btn"
            type="button"
            onClick={() =>
              void copyText(requestId)
                .then(() => toast('已复制请求 ID'))
                .catch(warn)
            }
          >
            <Copy size={14} />
            复制这次请求的回执
          </button>
        )}
      </div>
    )
  }
  const { entry, order, decision, span } = row
  const risk = { read: '读取', write: '写入', command: '命令', external: '外部操作' }[entry.risk]
  const note = entry.decision === 'denied' ? '已拒绝，未执行' : entry.decision === 'allowed' ? '已放行' : ''
  return (
    <div className="ly-time-info">
      <span>
        第 {row.round} 次请求后 · 操作 {order + 1} · {risk}
        {entry.fromText ? ' · 从文字整理' : ''}
      </span>
      {note && (
        <span>
          {note}
          {decision !== undefined ? ' · 准备与确认 ' + elapsed(decision) : ''}
          {decision !== undefined && span !== undefined && entry.decision === 'allowed'
            ? ' · 放行后 ' + elapsed(span - decision)
            : ''}
        </span>
      )}
      {entry.interrupted && <span>曾经中断，请在原回复核对实际状态。</span>}
      {displayStep(entry, false) && (
        <button type="button" className="text-btn" onClick={() => jump(order)}>
          <ArrowUpRight size={15} />
          转到操作记录
        </button>
      )}
    </div>
  )
}
const origin = (row: RecordRow, at: number) => {
  if (row.start === undefined || !Number.isFinite(at) || row.start < at) return
  if (row.start - at < 60_000) return '+' + ((row.start - at) / 1000).toFixed(2) + 's'
  const seconds = Math.floor((row.start - at) / 1000)
  const split = (n: number) => String(n).padStart(2, '0')
  return (
    (seconds >= 3600 ? Math.floor(seconds / 3600) + ':' : '') +
    split(Math.floor(seconds / 60) % 60) +
    ':' +
    split(seconds % 60)
  )
}
export default function Activity({ entry, close }: { entry: ChatEntry; close: () => void }) {
  const report = useMemo(() => timeline(entry), [entry])
  const [filter, pick] = useState<Filter>('all')
  const [id, choose] = useState<number>()
  const list = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [copied, done] = useState(false)
  const records = report.records.filter(
    (row) => filter === 'all' || (filter === 'issues' ? row.issue : row.kind === filter),
  )
  const [shown, limit] = useState(24)
  const longest = report.longest
  const select = (next: Filter) => {
    pick(next)
    choose(undefined)
    limit(24)
    const scroller = root.current?.closest<HTMLElement>('.modal-scroll')
    if (scroller) scroller.scrollTop = 0
  }
  const focus = (n: number) => {
    select('all')
    choose(n)
    const index = report.records.findIndex((row) => row.id === n)
    limit(Math.max(24, index + 1))
    requestAnimationFrame(() => {
      const target = list.current?.querySelector<HTMLButtonElement>('[data-time-row="' + n + '"]')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    })
  }
  const jump = (num: number) => {
    const parent = root.current?.closest('.agent-msg')
    const el = parent?.querySelector<HTMLDetailsElement>('.tool-call[data-ly-step-ordinal="' + num + '"]')
    if (!el) return toast('这项记录暂时无法定位。', 'alert')
    const panel = el.closest<HTMLDetailsElement>('details.ly-action-trace')
    if (panel) panel.open = true
    el.open = true
    close()
    requestAnimationFrame(() => {
      if (!el.isConnected) return
      el.querySelector('summary')?.focus({ preventScroll: true })
      el.scrollIntoView({ block: 'center' })
    })
  }
  const copy = async () => {
    try {
      await copyText(plainReport(report))
      done(true)
    } catch (e) {
      warn(e)
    }
  }
  return (
    <Modal
      title="任务用时"
      hint={
        elapsed(report.duration) + ' · ' + report.models + ' 次模型请求 · ' + report.tools + ' 次工具调用'
      }
      extra="ly-activity-dialog"
      close={close}
      foot={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => void copy()}
            title="仅复制用时、操作名称、状态和用量"
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? '已复制统计' : '复制统计'}
          </button>
          <button type="button" className="btn primary" onClick={close}>
            完成
          </button>
        </>
      }
    >
      <div className="ly-time-body" ref={root}>
        <Split report={report} active={id} />
        {longest && !!longest.span && (
          <button type="button" className="ly-time-longest" onClick={() => focus(longest.id)}>
            <Clock3 size={16} />
            <span>用时最长 · {longest.label}</span>
            <bdi>{elapsed(longest.span)}</bdi>
            <ChevronDown size={15} />
          </button>
        )}
        <div className="ly-time-filters" role="group" aria-label="筛选记录">
          {(Object.keys(headings) as Filter[]).map((key) =>
            (key === 'issues' && !report.outstanding) ||
            (key === 'model' && !report.models) ||
            (key === 'action' && !report.tools) ? null : (
              <button key={key} type="button" aria-pressed={key === filter} onClick={() => select(key)}>
                {headings[key]}
                {key === 'issues' ? ' ' + report.outstanding : ''}
              </button>
            ),
          )}
        </div>
        <div className="ly-time-rows" ref={list}>
          {records.slice(0, shown).map((row) => {
            const act = row.kind === 'action'
            const started = origin(row, entry.at)
            const state = act
              ? row.entry.interrupted
                ? '曾中断'
                : states[row.entry.status]
              : row.request.usage
                ? row.request.usage.total.toLocaleString() + ' tokens'
                : '用量未知'
            const active = id === row.id
            return (
              <div className="ly-time-entry" data-kind={row.kind} data-problem={row.issue} key={row.id}>
                <button
                  type="button"
                  aria-expanded={active}
                  data-time-row={row.id}
                  onClick={() => choose(active ? undefined : row.id)}
                >
                  <span className="ly-time-at" title="相对任务开始">
                    {started ?? '—'}
                  </span>
                  <i data-type={row.kind} />
                  <span className="ly-time-item">
                    {row.kind === 'action' ? (localReadLabel(row.entry) ?? row.label) : row.label}
                    <small>
                      {state}
                      {!act && row.issue ? ' · 需核对' : ''}
                    </small>
                  </span>
                  <span className="ly-time-duration">{elapsed(row.span)}</span>
                  <ChevronDown size={15} />
                </button>
                {active && <Numbers row={row} jump={jump} />}
              </div>
            )
          })}
          {shown < records.length && (
            <button type="button" className="text-btn" onClick={() => limit(shown + 24)}>
              <Ellipsis size={16} />
              再看 {Math.min(records.length - shown, 24)} 条
            </button>
          )}
        </div>
        <details className="ly-time-note">
          <summary>时间与用量如何计算</summary>
          <p>
            左侧从任务开始计时，不到一分钟按秒显示。请求含网络和模型响应，工具用时包含准备与确认。未被两者覆盖的时间计入其他间隔，重叠部分只计算一次。缓存命中、思考用量分别按接口返回展示，不再加进合计。
          </p>
          {report.team && <p>团队按一次分工操作记录，成员模型用量请在原回复下分别核对。</p>}
          <p>复制统计只包含用时、操作名称、状态和用量。不会附带问题、文件内容、路径或请求编号。</p>
        </details>
      </div>
    </Modal>
  )
}

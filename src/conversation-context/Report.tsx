import { useDeferredValue, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, FileText, History, Search, X } from 'lucide-react'
import { ui, show } from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import type { ContextMeasure, Usage } from '../engine/contracts'
import { clip } from '../engine/context'
import {
  actual,
  labels,
  rowNames,
  rowText,
  questionAt,
  type Report,
  type Row,
  type RowState,
} from './inspect'
import Continuity from './Continuity'
import GoalInfo, { type GoalActions } from './GoalInfo'
import { number, rangeNames } from './policy'

export function LocalMeter({ measure, real = false }: { measure: ContextMeasure; real?: boolean }) {
  const { limit, used, fixed, current, history, materials, note } = measure
  const supplements = measure.continuation?.supplementChars ?? 0
  const goals = measure.goals?.chars ?? 0
  const brief = measure.brief ?? 0
  const other = Math.max(
    0,
    used - fixed - current - materials - history - note - supplements - goals - brief,
  )
  const parts = [
    { k: 'history', name: '上文', size: history },
    { k: 'note', name: '摘录及说明', size: note },
    { k: 'note', name: '固定要点及说明', size: brief },
    { k: 'note', name: '目标摘录及说明', size: goals },
    { k: 'files', name: '文字资料', size: materials },
    { k: 'current', name: supplements ? '问题及补充' : '本轮问题', size: current + supplements },
    { k: 'tools', name: '本轮工具记录', size: other },
    { k: 'fixed', name: '提示及预留', size: fixed },
  ].filter((p) => p.size > 0)
  const percent = Math.round((used / limit) * 1000) / 10
  return (
    <section className="ly-cctx-meter" aria-label="本机字符预算">
      <div className="ly-cctx-line">
        <div>
          <b>{real ? '请求占用' : '预计占用'}</b>{' '}
          <strong>
            {percent === 0 && used > 0 ? '<0.1' : percent === 100 && used < limit ? '>99.9' : percent}%
          </strong>
        </div>
        <span>
          {number(used)} / {number(limit)} 字符
        </span>
      </div>
      <div
        className="ly-cctx-bar"
        role="meter"
        aria-label="按字符折算的预算占用"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
      >
        {parts.map((p) => (
          <i key={p.name} data-segment={p.k} style={{ width: (p.size / limit) * 100 + '%' }} />
        ))}
      </div>
      <div className="ly-cctx-key">
        {parts.map((p) => (
          <span key={p.name}>
            <i data-segment={p.k} />
            {p.name} {number(p.size)}
          </span>
        ))}
      </div>
    </section>
  )
}

export function Paging({
  size,
  page,
  change,
  per = 12,
}: {
  size: number
  page: number
  change: (n: number) => void
  per?: number
}) {
  if (size <= per) return null
  const pages = Math.ceil(size / per)
  return (
    <div className="ly-cctx-paging">
      <button
        type="button"
        className="text-btn"
        onClick={() => change(page + 1)}
        disabled={page + 1 >= pages}
      >
        更早
      </button>
      <span>
        {Math.max(1, size - (page + 1) * per + 1)}–{size - page * per} / {number(size)}
      </span>
      <button type="button" className="text-btn" onClick={() => change(page - 1)} disabled={page === 0}>
        更新
      </button>
    </div>
  )
}
export function pageOf<T>(items: T[], page: number, per = 12) {
  const end = items.length - page * per
  return items.slice(Math.max(0, end - per), Math.max(0, end))
}
function MessageRow({
  thread,
  row,
  close,
  pattern,
}: {
  thread: Thread
  row: Row
  close: () => void
  pattern?: RegExp
}) {
  const item = thread.entries[row.index]
  const content = rowText(thread.entries, row)
  const match = pattern?.exec(content)
  const hit = match?.index ?? 0
  const start = Math.max(0, hit - 12)
  const from = start > 0 && /[\uDC00-\uDFFF]/.test(content[start]) ? start - 1 : start
  const lead = hit > 3000 ? hit - 550 : 0
  const bodyStart = lead > 0 && /[\uDC00-\uDFFF]/.test(content[lead]) ? lead - 1 : lead
  const locatable = !row.hidden && ui().page === 'thread' && ui().thread === thread.id
  const locate = () => {
    if (ui().thread !== thread.id || ui().page !== 'thread') return
    close()
    show({ focusEntry: item.id })
  }
  return (
    <details className="ly-cctx-item" data-state={row.state}>
      <summary>
        <div>
          <span>
            {row.index + 1} · {item.role === 'user' ? '提问' : '回答'}
          </span>
          <em>{row.goal ? '仅摘录' : rowNames[row.state]}</em>
        </div>
        <span>
          {row.hidden ? (
            row.reason
          ) : match ? (
            <>
              {from > 0 ? '…' : ''}
              {content.slice(from, hit)}
              <mark>{match[0]}</mark>
              {clip(content.slice(hit + match[0].length), 68, '…')}
            </>
          ) : (
            clip(content.replace(/\s+/gu, ' '), 88, '…')
          )}
        </span>
        <ChevronDown size={14} />
      </summary>
      <div className="ly-cctx-expanded">
        {row.reason && <small>{row.reason}</small>}
        <p>
          {bodyStart > 0 ? '…' : ''}
          {clip(content.slice(bodyStart), 3500, '…（剩余文字可回原消息查看）')}
        </p>
        {locatable && (
          <button className="text-btn" type="button" onClick={locate}>
            定位原文
            <ArrowUpRight size={14} />
          </button>
        )}
      </div>
    </details>
  )
}
function Messages({ thread, rows, close }: { thread: Thread; rows: Row[]; close: () => void }) {
  const [filter, select] = useState<RowState | 'all'>('all')
  const [page, go] = useState(0)
  const [text, search] = useState<string>()
  const needle = useDeferredValue(text?.trim() || '')
  const pattern = useMemo(
    () => (needle ? new RegExp(needle.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&'), 'iu') : undefined),
    [needle],
  )
  const counts: Record<RowState | 'all', number> = {
    all: rows.length,
    kept: 0,
    budget: 0,
    covered: 0,
    other: 0,
  }
  for (const r of rows) counts[r.state]++
  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (filter !== 'all' && r.state !== filter) return false
        return !pattern || (!r.hidden && pattern.test(rowText(thread.entries, r)))
      }),
    [filter, pattern, rows, thread.entries],
  )
  const active = Math.min(page, Math.max(0, Math.ceil(visible.length / 12) - 1))
  return (
    <section className="ly-cctx-history">
      <div className="ly-cctx-line">
        <h3>
          <History size={16} />
          历史消息
          <button
            className="icon-btn"
            type="button"
            aria-label={text === undefined ? '查找上文' : '收起查找'}
            title="查找上文"
            onClick={() => {
              search(text === undefined ? '' : undefined)
              go(0)
            }}
          >
            {text === undefined ? <Search size={15} /> : <X size={15} />}
          </button>
        </h3>
        <Paging size={visible.length} page={active} change={go} />
      </div>
      <div className="ly-cctx-filters" role="group" aria-label="筛选上文">
        {(['all', 'kept', 'budget', 'covered', 'other'] as const).map(
          (k) =>
            !!counts[k] && (
              <button
                type="button"
                key={k}
                aria-pressed={k === filter}
                onClick={() => {
                  select(k)
                  go(0)
                }}
              >
                {k === 'all' ? '全部' : rowNames[k]} {number(counts[k])}
              </button>
            ),
        )}
      </div>
      {text === undefined ? (
        <small>
          按原消息顺序展示本机可见的正文节选，敏感片段在此隐藏。条目标签表示是否带入上文，附件另计。
        </small>
      ) : (
        <div className="ly-cctx-find">
          <input
            className="input"
            type="search"
            aria-label="查找上文正文"
            placeholder="查找筛选范围内的可见正文"
            autoFocus
            autoComplete="off"
            maxLength={160}
            value={text}
            onChange={(e) => {
              search(e.target.value)
              go(0)
            }}
          />
          <small role="status">{needle === text.trim() ? number(visible.length) + ' 条' : '查找中'}</small>
        </div>
      )}
      {!!visible.length && (
        <div className="ly-cctx-rows">
          {pageOf(visible, active).map((row) => (
            <MessageRow key={row.index} thread={thread} row={row} close={close} pattern={pattern} />
          ))}
        </div>
      )}
    </section>
  )
}
export function Review({
  thread,
  report,
  real,
  close,
  goals,
}: {
  thread: Thread
  report: Report
  real: boolean
  close: () => void
  goals?: GoalActions
}) {
  const m = report.measure
  const { rows, source, files } = report
  const ask =
    real && rows && thread.entries[source.before]?.id === source.user
      ? thread.entries[source.before]
      : undefined
  const question = ask ? questionAt(ask, source, m) : ''
  function jump(index: number) {
    if (ui().page !== 'thread' || ui().thread !== thread.id || !thread.entries[index]) return
    close()
    show({ focusEntry: thread.entries[index].id })
  }
  return (
    <>
      <LocalMeter measure={m} real={real} />
      <small>
        {real ? '按当时的请求内容折算。' : '按首个请求估算。'}
        {real && source.range && '当时选择「' + rangeNames[source.range] + '」。'}
        {real
          ? ''
          : report.ordinary
            ? '已计入当前提示与工具声明。'
            : report.calibrated
              ? '参考相同模型、模式上次的提示与工具占用。'
              : '暂未计入动态提示和工具清单。'}
        {report.draftEmpty ? '草稿为空，按一个字符占位。' : ''}
        {m.images ? '含 ' + m.images + ' 张本轮图片，每张按 2,048 字符折算。' : ''}
        {m.reviewedImages
          ? '其中 ' + m.reviewedImages + ' 张来自本次核对的项目图片，只随这次请求提供。'
          : ''}
        字符数包含格式和预留空间，实际用量以服务返回的 Token 为准。
      </small>
      {!!m.segmented?.length && (
        <small>
          按需查阅材料 {m.segmented.map((n) => 'D' + n).join('、')}{' '}
          仅随提问带入开头。工具另行查到的片段可在回复下方查看。
        </small>
      )}
      {real && m.toolGroups && (
        <small>
          此次带入 {m.toolGroups.included} 项工具说明，共 {number(m.toolGroups.chars)} 字符。
          {m.toolGroups.deferred ? '另有 ' + m.toolGroups.deferred + ' 项按需提供。' : ''}
          {m.toolGroups.fullChars > m.toolGroups.chars
            ? '与一次带入全部工具相比，本次声明少 ' +
              number(m.toolGroups.fullChars - m.toolGroups.chars) +
              ' 字符。'
            : ''}
        </small>
      )}
      <div className="ly-cctx-outcome">
        <b>
          {real ? '带入' : '预计带入'} {number(m.included)} 条上文
        </b>
        {!!m.omitted && (
          <span className="ly-cctx-warning">
            受容量限制，{m.goals ? '未完整带入' : '略去'}较早的 {number(m.omitted)} 条
          </span>
        )}
        {source.stale ? (
          <span className="ly-cctx-warning">原记录已变化，摘录与旧历史均未带入。</span>
        ) : (
          !!source.cut && <span>整理前的 {source.cut} 条消息不再逐条带入</span>
        )}
      </div>
      {!!m.blockedTurn && m.used < m.limit * 0.85 && (
        <small>
          上文按完整问答向前选取。再往前一轮约 {number(m.blockedTurn)} 字符，剩余空间放不下整轮。
        </small>
      )}
      <GoalInfo thread={thread} report={report} actions={goals} close={close} />
      {!!source.brief && !!m.brief && (
        <details className="ly-cctx-note">
          <summary>
            固定要点 · {number(source.brief.chars)} 字符 <ChevronDown size={15} />
          </summary>
          {report.brief ? <p>{report.brief}</p> : <small>原要点已替换或清除，没有另存正文。</small>}
        </details>
      )}
      {!!source.noteId &&
        (m.note ? (
          <details className="ly-cctx-note">
            <summary>
              摘录正文 · {number(source.noteChars || 0)} 字符 <ChevronDown size={15} />
            </summary>
            {report.note ? <p>{report.note}</p> : <small>当时的摘录已替换或清除，未保留另一份正文。</small>}
          </details>
        ) : (
          <p className="ly-cctx-warning">空间不足，未带入整理摘录，也未恢复原历史。</p>
        ))}
      {real && source.guide && (
        <small>
          本轮问题含 {source.guide.count} 条文件夹约定，共 {number(source.guide.chars)}{' '}
          字符。回查只记录数量，不保留约定正文。
        </small>
      )}
      {!real && thread.workspace && report.mode !== 'chat' && (
        <small>文件夹约定在发送时核对，预估不含约定正文。</small>
      )}
      {!!m.priorReasoning && (
        <p className="ly-cctx-warning">
          此请求带入 {m.priorReasoning} 条旧回答的思考字段
          {m.reasoningChars?.prior ? '，共 ' + number(m.reasoningChars.prior) + ' 字符' : ''}。选「最近 3
          轮」或「不带上文」可停用历史思考。
        </p>
      )}
      {!!m.reasoningChars?.task && (
        <small>
          当前任务的连续工具调用还带入了 {number(m.reasoningChars.task)}{' '}
          个思考字段字符。保留这些内容是为了让模型接着处理同一件事。
        </small>
      )}
      {rows?.some((r) => r.hidden && r.state === 'kept') && (
        <p className="ly-cctx-warning">
          按原规则选入的上文包含受限消息。此处隐藏正文，整理时不会摘取这些消息。
        </p>
      )}
      {ask && !!question && (
        <details className="ly-cctx-note">
          <summary>
            <span>本轮问题 · {clip(question.replace(/\s+/gu, ' '), 46, '…')}</span>
            <ChevronDown size={15} />
          </summary>
          <p>{clip(question, 3500, '…（剩余文字可回原消息查看）')}</p>
        </details>
      )}
      {ask && !question && <small>无法安全还原当次问题，正文未展示。</small>}
      <Continuity measure={m} />
      {!!files.length && (
        <section className="ly-cctx-files">
          <h3>
            <FileText size={16} />
            文字资料
          </h3>
          {files.map((f) => (
            <div key={f.index}>
              <span className="ly-cctx-origin">
                <span>
                  D{f.index + 1} · {f.from} · {f.name}
                </span>
                {f.origin !== undefined &&
                  !!thread.entries[f.origin] &&
                  (ui().page === 'thread' && ui().thread === thread.id ? (
                    <button
                      type="button"
                      className="text-btn"
                      aria-label={'定位 D' + (f.index + 1) + ' 所在消息'}
                      onClick={() => jump(f.origin!)}
                    >
                      消息 {f.origin + 1}
                      <ArrowUpRight size={13} />
                    </button>
                  ) : (
                    <small>消息 {f.origin + 1}</small>
                  ))}
              </span>
              <span data-cut={!!(f.length && f.used !== undefined && f.used < f.length)}>
                {f.used === undefined
                  ? '当次用量未记录'
                  : !f.used
                    ? '未带入'
                    : f.length !== undefined && f.used < f.length
                      ? '前 ' + number(f.used) + ' / ' + number(f.length) + ' 字符'
                      : number(f.used) + ' 字符' + (f.length === f.used ? ' · 全部' : '')}
                {f.used !== undefined && f.previous !== undefined && f.previous !== f.used && (
                  <small>
                    比上次{f.used > f.previous ? '多' : '少'} {number(Math.abs(f.used - f.previous))} 字符
                  </small>
                )}
              </span>
            </div>
          ))}
          {!!m.withheld && <small>合计 {number(m.withheld)} 字符因容量限制未带入。</small>}
        </section>
      )}
      {rows === undefined ? (
        <small>原消息位置已改变，无法可靠地逐条对应。此处只列出当时记录的数量。</small>
      ) : rows.length > 0 ? (
        <Messages thread={thread} rows={rows} close={close} />
      ) : null}
    </>
  )
}

function UsageLine({ value }: { value?: Usage }) {
  if (!value || value.coverage === 'unknown') return <small>本次未收到 Token 用量。服务仍可能计费。</small>
  return (
    <div className="ly-cctx-usage">
      <b>
        {value.coverage === 'partial' ? '部分用量' : '服务回报'} · {number(value.total)} Token
      </b>
      <span>
        输入 {number(value.input)}　输出 {number(value.output)}
        {value.cached > 0 ? '　其中缓存命中 ' + number(value.cached) : ''}
      </span>
    </div>
  )
}
function stamp(item: ChatEntry) {
  const date = new Date(item.at)
  return (
    date.toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }) +
    ' · ' +
    (item.model || '回答')
  )
}

export function Records({
  thread,
  requested,
  close,
}: {
  thread: Thread
  requested?: string
  close: () => void
}) {
  const records = useMemo(() => {
    const hidden = labels(thread.entries)
    return thread.entries.filter((m, i) => m.role === 'assistant' && !hidden.has(i)).reverse()
  }, [thread.entries])
  const [which, select] = useState(requested)
  const [call, setCall] = useState(0)
  const answer =
    records.find((m) => m.id === which) ??
    (!which
      ? (records.find((m) => m.contextSources && m.rounds?.some((r) => r.context)) ?? records[0])
      : undefined)
  const rounds = answer?.rounds ?? []
  const round = rounds.find((r) => r.round === call) ?? rounds.at(-1)
  const detail = useMemo(
    () => (answer && round ? actual(thread, answer, round) : undefined),
    [thread, round, answer],
  )
  if (!records.length) return <p className="ly-cctx-none">还没有可核对的本机回答。</p>
  return (
    <>
      <div className="ly-cctx-records">
        <label>
          本机回答
          <select
            className="input"
            value={answer?.id || ''}
            aria-label="选择回答"
            onChange={(e) => {
              select(e.target.value)
              setCall(0)
            }}
          >
            {!answer && <option value="">此条记录已不可用</option>}
            {records.map((m, i) => (
              <option key={m.id} value={m.id}>
                第 {records.length - i} 条 · {stamp(m)}
              </option>
            ))}
          </select>
        </label>
        {!!rounds.length && (
          <label>
            模型请求
            <select
              className="input"
              aria-label="选择请求"
              value={round?.round}
              onChange={(e) => setCall(+e.target.value)}
            >
              {rounds.map((r) => (
                <option key={r.round} value={r.round}>
                  第 {r.round} / {rounds.length} 次
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {answer && (
        <>
          <UsageLine value={round ? round.usage : answer.usage} />
          {!!round?.model && round.model !== answer.model && <small>服务回报模型 · {round.model}</small>}
          {detail ? (
            <>
              <Review key={answer.id + '/' + call} thread={thread} report={detail} real close={close} />
              <small>按本机组装的请求核对。中断或报错时，无法仅凭本机记录判断服务是否收到完整请求。</small>
            </>
          ) : (
            <p className="ly-cctx-none">这次回答没有保存可核对的请求范围，无法还原当时带入的消息。</p>
          )}
        </>
      )}
    </>
  )
}

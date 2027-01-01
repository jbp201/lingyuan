import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CheckCheck, Download, ReceiptText, Square } from 'lucide-react'
import { data, openThread, safeError, scope, toast } from '../core/app'
import { engine, useAccount } from '../core/models'
import { formatQuota } from '../engine'
import { receiptWindow, useReceipts } from '../core/receipts'
import {
  chargeStatus,
  chargeSummary,
  chargeTable,
  resolveCharge,
  nextChargeBatch,
  taskCharges,
  type CheckedCharge,
  type ScopeKey,
} from '../core/task-charges'
import { Modal, Row, Toggle, Spinner, errorCaption } from './primitives'
import './task-usage.css'

function cacheShare(lines: ReturnType<typeof taskCharges>) {
  let input = 0,
    read = 0,
    reported = 0
  for (const { r, duplicate } of lines) {
    if (
      duplicate ||
      !r.input ||
      typeof r.cached !== 'number' ||
      !Number.isSafeInteger(r.input) ||
      !Number.isSafeInteger(r.cached) ||
      r.cached < 0 ||
      r.cached > r.input ||
      (!r.cacheReported && !r.cached)
    )
      continue
    input += r.input
    read += r.cached
    reported++
  }
  return input > 0 && read > 0 ? { input, read, reported } : undefined
}

interface Props {
  target: ScopeKey
  title: string
  close: () => void
}
const count = (n: number) => n.toLocaleString('zh-CN')
export default function TaskUsage({ target, title, close }: Props) {
  const [owner] = useState(scope)
  const records = useReceipts((s) => s.items)
  const ready = useReceipts((s) => s.ready)
  const site = useAccount((s) => s.snapshot)
  const [costs, commit] = useState(new Map<string, CheckedCharge>())
  const [limit, more] = useState(15)
  const [include, detail] = useState(false)
  const [progress, update] = useState('')
  const [busy, working] = useState(false)
  const [error, warning] = useState('')
  const active = useRef<AbortController | null>(null)
  const [focus, choose] = useState('')
  const rows = useMemo(() => taskCharges(records, data().threads, target), [records, target])
  const byReply = 'reply' in target
  const byPlan = 'thread' in target && !!target.plan
  const list = focus ? rows.filter((r) => (byPlan ? r.planSection?.id : r.thread) === focus) : rows
  const grouped = chargeSummary(list, costs)
  const cache = cacheShare(list)
  const { retry, rows: pending } = nextChargeBatch(list, costs)
  const names = new Map<string, string>()
  for (const row of byPlan ? [...rows].reverse() : rows) {
    if (byPlan && row.planSection) names.set(row.planSection.id, row.planSection.title)
    else names.set(row.thread, row.title)
  }
  const payable = !!site?.profile && scope() === owner && owner === 'account-' + site.profile.id
  const matched = useMemo(
    () => Array.from(costs.values()).filter((c) => c.state === 'matched').length,
    [costs],
  )
  const amount = (value: number) => (site ? formatQuota(site, value) : '—')
  const running = !!progress
  const resetMatches = () => {
    commit((known) => {
      const next = new Map(known)
      for (const line of list) next.delete(line.r.id)
      return next
    })
    warning('')
  }
  useEffect(() => () => active.current?.abort(), [])
  const check = async () => {
    if (!site || !payable || !pending.length || active.current) return
    warning('')
    const take = pending.slice(0, 20)
    const controller = (active.current = new AbortController())
    const signal = controller.signal
    try {
      for (let i = 0; i < take.length; i++) {
        const { r } = take[i]
        if (!r.request || signal.aborted || scope() !== owner) break
        update('正在核对 ' + (i + 1) + ' / ' + take.length)
        const query = {
          ...receiptWindow(r.at, site.maxLogDays),
          page: 1,
          pageSize: 20,
          type: 2,
          requestId: r.request,
        }
        const page = await engine.station.usage(query, signal)
        if (signal.aborted || scope() !== owner) break
        const match = resolveCharge(r.request, page)
        commit((known) => {
          // A still-missing row goes behind the untried rows, so when
          // more than twenty are delayed each one gets a turn.
          const next = new Map(known)
          next.delete(r.id)
          return next.set(r.id, match)
        })
        if (i + 1 < take.length) await new Promise<void>((ok) => setTimeout(ok, 300))
      }
    } catch (e) {
      if (!signal.aborted) warning(safeError(e) + ' 已保留核对过的记录。')
    } finally {
      active.current = null
      update('')
    }
  }
  const exportFile = async (format: 'csv' | 'xlsx') => {
    working(true)
    warning('')
    try {
      const { saveRows } = await import('./Spend')
      if (owner !== scope()) return
      const table = chargeTable(list, costs, site, include)
      await saveRows(table, byReply ? '本次回复用量' : '任务用量核对', format)
      if (owner === scope()) toast('核对表已导出。')
    } catch (e) {
      warning(safeError(e))
    } finally {
      working(false)
    }
  }
  return (
    <Modal
      title={
        byReply ? '本次回复用量' : byPlan ? '计划用量' : 'project' in target ? '项目对话用量' : '对话用量'
      }
      hint={title}
      close={close}
      extra="ly-cost"
    >
      {!ready ? (
        <div className="loading">
          <Spinner />
          读取本机回执
        </div>
      ) : !rows.length ? (
        <div className="ly-cost-none">
          <ReceiptText size={26} />
          <strong>还没有关联的本机回执</strong>
          <p>模型任务结束后再打开这里。已清理或超出本机保留范围的回执、其他设备运行的任务不会计入。</p>
        </div>
      ) : (
        <>
          {list.some((line) => line.member) && (
            <p className="footnote">含本轮分工产生的成员回执。后来在协作团队单独追问的用量另计。</p>
          )}
          {byPlan && (
            <p className="footnote">
              统计生成这份计划的回复及各步的调用，包括重试。可按步骤核对，未调用模型的手动标记不产生记录。
            </p>
          )}
          {names.size > 1 && (
            <select
              className="input"
              value={focus}
              onChange={(e) => {
                choose(e.target.value)
                more(15)
              }}
              disabled={running}
              aria-label={byPlan ? '选择计划步骤' : '选择项目对话'}
            >
              <option value="">{byPlan ? '整份计划' : '全部 ' + names.size + ' 条对话'}</option>
              {Array.from(names, ([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <div className="ly-cost-numbers">
            <div>
              <small>已报告 Token</small>
              <b>{grouped.known ? count(grouped.usage) : '—'}</b>
              <small>
                {grouped.known} / {list.length} 轮有记录
              </small>
            </div>
            <div>
              <small>灵元方案估算</small>
              <b>{grouped.estimated ? amount(grouped.quote) : '—'}</b>
              <small>
                {grouped.estimated} / {grouped.station} 轮可估算
              </small>
            </div>
            <div>
              <small>已匹配站点消费</small>
              <b>{grouped.matched ? amount(grouped.quota) : '—'}</b>
              <small>
                {grouped.matched} / {grouped.station} 轮已匹配
              </small>
            </div>
          </div>
          {cache && (
            <details className="ly-charge-cache">
              <summary>输入缓存命中 {Math.round((cache.read * 1000) / cache.input) / 10}%</summary>
              <p>
                按 {cache.reported} / {list.length} 轮已报缓存数据的请求统计。{count(cache.input)} 个输入
                Token 中，有 {count(cache.read)}{' '}
                个命中缓存。多轮工具调用可能会重复带入材料。缓存计费依模型服务而定。
              </p>
            </details>
          )}
          {grouped.station > 0 && (
            <div className="ly-charge-lookup">
              <div className="row wrap spread">
                <strong>
                  {running
                    ? progress
                    : retry
                      ? pending.length + ' 条暂未查到'
                      : pending.length
                        ? '还有 ' + pending.length + ' 条可以核对'
                        : '可查询请求已核对'}
                </strong>
                {running ? (
                  <button className="btn sm" onClick={() => active.current?.abort()}>
                    <Square size={12} />
                    停止
                  </button>
                ) : pending.length ? (
                  <button
                    className="btn sm primary"
                    onClick={() => void check()}
                    disabled={!payable || busy}
                  >
                    <CheckCheck size={15} />
                    {retry ? '重查未匹配' : '核对站点'} · {Math.min(20, pending.length)} 条
                  </button>
                ) : costs.size > 0 ? (
                  <button className="text-btn" disabled={busy} onClick={resetMatches}>
                    重新核对
                  </button>
                ) : null}
              </div>
              {payable ? (
                <details className="ly-charge-hint">
                  <summary>如何核对费用</summary>
                  <p>
                    {byReply ? '仅查询本次回复的请求。' : ''}按请求编号查询当前账号，每批最多 20
                    条。只统计唯一匹配的消费记录。未查到、退款和第三方结算均不计入站点合计。
                    刚完成的请求可能稍后才出现在账单里。重查只查询暂未查到的请求，保留已匹配的明细。
                  </p>
                  {retry && !running && (
                    <button type="button" className="text-btn" disabled={busy} onClick={resetMatches}>
                      重新核对当前范围
                    </button>
                  )}
                </details>
              ) : (
                <p>切换回原灵元账号后可核对。</p>
              )}
            </div>
          )}
          {errorCaption(error)}
          <h3>分组与模型</h3>
          <div className="group-list">
            {grouped.groups.map((g, i) => (
              <Row key={i} title={g.model} note={g.name + ' · ' + g.count + ' 轮'}>
                <span className="ly-charge-amount">
                  <b>{g.known ? count(g.tokens) + ' Token' : '用量未知'}</b>
                  <small>{g.matched ? '已匹配 ' + amount(g.quota) : '尚无站点金额'}</small>
                </span>
              </Row>
            ))}
          </div>
          <div className="row spread">
            <h3>逐轮回执</h3>
            <small>{list.length} 条</small>
          </div>
          <div className="ly-charge-rows">
            {list.slice(0, limit).map((line) => {
              const { r } = line
              const recorded = costs.get(r.id)
              const actual = recorded?.state === 'matched' ? recorded.row : undefined
              const label = chargeStatus(line, recorded)
              return (
                <details key={r.id}>
                  <summary>
                    <span>
                      <b>{r.model}</b>
                      {line.member && <small>协作 · {line.member.role}</small>}
                      {line.planSection && <small>{line.planSection.title}</small>}
                      <small>
                        {new Date(r.at).toLocaleString('zh-CN', { hour12: false })} · 第 {r.round} 轮
                      </small>
                    </span>
                    <span data-checked={!!actual}>{actual ? amount(actual.quota) : label}</span>
                  </summary>
                  <div>
                    {!byReply && (
                      <button
                        className="text-btn"
                        onClick={() => {
                          close()
                          openThread(line.thread, line.member?.reply ?? r.runId)
                        }}
                      >
                        {line.title}
                        <ArrowUpRight size={14} />
                      </button>
                    )}
                    <p>
                      {[
                        r.group,
                        r.token,
                        r.tokens === undefined ? 'Token 未提供' : count(r.tokens) + ' Token',
                        r.duration + ' 毫秒',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p>
                      {label}
                      {actual
                        ? ' · ' +
                          [actual.group, actual.model, actual.quota + ' 原始额度']
                            .filter(Boolean)
                            .join(' · ')
                        : ''}
                    </p>
                    {actual?.actualModel && actual.actualModel !== actual.model && (
                      <p>
                        站点报告的实际模型　<bdi>{actual.actualModel}</bdi>
                      </p>
                    )}
                    {r.tokens !== undefined && (
                      <dl className="ly-charge-usage">
                        {(
                          [
                            ['输入', r.input],
                            ['输出', r.output],
                            ['缓存', r.cacheReported === false ? undefined : r.cached],
                            ['思考', r.thinking],
                          ] as const
                        ).map(([name, value]) =>
                          value === undefined ? null : (
                            <div key={name}>
                              <dt>{name}</dt>
                              <dd>{count(value)}</dd>
                            </div>
                          ),
                        )}
                      </dl>
                    )}
                    {r.request && <code>{r.request}</code>}
                  </div>
                </details>
              )
            })}
          </div>
          {limit < list.length && (
            <button className="text-btn" onClick={() => more(limit + 30)}>
              继续查看 · 剩余 {list.length - limit} 条
            </button>
          )}
          <Row title="导出时附明细标识" note="附上任务标题、令牌名称与请求编号。不会附上消息正文。">
            <Toggle label="导出时附明细标识" value={include} onChange={detail} disabled={busy} />
          </Row>
          <div className="row wrap">
            <button className="btn" onClick={() => void exportFile('xlsx')} disabled={running || busy}>
              {busy ? <Spinner /> : <Download size={15} />}导出 Excel
            </button>
            <button className="btn" onClick={() => void exportFile('csv')} disabled={running || busy}>
              导出 CSV
            </button>
          </div>
          <p className="footnote">
            仅使用本机当前账号保留的最近 1,600 轮请求中，可与本机对话关联的记录。
            {matched ? '本次站点核对结果仅在窗口打开期间保留。' : ''}未匹配的金额留空。
          </p>
        </>
      )}
    </Modal>
  )
}

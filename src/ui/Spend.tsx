import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Copy, Download, ReceiptText, Search, Settings2, Trash2, Wallet } from 'lucide-react'
import { formatQuota, type LogRow, type StationSnapshot, type TrendPoint } from '../engine'
import { engine } from '../core/models'
import {
  clearReceipts,
  localStart,
  updateBudget,
  useReceipts,
  type BudgetPeriod,
  type Receipt,
} from '../core/receipts'
import { data, openThread, toast, update, useData, warn, when } from '../core/app'
import { platform } from '../platform'
import { copyText } from '../core/clipboard'
import { Confirm, Empty, Field, IconButton, Modal, Row, errorCaption } from './primitives'

type Cell = number | string
const numbers = (n: number) => n.toLocaleString('zh-CN')
export async function saveRows(rows: Cell[][], title: string, format: 'xlsx' | 'csv') {
  if (rows.length < 2) throw new Error('没有可导出的记录。')
  const name = title + '-' + new Date().toLocaleDateString('sv-SE')
  if (format === 'csv') {
    const quote = (c: Cell) =>
      typeof c === 'number'
        ? String(c)
        : '"' + c.replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"', '""') + '"'
    const csv = rows.map((a) => a.map(quote).join(',')).join('\r\n')
    await platform.saveFile(name + '.csv', 'text/csv', new TextEncoder().encode('\uFEFF' + csv))
    return
  }
  const XLSX = await import('exceljs')
  const book = new XLSX.Workbook()
  book.creator = '灵元'
  const sheet = book.addWorksheet(title)
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  sheet.addRows(rows)
  const head = sheet.getRow(1)
  head.height = 25
  head.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF393383' } }
    c.font = { name: 'Microsoft YaHei UI', color: { argb: 'FFFFFFFF' }, size: 10, bold: true }
    c.alignment = { vertical: 'middle', horizontal: 'center' }
  })
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: rows[0].length } }
  for (let i = 1; i <= rows[0].length; i++) {
    const col = sheet.getColumn(i)
    col.width = Math.min(
      53,
      Math.max(
        15,
        ...rows.slice(0, 100).map((r) => String(r[i - 1] ?? '').replace(/[^\x00-\xff]/g, 'aa').length + 4),
      ),
    )
  }
  const bytes = await book.xlsx.writeBuffer()
  await platform.saveFile(
    name + '.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    new Uint8Array(bytes),
  )
}
export function usageRows(s: StationSnapshot, rows: LogRow[]): Cell[][] {
  const money = (n: number) =>
    s.currency === 'TOKENS' ? n : Number(((n * s.exchangeRate) / s.quotaPerUnit).toFixed(8))
  return [
    [
      '时间（本机）',
      '分组',
      '令牌',
      '模型',
      '实际模型',
      '输入 tokens',
      '输出 tokens',
      '命中缓存',
      '耗时（秒）',
      '流式',
      '用量（' + s.currency + '）',
      '原始额度',
      '请求 ID',
      '类型',
    ],
    ...rows.map((r) => [
      new Date(r.at * 1000).toLocaleString('zh-CN', { hour12: false }),
      r.group,
      r.token,
      r.model,
      r.actualModel || '',
      r.input,
      r.output,
      r.cached,
      r.seconds,
      r.stream ? '是' : '否',
      r.quotaReported === false ? '' : money(r.quota),
      r.quotaReported === false ? '' : r.quota,
      r.requestId,
      r.type,
    ]),
  ]
}

type Plot = { label: string; at: number; quota: number; requests: number; tokens: number }
export function windowSeries(when: number, days: number, points: TrendPoint[]): Plot[] {
  const end = new Date(when * 1000)
  const bins: Plot[] = []
  if (days === 1) {
    for (let h = 0; h < 24; h++) {
      const d = new Date(end)
      d.setHours(h, 0, 0, 0)
      bins.push({
        at: d.getTime() / 1000,
        label: String(h).padStart(2, '0') + ':00',
        quota: 0,
        requests: 0,
        tokens: 0,
      })
    }
  } else {
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(end)
      d.setDate(end.getDate() - i)
      d.setHours(0, 0, 0, 0)
      bins.push({
        at: d.getTime() / 1000,
        label: d.getMonth() + 1 + '/' + d.getDate(),
        quota: 0,
        requests: 0,
        tokens: 0,
      })
    }
  }
  for (const p of points) {
    const slot = bins.findLast((row) => row.at <= p.at)
    if (slot && p.at <= when) {
      slot.quota += p.quota
      slot.requests += p.requests
      slot.tokens += p.tokens
    }
  }
  return bins
}
export function UsageTrend({
  s,
  days,
  to,
  take,
}: {
  s: StationSnapshot
  days: number
  to: number
  take: (model: string) => void
}) {
  const [points, setPoints] = useState<TrendPoint[] | null>(null)
  const [problem, setProblem] = useState(false)
  const [metric, setMetric] = useState<'quota' | 'requests' | 'tokens'>('quota')
  const [at, select] = useState(-1)
  const [all, expand] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    setProblem(false)
    setPoints(null)
    select(-1)
    void engine.station
      .trend({ from: localStart(days, to * 1000), to }, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setPoints(rows)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setProblem(true)
      })
    return () => ctrl.abort()
  }, [days, to, s.profile?.id])
  const series = useMemo(() => windowSeries(to, days, points || []), [to, days, points])
  const models = useMemo(() => {
    const totals = new Map<string, number>()
    for (const p of points || []) totals.set(p.model, (totals.get(p.model) || 0) + p[metric])
    return [...totals].sort((a, b) => b[1] - a[1])
  }, [points, metric])
  const max = Math.max(1, ...series.map((m) => m[metric]))
  const format = (n: number) =>
    metric === 'quota' ? formatQuota(s, n) : numbers(n) + (metric === 'requests' ? ' 次' : ' tokens')
  const total = series.reduce((value, v) => value + v[metric], 0)
  const active = series[at]
  if (problem) return <p className="footnote">站点暂未返回趋势，仍可查看下方的使用明细。</p>
  if (!points?.length) return null
  return (
    <section className="trend">
      <div className="row spread wrap">
        <strong>账号趋势</strong>
        <div className="switch-tabs">
          {(['quota', 'requests', 'tokens'] as const).map((k, i) => (
            <button key={k} data-active={metric === k} onClick={() => setMetric(k)}>
              {['用量', '次数', 'Tokens'][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="plot-value">
        <span>{active?.label || '全部模型'}</span>
        <b>{format(active ? active[metric] : total)}</b>
        {active && (
          <button className="text-btn" onClick={() => select(-1)}>
            看合计
          </button>
        )}
      </div>
      <div className="plot-grid">
        {series.map((bin, i) => (
          <button
            key={i}
            className="plot-column"
            aria-label={bin.label + ' ' + format(bin[metric])}
            title={bin.label + ' ' + format(bin[metric])}
            onMouseEnter={() => select(i)}
            onClick={() => select(i)}
            onFocus={() => select(i)}
            data-active={at === i}
            disabled={bin.at > to}
          >
            <span style={{ height: bin[metric] ? Math.max(2, (bin[metric] / max) * 100) + '%' : '2px' }} />
          </button>
        ))}
      </div>
      <div className="plot-label">
        {[
          ...new Set([
            0,
            Math.floor((series.length - 1) * 0.25),
            Math.floor((series.length - 1) * 0.5),
            Math.floor((series.length - 1) * 0.75),
            series.length - 1,
          ]),
        ].map((i) => (
          <span key={i}>{series[i]?.label}</span>
        ))}
      </div>
      <div className="model-rank">
        {models.slice(0, all ? models.length : 4).map(([name, n]) => (
          <button key={name} title={'按 ' + name + ' 查账'} onClick={() => take(name)}>
            <span>{name || '未标注'}</span>
            <i>
              <b style={{ width: (total ? Math.max(0, (n / total) * 100) : 0) + '%' }} />
            </i>
            <small>
              {format(n)} <ArrowUpRight size={13} />
            </small>
          </button>
        ))}
      </div>
      {models.length > 4 && (
        <button className="text-btn" onClick={() => expand(!all)}>
          {all ? '收起模型' : '查看全部 ' + models.length + ' 个模型'}
        </button>
      )}
      <p className="footnote">账号趋势按设备本地时间归集，更新可能延迟。点击模型可筛选下方明细。</p>
    </section>
  )
}

export function BudgetBox({ s }: { s: StationSnapshot }) {
  const budget = useData((d) => d.budget),
    period = useData((d) => d.budgetPeriod)
  const snapshot = useReceipts((v) => v.budget)
  const issue = useReceipts((v) => v.issue)
  const [editor, setEditor] = useState(false)
  const [range, setRange] = useState<BudgetPeriod>(period)
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const start = () => {
    setRange(period)
    setAmount(
      budget
        ? String(
            s.currency === 'TOKENS'
              ? budget
              : Number(((budget * s.exchangeRate) / s.quotaPerUnit).toFixed(6)),
          )
        : '',
    )
    setEditor(true)
    setError('')
  }
  const save = (enabled = true) => {
    const value = enabled
      ? Math.round(
          s.currency === 'TOKENS' ? Number(amount) : (Number(amount) * s.quotaPerUnit) / s.exchangeRate,
        )
      : 0
    if (enabled && (!Number.isSafeInteger(value) || value <= 0)) return setError('请填写有效的提醒额度。')
    update({ budget: value, budgetPeriod: range })
    updateBudget(engine.station, s)
    setEditor(false)
    toast(enabled ? '已设置本机预算提醒' : '预算提醒已关闭')
  }
  const used = snapshot ? Math.max(0, snapshot.value) : null
  const percent = budget && used !== null ? Math.round((used / budget) * 100) : 0
  return (
    <>
      <div className="budget">
        <div className="row spread wrap">
          <span className="row">
            <Wallet size={16} />
            {budget ? '本' + (period === 'day' ? '日' : '月') + '预算' : '本机预算提醒'}
          </span>
          {budget > 0 && (
            <span className={percent >= 100 ? 'danger' : 'muted'}>
              {used !== null ? formatQuota(s, used) : '待更新'} / {formatQuota(s, budget)}
            </span>
          )}
          <button className="text-btn" onClick={start}>
            <Settings2 size={14} />
            {budget ? '修改' : '设置预算'}
          </button>
        </div>
        {budget > 0 && (
          <div className="meter">
            <div
              style={{
                width: Math.min(100, percent) + '%',
                background:
                  percent >= 100 ? 'var(--danger)' : percent >= 80 ? 'var(--warning)' : 'var(--accent)',
              }}
            />
          </div>
        )}
        {issue && <p className="footnote">{issue}</p>}
      </div>
      {editor && (
        <Modal
          small
          title="本机预算提醒"
          close={() => setEditor(false)}
          foot={
            <>
              {budget > 0 && (
                <button className="btn" onClick={() => save(false)}>
                  关闭提醒
                </button>
              )}
              <button className="btn primary" onClick={() => save(true)}>
                保存提醒
              </button>
            </>
          }
        >
          <div className="form-stack">
            <Field label="周期">
              <select value={range} onChange={(e) => setRange(e.target.value as BudgetPeriod)}>
                <option value="day">本日</option>
                <option value="month">本月</option>
              </select>
            </Field>
            <Field label={'总计额度（' + s.currency + '）'}>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="输入提醒金额"
              />
            </Field>
            {errorCaption(error)}
            <p className="explain">
              按灵元站点的账号总消费提醒，包含其他应用的用量。账号更新和任务完成时核对 80% 与 100%
              两档。提醒不会停止计费，实际限制可在「模型与分组」设置令牌额度。
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}

export function LocalLedger({
  s,
  lookup,
}: {
  s?: StationSnapshot
  lookup: (requestId: string, at: number) => void
}) {
  const history = useReceipts((v) => v.items)
  const [query, filter] = useState('')
  const [limit, more] = useState(30)
  const [detail, select] = useState<Receipt>()
  const [confirm, ask] = useState(false)
  const anyAccount = !!s?.profile
  const list = history.filter((r) =>
    [r.group, r.model, r.provider, r.request, r.token]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const thread = detail && data().threads.find((t) => t.entries.some((e) => e.id === detail.runId))
  const columns = [
    '本轮开始时间（本机）',
    '来源',
    '模型',
    '分组',
    '令牌',
    '请求 ID',
    '输入',
    '输出',
    '缓存',
    '思考',
    '总量',
    '耗时 ms',
    '结果',
  ]
  const provider = (r: Receipt) =>
    r.provider === 'station' ? '灵元' : r.provider === 'custom' ? '自定义' : 'DeepSeek'
  const download = () =>
    saveRows(
      [
        columns,
        ...list.map((r) => [
          new Date(r.at).toLocaleString('zh-CN'),
          provider(r),
          r.model,
          r.group || '',
          r.token || '',
          r.request || '',
          r.input ?? '',
          r.output ?? '',
          r.cached ?? '',
          r.thinking ?? '',
          r.tokens ?? '',
          r.duration,
          r.finish,
        ]),
      ],
      '灵元本机回执',
      'xlsx',
    )
  return (
    <>
      <div className="row wrap">
        <div className="search-box flex-1">
          <Search size={15} />
          <input
            type="search"
            placeholder="查找模型或请求 ID"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        </div>
        <button className="btn" disabled={!list.length} onClick={() => void download().catch(warn)}>
          <Download size={15} />
          Excel
        </button>
        <IconButton
          icon={Trash2}
          disabled={!history.length}
          label="清空本机回执"
          onClick={() => ask(true)}
        />
      </div>
      <p className="footnote">
        本机最近 1,600
        轮模型请求。每一轮单独记录，不包含问题正文。直连请求由对应服务商结算，回执不等同于扣费。
      </p>
      {list.length ? (
        <div className="group-list">
          {list.slice(0, limit).map((r) => (
            <Row
              key={r.id}
              icon={ReceiptText}
              title={r.model}
              note={provider(r) + ' · ' + when(r.at) + ' · 第 ' + r.round + ' 轮'}
              onClick={() => select(r)}
            >
              <small>{r.tokens == null ? '用量未知' : numbers(r.tokens) + ' tokens'}</small>
            </Row>
          ))}
        </div>
      ) : (
        <Empty icon={ReceiptText} title="尚无本机回执" hint="模型任务结束后，可以在这里查看每轮调用。" />
      )}
      {list.length > limit && (
        <button className="btn" onClick={() => more((v) => v + 30)}>
          加载更多
        </button>
      )}
      {detail && (
        <Modal small title="本机回执" close={() => select(undefined)}>
          <div className="group-list">
            <Row title={detail.model} note={new Date(detail.at).toLocaleString('zh-CN')} />
            {(detail.group || detail.token) && (
              <Row title="分组与令牌" note={[detail.group, detail.token].filter(Boolean).join(' · ')} />
            )}
            {detail.tokens == null && (
              <p className="footnote">
                本轮未收到用量数据，无法判断实际扣费。请先核对
                {detail.provider === 'station' ? '站点明细' : '服务商账单'}再重试。
              </p>
            )}
            <Row title="输入与输出">
              {detail.input ?? '—'} / {detail.output ?? '—'}
            </Row>
            <Row title="缓存命中与思考">
              {detail.cached ?? '—'} / {detail.thinking ?? '—'}
            </Row>
            <Row title="耗时">{(detail.duration / 1000).toFixed(2)} 秒</Row>
            {s && detail.estimate != null && (
              <Row title="按所选方案估算" note="实际消费以站点明细为准">
                {formatQuota(s, detail.estimate)}
              </Row>
            )}
            {detail.request && (
              <Row title="请求 ID" note={detail.request}>
                <IconButton
                  icon={Copy}
                  label="复制请求 ID"
                  onClick={() =>
                    void copyText(detail.request!)
                      .then(() => toast('已复制'))
                      .catch(warn)
                  }
                />
              </Row>
            )}
            {thread && <Row title="回到原任务" note={thread.title} onClick={() => openThread(thread.id)} />}
            {detail.provider === 'station' && anyAccount && detail.request && (
              <Row
                title="查找站点明细"
                note="按本轮请求的时间和 ID 定位"
                onClick={() => {
                  lookup(detail.request!, detail.at)
                  select(undefined)
                }}
              />
            )}
          </div>
        </Modal>
      )}
      {confirm && (
        <Confirm
          title="清空本机回执？"
          danger
          action="清空"
          close={() => ask(false)}
          confirm={clearReceipts}
        >
          对话内容与站点原始账单都会保留。
        </Confirm>
      )}
    </>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  CalendarRange,
  ChevronRight,
  CircleHelp,
  FileChartColumn,
  ListFilter,
  RefreshCw,
  X,
} from 'lucide-react'
import { data, safeError, scope } from '../core/app'
import { useReceipts } from '../core/receipts'
import { engine } from '../core/models'
import { formatQuota, type StationSnapshot } from '../engine'
import { dateKey, shortDay } from '../planner/dates'
import { Field, Spinner, errorCaption } from '../ui/primitives'
import {
  allBuckets,
  analyse,
  apply,
  breakdown,
  categories,
  daysOf,
  intervals,
  keyOf,
  labelOf,
  metrics,
  pickDates,
  rangeFor,
  total,
  type Analysis,
  type Breakdown,
  type Bucket,
  type Filter,
  type Metric,
  type QueryRange,
  type Total,
} from './analysis'
import { Details, ExportReport } from './Details'
import './analysis.css'

type Props = { site: StationSnapshot; lookup: (key: string, at: number) => void }
const count = (n: number) => n.toLocaleString('zh-CN')
const metricKeys = Object.keys(metrics) as Metric[]

function DrawDays({
  days,
  site,
  metric,
  focus,
  choose,
}: {
  days: Breakdown[]
  site: StationSnapshot
  metric: Metric
  focus?: string
  choose: (day?: string) => void
}) {
  const top = Math.max(0, ...days.map((d) => d[metric]))
  const [hover, peek] = useState<string>()
  const peak = days.find((day) => day[metric] === top)
  const selected = days.find((day) => day.key === (hover || focus)) || peak
  const current = (row: Breakdown) =>
    metric === 'quota'
      ? row.known
        ? formatQuota(site, row.quota)
        : row.count
          ? '未提供'
          : '无记录'
      : count(row[metric])
  return (
    <section className="ly-usage-day">
      <div className="ly-usage-line">
        <h2>每日{metrics[metric]}</h2>
        {selected && (
          <b>
            {focus || hover ? '' : '峰值 · '}
            {selected.label}　{current(selected)}
          </b>
        )}
      </div>
      <div className="ly-usage-chart" aria-label="选择日期查看明细">
        {days.map((row) => (
          <button
            key={row.key}
            disabled={!row.count}
            aria-pressed={focus === row.key}
            title={row.label + ' · ' + current(row)}
            aria-label={row.label + ' · ' + current(row)}
            onMouseEnter={() => peek(row.key)}
            onMouseLeave={() => peek(undefined)}
            onFocus={() => peek(row.key)}
            onBlur={() => peek(undefined)}
            onClick={() => choose(focus === row.key ? undefined : row.key)}
          >
            <span>
              <i
                style={{ height: (top > 0 ? Math.max(0, row[metric] / top) * 100 : 0) + '%' }}
                data-has={row.count > 0}
              />
            </span>
            <small>{days.length < 9 ? shortDay(row.key) : row.key.slice(5).replace('-', '/')}</small>
          </button>
        ))}
      </div>
      <p className="footnote">选中一天可查看当天的分布。日期按本机时区划分，未上报额度的消费不计入金额。</p>
    </section>
  )
}

function Results({ site, report, lookup }: Props & { report: Analysis }) {
  const [dimension, group] = useState<Bucket>('group')
  const [metric, measure] = useState<Metric>('quota')
  const [filters, set] = useState<Filter>({})
  const [limit, more] = useState(12)
  const [view, open] = useState<'export' | 'details'>()
  const rows = useMemo(() => apply(report.rows, filters), [report, filters])
  const sum = useMemo(() => total(rows), [rows])
  const chart = useMemo(
    () => daysOf(report.range, apply(report.rows, { ...filters, day: undefined })),
    [report, filters],
  )
  const lines = useMemo(() => breakdown(rows, dimension, metric), [rows, dimension, metric])
  const active = allBuckets.filter((k) => filters[k] !== undefined)
  const label = (field: Bucket) => {
    const row = report.rows.find((r) => keyOf(r, field) === filters[field])
    return row ? labelOf(row, field) : ''
  }
  const match = (field: Bucket, key?: string) => {
    set({ ...filters, [field]: key })
    more(12)
    if (key !== undefined && field === dimension)
      group(allBuckets.find((k) => k !== dimension && filters[k] === undefined && k !== 'day') || 'day')
  }
  const show = (r: Total, k: Metric) =>
    k !== 'quota' ? count(r[k]) : r.known ? formatQuota(site, r.quota) : '未提供'
  const totalValue = sum[metric]
  const reset = () => {
    set({})
    more(12)
  }
  const close = () => open(undefined)
  return (
    <>
      <div className="ly-usage-line ly-usage-ready">
        <div>
          <b>
            {report.range.first} 至 {report.range.last}
          </b>
          <p>
            截至 {new Date(report.range.to * 1000).toLocaleTimeString('zh-CN', { hour12: false })} ·
            站点返回 {count(report.returned)} 条，其中消费 {count(report.rows.length)} 条
          </p>
        </div>
        <div className="row wrap">
          <button className="btn sm" disabled={!rows.length} onClick={() => open('details')}>
            <ListFilter size={15} />
            核对明细
          </button>
          <button className="btn sm" disabled={!rows.length} onClick={() => open('export')}>
            <ArrowDownToLine size={15} />
            导出分析
          </button>
        </div>
      </div>
      {!!active.length && (
        <div className="ly-usage-active">
          {active.map((k) => (
            <button key={k} className="chip" onClick={() => match(k)}>
              <span>
                {categories[k]} · {label(k)}
              </span>
              <X size={14} />
            </button>
          ))}
          <button className="text-btn" onClick={reset}>
            清空筛选
          </button>
        </div>
      )}
      {report.rows.length ? (
        <>
          <div className="ly-usage-metrics">
            {metricKeys.map((key) => (
              <button key={key} aria-pressed={metric === key} onClick={() => measure(key)}>
                <small>{key === 'quota' ? '已知消费' : metrics[key]}</small>
                <strong>{show(sum, key)}</strong>
                <span>
                  {key === 'quota'
                    ? count(sum.known) + ' 条返回额度'
                    : key === 'tokens'
                      ? count(sum.input) + ' 输入 · ' + count(sum.output) + ' 输出'
                      : count(sum.linked) + ' 条对应本机任务'}
                </span>
              </button>
            ))}
          </div>
          {sum.known !== sum.count && (
            <p className="alert-panel">
              {count(sum.count - sum.known)} 条消费没有返回额度。金额、占比和均值只统计已上报的部分。
            </p>
          )}
          {chart.length > 1 && (
            <DrawDays
              days={chart}
              focus={filters.day}
              site={site}
              metric={metric}
              choose={(day) => match('day', day)}
            />
          )}
          <div className="ly-usage-group">
            <div className="ly-usage-line">
              <h2>按{categories[dimension]}查看</h2>
              <div className="ly-usage-pills" role="group" aria-label="分析维度">
                {allBuckets.map((k) => (
                  <button
                    key={k}
                    aria-pressed={dimension === k}
                    onClick={() => {
                      group(k)
                      more(12)
                    }}
                  >
                    {categories[k]}
                  </button>
                ))}
              </div>
            </div>
            <div className="ly-usage-bars">
              {lines.slice(0, limit).map((row) => {
                const portion = totalValue > 0 ? Math.max(0, row[metric] / totalValue) : 0
                const known = metric !== 'quota' || row.known > 0
                return (
                  <button
                    key={row.key}
                    disabled={filters[dimension] === row.key}
                    aria-label={'筛选' + categories[dimension] + '「' + row.label + '」'}
                    onClick={() => match(dimension, row.key)}
                  >
                    <span className="ly-usage-pair">
                      <b>{row.label}</b>
                      <span>
                        {show(row, metric)}{' '}
                        <small>{totalValue > 0 && known ? (portion * 100).toFixed(1) + '%' : '—'}</small>
                      </span>
                    </span>
                    <span className="ly-usage-meter">
                      <i style={{ width: Math.min(100, portion * 100) + '%' }} />
                    </span>
                    <span className="ly-usage-supplement">
                      <span>
                        {count(row.count)} 次 · {count(row.tokens)} tokens
                      </span>
                      <span>
                        {metric === 'quota'
                          ? row.known
                            ? '单次均额 ' + formatQuota(site, row.quota / row.known)
                            : '额度未提供'
                          : show(row, 'quota')}
                      </span>
                    </span>
                  </button>
                )
              })}
              {lines.length > limit && (
                <button className="text-btn" onClick={() => more(limit + 40)}>
                  显示更多（剩余 {count(lines.length - limit)} 项）
                </button>
              )}
            </div>
            {dimension === 'project' && (
              <p className="footnote">
                按本机目前的项目归属统计。只有站点明细和本机回执中都能唯一对应的请求编号，才关联到本机对话。复制对话不会转入原有费用，不会用标题或日期猜测归属。
              </p>
            )}
            {dimension === 'token' && (
              <p className="footnote">令牌按站点返回的名称合并，同名令牌会归到一项。</p>
            )}
          </div>
          <p className="footnote">
            点上方指标可以切换图表。点一行可继续筛选，明细与 Excel 会跟随当前选择。
          </p>
        </>
      ) : (
        <p className="ly-usage-note">这个时间段没有消费记录。请检查日期，或稍后重试。</p>
      )}
      <div className="ly-usage-note">
        <CircleHelp size={16} />
        <span>
          期间另有 {count(report.faults)} 条错误、{count(report.refunds)} 条退款、{count(report.other)}{' '}
          条其他记录。只合计站点的消费记录，未抵扣退款。币种和换算按当前站点设置显示。
        </span>
      </div>
      {view === 'details' && <Details site={site} rows={rows} close={close} lookup={lookup} />}
      {view === 'export' && (
        <ExportReport site={site} rows={rows} close={close} filters={filters} report={report} />
      )}
    </>
  )
}

export default function AccountAnalysis({ site, lookup }: Props) {
  const limit = Math.max(1, Math.floor(site.maxLogDays || 30))
  const [dates, set] = useState(() => pickDates(limit >= 7 ? '近 7 天' : '今天'))
  const [report, show] = useState<Analysis>()
  const [error, fail] = useState('')
  const [progress, update] = useState<number>()
  const request = useRef<AbortController | null>(null)
  const busy = progress !== undefined
  useEffect(
    () => () => {
      request.current?.abort()
      request.current = null
    },
    [],
  )
  const change = (value: typeof dates) => {
    set(value)
    fail('')
  }
  const fetchReport = async () => {
    if (request.current || !site.profile) return
    let range: QueryRange
    try {
      range = rangeFor(dates, limit)
    } catch (e) {
      fail(safeError(e))
      return
    }
    const controller = new AbortController()
    request.current = controller
    const owner = scope()
    fail('')
    update(0)
    try {
      const raw = await engine.station.exportUsage(
        { from: range.from, to: range.to },
        controller.signal,
        (n) => {
          if (!controller.signal.aborted) update(n)
        },
      )
      if (owner !== scope() || controller.signal.aborted) return
      show(analyse(range, raw, useReceipts.getState().items, data().threads, data().projects))
    } catch (e) {
      if (owner === scope() && !controller.signal.aborted) fail(safeError(e))
    } finally {
      if (request.current === controller) {
        request.current = null
        update(undefined)
      }
    }
  }
  const changed = report && (dates.first !== report.range.first || dates.last !== report.range.last)
  return (
    <section className="ly-usage-analysis" aria-label="用量分析">
      <section className="ly-usage-query">
        <div className="ly-usage-line">
          <h2>
            <CalendarRange size={17} /> 分析期间
          </h2>
          <div className="ly-usage-pills" role="group" aria-label="分析期间">
            {intervals.map((name) => {
              const range = pickDates(name)
              return (
                <button
                  key={name}
                  disabled={busy}
                  aria-pressed={dates.first === range.first && dates.last === range.last}
                  onClick={() => change(range)}
                >
                  {name}
                </button>
              )
            })}
          </div>
        </div>
        <div className="ly-usage-dates">
          <Field label="起始日期">
            <input
              type="date"
              max={dates.last || dateKey()}
              disabled={busy}
              value={dates.first}
              onChange={(e) => change({ ...dates, first: e.target.value })}
            />
          </Field>
          <Field label="结束日期">
            <input
              type="date"
              min={dates.first}
              max={dateKey()}
              disabled={busy}
              value={dates.last}
              onChange={(e) => change({ ...dates, last: e.target.value })}
            />
          </Field>
          {busy ? (
            <button className="btn" onClick={() => request.current?.abort()}>
              <Spinner />
              取消 · {count(progress)} 条
            </button>
          ) : (
            <button className="btn primary" onClick={() => void fetchReport()}>
              {report && !changed ? <RefreshCw size={16} /> : <FileChartColumn size={16} />}
              {report && !changed ? '刷新分析' : '读取站点明细'}
            </button>
          )}
        </div>
        <p className="footnote">
          一次最多读取 {limit.toLocaleString()} 天、20,000 条记录，仅在本机分析。离开此页后不保留这份报表。
        </p>
        {site.logExportEnabled === false && (
          <p className="alert-panel">
            站点当前未对普通用户开放完整日志导出。可用权限以服务器返回结果为准，仍可使用站点账单和本机回执。
          </p>
        )}
        {errorCaption(error)}
      </section>
      {report && changed && (
        <p className="alert-panel">日期已调整。下方仍是上次结果，点击「读取站点明细」更新。</p>
      )}
      {report ? (
        <Results
          key={report.range.from + '-' + report.range.to}
          site={site}
          lookup={lookup}
          report={report}
        />
      ) : (
        <div className="ly-usage-intro">
          <FileChartColumn size={32} />
          <b>看看费用花在哪些工作上</b>
          <p>按分组、模型、令牌、项目和日期查看分布。使用你的站点记录，无需调用模型。</p>
          {!busy && (
            <button className="text-btn" onClick={() => void fetchReport()}>
              生成本期分析 <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
    </section>
  )
}

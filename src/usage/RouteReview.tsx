import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarRange,
  ChevronRight,
  Download,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  WalletCards,
} from 'lucide-react'
import { safeError, scope, show, useData, useStoreStatus } from '../core/app'
import { account, engine, useBinding } from '../core/models'
import { useReceipts } from '../core/receipts'
import type { StationSnapshot } from '../engine'
import { addDays, dateKey } from '../planner/dates'
import { Field, Spinner, errorCaption } from '../ui/primitives'
import { rangeFor, type Interval, type QueryRange } from './analysis'
import { billLabels, billingIndex, reconcile, type Ledger, type Observation } from './review-billing'
import { instant, numberText as n } from './review-format'
import { reviewLink, type ReviewSelection } from './review-link'
import { exclusions, reviewSamples, type LocalReview } from './review-samples'
import {
  align,
  byGroup,
  compareGroups,
  dayOfSample,
  describe,
  groupBy,
  options,
  preferred,
  projectsFor,
} from './review-stats'
import { CompareGroups, GroupOverview, ReviewReadout, type Inspect } from './ReviewGroups'
import { ReviewDetails, ReviewExport } from './ReviewDetails'
import { ReviewFinder } from './ReviewFinder'
import './review.css'

type Props = { site?: StationSnapshot; initial?: ReviewSelection; lookup: (id: string, at: number) => void }
function lastDays(days: number): Interval {
  const last = dateKey()
  return { first: addDays(last, 1 - days), last }
}
function localPeriod(span: Interval): { range?: QueryRange; error?: string } {
  try {
    return { range: rangeFor(span, Infinity) }
  } catch (reason) {
    return { error: safeError(reason) }
  }
}
function method(site: StationSnapshot | undefined, span: Interval) {
  if (!site?.profile) return '登录本站账号后可核对实扣。'
  if (site.logExportEnabled === false) return '站点未开放完整日志导出，仍可复盘本机响应。'
  try {
    rangeFor(span, Math.max(1, Math.floor(site.maxLogDays || 30)))
    return ''
  } catch (reason) {
    return safeError(reason)
  }
}

function LocalCoverage({ local }: { local: LocalReview }) {
  return (
    <details className="ly-rv-explain">
      <summary>本机核实 {n(local.samples.length)} 条最终答复 · 查看范围和口径</summary>
      {local.stored >= 1600 && <p className="ly-rv-warn">本机已达到留存上限，更早的回执可能已被移出。</p>}
      <p>
        本机最多保留最近 1,600 轮。本期有 {n(local.station)} 轮本站请求，另有 {n(local.direct)}{' '}
        轮直连请求未纳入。只取能与本机原任务及其完成状态核对的最后一轮。其他设备、清除过的对话和未留回执的任务可能缺失，无法据此判断成功率。
      </p>
      <dl className="ly-rv-tally">
        {Object.entries(exclusions).map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{n(local.excluded[key as keyof typeof exclusions])} 轮</dd>
          </div>
        ))}
      </dl>
      <p>
        核实的最终答复中，{n(local.samples.filter((r) => r.noUsage).length)} 条没有返回用量，
        {n(local.samples.filter((r) => r.duration === undefined).length)}{' '}
        条缺少有效耗时。时长、输入和输出均有正值时才参与同档对照。
      </p>
      <p>
        按请求时的模型和分组汇总。逐轮耗时从提交请求到最后一轮响应接收结束，包含网络等待及上游处理。此前的工具执行、人工确认和其他轮次不计入。没有首字延迟或纯生成速度数据。
      </p>
      <p>
        中位数取排序后的中央值，偶数个样本取中间两项的均值。P90 取升序第 ⌈0.9 × 有效数⌉ 项，至少需要 10
        项。耗时与输入、输出仅统计正值，0 和未上报可能无法区分。
      </p>
      <p>
        可确认缓存占比为已记录的正缓存量除以已知输入量。缓存计数冲突的记录剔除。部分缓存不明时显示下限，没有正值时留空。按本机时间和当前项目归属统计。
      </p>
    </details>
  )
}
function ChargeStatus({ ledger, rows }: { ledger: Ledger; rows: Observation[] }) {
  const reasons = groupBy(rows, (row) => row.bill)
  return (
    <details className="ly-rv-explain">
      <summary>
        已核对实扣 {n(reasons.get('linked')?.length ?? 0)} / {n(rows.length)} 条 · 核对依据
      </summary>
      <p>
        截至 {instant(ledger.range.to * 1000)}，站点返回 {n(ledger.returned)} 条，其中消费{' '}
        {n(ledger.chargeCount)}{' '}
        条。只将本机与站点请求编号都唯一、模型和分组相符、额度明确的消费计入实扣。站点只有消费记录而找不到已完成的本机任务时，不补作响应样本。
      </p>
      <dl className="ly-rv-tally">
        {[...reasons].map(([key, items]) => (
          <div key={key}>
            <dt>{billLabels[items[0].bill]}</dt>
            <dd>{n(items.length)} 条</dd>
          </div>
        ))}
      </dl>
      <p>
        实扣是最后一次请求的金额，按当前站点单位换算。同编号有退款或错误时整条暂缓。所查期间以外的退款和其他轮次不在核对范围内。
      </p>
    </details>
  )
}
function Projects({
  rows,
  project,
  choose,
}: {
  rows: Observation[]
  project: string
  choose: (name: string) => void
}) {
  const [limit, more] = useState(6)
  const projects = useMemo(() => projectsFor(rows), [rows])
  if (!projects.some((p) => p.key !== 'none' && p.key !== 'missing')) return null
  return (
    <section className="ly-rv-section">
      <div className="ly-rv-head">
        <h2>
          <FolderOpen size={17} />
          项目常用分组
        </h2>
        <small>当前模型和任务类型 · 按样本数</small>
      </div>
      <p className="ly-rv-caption">点项目可筛选上方对照。常用只说明历史使用频次。</p>
      <div className="ly-rv-projects">
        {projects.slice(0, limit).map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={project === item.key}
            onClick={() => choose(project === item.key ? '' : item.key)}
          >
            <span>
              <b>{item.name}</b>
              <small>
                {n(item.count)} 条答复 · {n(item.groups)} 个分组
              </small>
            </span>
            <span>
              <b>
                {item.frequent.slice(0, 2).join('、')}
                {item.frequent.length > 2 ? ' 等 ' + item.frequent.length + ' 组' : ''}
              </b>
              <small>
                {item.frequent.length > 1 ? '并列，各 ' : ''}
                {n(item.frequency)} 条
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
      {projects.length > limit && (
        <button className="text-btn" onClick={() => more(limit + 10)}>
          显示更多项目
        </button>
      )}
    </section>
  )
}

function Workspace({ site, initial, lookup }: Props) {
  const binding = useBinding()
  const bound =
    binding?.route.kind === 'station' && binding.route.accountId === site?.profile?.id
      ? binding.route
      : undefined
  const items = useReceipts((state) => state.items)
  const ready = useReceipts((state) => state.ready)
  const threads = useData((state) => state.threads)
  const projects = useData((state) => state.projects)
  const limit = Math.max(1, Math.floor(site?.maxLogDays || 30))
  const [span, period] = useState(() => lastDays(limit >= 30 ? 30 : limit >= 7 ? 7 : 1))
  const [preset, labelPeriod] = useState(() => (limit >= 30 ? '近 30 天' : limit >= 7 ? '近 7 天' : '今天'))
  const [custom, dates] = useState(false)
  const [chosenModel, pick] = useState(initial?.model ?? '')
  const [project, restrict] = useState('')
  const [task, focus] = useState('')
  const [choice, change] = useState({ a: '', b: '', key: '' })
  const [limits, refine] = useState({ dates: false, paid: false })
  const [ledger, load] = useState<Ledger>()
  const [progress, update] = useState<number>()
  const [error, fail] = useState('')
  const [details, inspect] = useState<{ name: string; subset?: string; day?: string }>()
  const [exporting, download] = useState(false)
  const [finder, browse] = useState(false)
  const request = useRef<AbortController | null>(null)
  const comparison = useRef<HTMLDivElement>(null)
  const filters = useRef<HTMLDivElement>(null)
  const busy = progress !== undefined
  const windowRange = useMemo(() => localPeriod(span), [span, items])
  const { range } = windowRange
  const local = useMemo(
    () => (range ? reviewSamples(range, items, threads, projects) : undefined),
    [range, items, threads, projects],
  )
  const all = useMemo(() => reconcile(local?.samples ?? [], ledger), [local, ledger])
  const models = useMemo(() => options(all, 'model'), [all])
  const defaultModel = bound && models.some((m) => m.key === bound.model) ? bound.model : ''
  const fromCatalog = useMemo(
    () =>
      initial?.group
        ? options(
            all.filter((row) => row.group === initial.group),
            'model',
          )[0]?.key
        : undefined,
    [all, initial],
  )
  const model = chosenModel || fromCatalog || defaultModel || models[0]?.key || ''
  const modelRows = useMemo(() => all.filter((row) => row.model === model), [all, model])
  const projectChoices = useMemo(() => options(modelRows, 'project'), [modelRows])
  const tasks = useMemo(() => options(modelRows, 'task'), [modelRows])
  const forTask = useMemo(
    () => (task ? modelRows.filter((r) => r.task === task) : modelRows),
    [task, modelRows],
  )
  const rows = useMemo(
    () => (project ? forTask.filter((r) => r.project === project) : forTask),
    [forTask, project],
  )
  const groups = useMemo(() => byGroup(rows), [rows])
  const current = bound?.model === model ? bound.group : undefined
  const seeded = initial && (!initial.model || initial.model === model) ? initial.group : ''
  const absent = [choice.a || seeded, choice.b].filter(
    (name) => name && !groups.some((g) => g.name === name),
  )
  const selected = useMemo(
    () => preferred(groups, choice.a || seeded || current, choice.b),
    [groups, choice.a, choice.b, seeded, current],
  )
  const pair = useMemo(
    () => (selected.left && selected.right ? compareGroups(selected.left, selected.right) : undefined),
    [selected],
  )
  const bucket = pair?.cohorts.find((c) => c.key === choice.key) ?? pair?.cohorts[0]
  const alignment = useMemo(
    () => (bucket ? align(bucket, limits.dates, limits.paid && !!ledger) : undefined),
    [bucket, limits, ledger],
  )
  const cohort = alignment?.active
  const detailsCohort = details?.subset === cohort?.key ? cohort : undefined
  const detailGroup =
    details &&
    (details.subset
      ? detailsCohort && [detailsCohort.left, detailsCohort.right].find((g) => g.name === details.name)
      : groups.find((g) => g.name === details.name))
  const detail = useMemo(() => {
    if (!detailGroup || !details?.day) return detailGroup
    const rows = detailGroup.rows.filter((row) => dayOfSample(row) === details.day)
    return { name: detailGroup.name, rows, stats: describe(rows) }
  }, [details, detailGroup])
  const open: Inspect = ({ group, subset, day }) => inspect({ name: group.name, subset: subset?.key, day })
  const unavailable = method(site, span)
  const now = dateKey()
  const earliest = items.reduce(
    (first, r) =>
      r.provider === 'station' && Number.isSafeInteger(r.at) && r.at > 0 ? Math.min(first, r.at) : first,
    Date.now(),
  )
  const periods: [string, Interval][] = [
    ['今天', lastDays(1)],
    ['近 7 天', lastDays(7)],
    ['近 30 天', lastDays(30)],
    ['本月', { first: now.slice(0, 7) + '-01', last: now }],
    ['全部留存', { first: dateKey(new Date(earliest)), last: now }],
  ]
  useEffect(() => {
    refine({ dates: false, paid: false })
  }, [span, model, task, project, selected.left?.name, selected.right?.name, bucket?.key])
  useEffect(() => {
    const reset = () => {
      request.current?.abort()
      request.current = null
      load(undefined)
      fail('')
      update(undefined)
      inspect(undefined)
      download(false)
      browse(false)
    }
    window.addEventListener('lingyuan:scope-leave', reset)
    return () => {
      request.current?.abort()
      request.current = null
      window.removeEventListener('lingyuan:scope-leave', reset)
    }
  }, [])
  useEffect(() => {
    request.current?.abort()
    request.current = null
    load(undefined)
    fail('')
    update(undefined)
  }, [site?.sessionId])
  function cancelReading() {
    request.current?.abort()
    request.current = null
    update(undefined)
  }
  function changeDates(value: Interval, label = '') {
    cancelReading()
    load(undefined)
    fail('')
    labelPeriod(label)
    period(value)
  }
  async function checkCharges() {
    if (!site?.profile || request.current || unavailable) return
    const controller = new AbortController()
    const owner = scope()
    const fresh = () =>
      !controller.signal.aborted &&
      request.current === controller &&
      scope() === owner &&
      account().snapshot?.profile?.id === site.profile?.id &&
      account().snapshot?.sessionId === site.sessionId
    request.current = controller
    fail('')
    load(undefined)
    update(0)
    try {
      const requested = rangeFor(span, limit)
      const logs = await engine.station.exportUsage(
        { from: requested.from, to: requested.to },
        controller.signal,
        (count) => {
          if (fresh()) update(count)
        },
      )
      if (fresh())
        load(
          billingIndex(requested, logs, new Set(all.flatMap((row) => (row.request ? [row.request] : [])))),
        )
    } catch (reason) {
      if (fresh()) fail(safeError(reason))
    } finally {
      if (request.current === controller) {
        request.current = null
        update(undefined)
      }
    }
  }
  function selectModel(value: string) {
    pick(value)
    restrict('')
    focus('')
    change({ a: '', b: '', key: '' })
  }
  function selectProject(value: string) {
    restrict(value)
    change((c) => ({ ...c, key: '' }))
  }
  const shared = { site, model, billed: !!ledger, inspect: open }
  if (!ready)
    return (
      <div className="ly-rv-loading">
        <Spinner />
        正在读取本机回执…
      </div>
    )
  return (
    <section className="ly-rv" aria-label="方案复盘">
      <section className="ly-rv-section ly-rv-intro">
        <div className="ly-rv-head">
          <h2>
            <CalendarRange size={17} />
            过去的响应表现
          </h2>
          <button className="btn sm" disabled={busy || !rows.length} onClick={() => download(true)}>
            <Download size={15} />
            导出复盘
          </button>
        </div>
        <p className="ly-rv-caption">仅用历史回执，不调用模型或切换方案。</p>
        <div className="ly-rv-dashboard" data-result={!!rows.length}>
          <div className="ly-rv-filters">
            {models.length > 0 && (
              <div className="ly-rv-fields" ref={filters}>
                <Field label="请求模型">
                  <select aria-label="复盘模型" value={model} onChange={(e) => selectModel(e.target.value)}>
                    {!models.some((o) => o.key === model) && (
                      <option value={model}>{model} · 本期无记录</option>
                    )}
                    {models.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label} · {n(o.count)} 条
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="项目">
                  <select
                    aria-label="复盘项目"
                    value={project}
                    onChange={(e) => selectProject(e.target.value)}
                  >
                    <option value="">全部项目</option>
                    {project && !projectChoices.some((o) => o.key === project) && (
                      <option value={project}>原项目 · 本期无记录</option>
                    )}
                    {projectChoices.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label} · {n(o.count)} 条
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="任务类型">
                  <select
                    aria-label="复盘任务类型"
                    value={task}
                    onChange={(e) => {
                      focus(e.target.value)
                      change((c) => ({ ...c, key: '' }))
                    }}
                  >
                    <option value="">全部任务</option>
                    {task && !tasks.some((o) => o.key === task) && (
                      <option value={task}>{task} · 本期无记录</option>
                    )}
                    {tasks.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label} · {n(o.count)} 条
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
            {!!models.length && (
              <div className="ly-rv-head">
                <strong>
                  {n(rows.length)} 条 · {n(groups.length)} 个分组
                </strong>
                <button type="button" className="text-btn" onClick={() => browse(true)}>
                  按项目找方案
                </button>
                {(project || task) && (
                  <button className="text-btn" onClick={() => selectModel(model)}>
                    <RotateCcw size={14} />
                    重置筛选
                  </button>
                )}
              </div>
            )}
          </div>
          {!!rows.length && (
            <ReviewReadout
              groups={groups}
              alignment={alignment}
              jump={() => {
                comparison.current?.scrollIntoView({ block: 'start' })
                comparison.current?.focus({ preventScroll: true })
              }}
            />
          )}
          <div className="ly-rv-calendar">
            <div className="ly-rv-periods">
              {periods.map(([title, item]) => (
                <button
                  key={title}
                  disabled={busy}
                  aria-pressed={!custom && preset === title}
                  onClick={() => {
                    dates(false)
                    changeDates(item, title)
                  }}
                >
                  {title}
                </button>
              ))}
              <button
                disabled={busy}
                aria-pressed={custom || !preset}
                aria-expanded={custom}
                onClick={() => dates(!custom)}
              >
                自选日期
              </button>
            </div>
            {custom && (
              <div className="ly-rv-dates">
                <Field label="起始日期">
                  <input
                    type="date"
                    aria-label="复盘起始日期"
                    disabled={busy}
                    value={span.first}
                    max={span.last || now}
                    onChange={(e) => changeDates({ ...span, first: e.target.value })}
                  />
                </Field>
                <Field label="结束日期">
                  <input
                    type="date"
                    aria-label="复盘结束日期"
                    disabled={busy}
                    value={span.last}
                    min={span.first}
                    max={now}
                    onChange={(e) => changeDates({ ...span, last: e.target.value })}
                  />
                </Field>
              </div>
            )}
            {windowRange.error
              ? errorCaption(windowRange.error)
              : local && (
                  <>
                    <small>
                      {span.first} 至 {span.last} · 本机时区
                    </small>
                    <LocalCoverage local={local} />
                  </>
                )}
          </div>
        </div>
      </section>
      {local &&
        (!rows.length ? (
          <section className="ly-rv-section ly-rv-empty">
            <h2>{!all.length ? '这段时间没有可核实的最终答复' : '当前筛选没有样本'}</h2>
            <p>
              {!all.length
                ? '请扩大期间或查看上方排除原因。站点账单和直连请求不会直接算作已完成的本站任务。'
                : '可更换请求模型，或清除项目与任务限制。'}
            </p>
            {models.length > 0 ? (
              <button className="btn sm" onClick={() => selectModel(models[0].key)}>
                查看有记录的模型
              </button>
            ) : site?.profile ? (
              <button className="btn sm" onClick={() => reviewLink('models', { model, group: seeded })}>
                查看目录和分组比价
              </button>
            ) : (
              !site?.profile && (
                <button className="btn sm" onClick={() => show({ activeDialog: 'login' })}>
                  登录本站账号
                </button>
              )
            )}
          </section>
        ) : (
          <>
            <section className="ly-rv-section ly-rv-bill">
              <div className="ly-rv-head">
                <h2>
                  <WalletCards size={16} />
                  核对实际扣费
                </h2>
                {busy ? (
                  <button className="btn sm" onClick={cancelReading}>
                    <Spinner />
                    取消读取 · {progress} 条
                  </button>
                ) : (
                  <button className="btn sm" disabled={!!unavailable} onClick={() => void checkCharges()}>
                    {ledger && <RefreshCw size={14} />}
                    {ledger ? '重新核对' : '读取站点明细'}
                  </button>
                )}
              </div>
              {unavailable ? (
                <p className="ly-rv-caption">
                  {unavailable}
                  {site?.profile && site.logExportEnabled !== false && (
                    <button
                      className="text-btn"
                      onClick={() => {
                        dates(true)
                        changeDates(lastDays(limit))
                      }}
                    >
                      改为最近 {limit} 天
                    </button>
                  )}
                </p>
              ) : ledger ? (
                <ChargeStatus ledger={ledger} rows={rows} />
              ) : (
                <p className="ly-rv-caption">
                  按需读取当前账号所选日期的站点记录，最多 {limit} 天、20,000
                  条。仅在本机按请求编号核对，离开复盘后清除。未查账时不显示估算费用。
                </p>
              )}
              {errorCaption(error)}
            </section>
            {!!absent.length && (
              <p className="ly-rv-warn">
                当前筛选没有「{absent.join('」「')}」的样本。以下为同模型的其他分组。
              </p>
            )}
            <div ref={comparison} className="ly-rv-anchor" tabIndex={-1}>
              {pair ? (
                <CompareGroups
                  {...shared}
                  groups={groups}
                  pair={pair}
                  alignment={alignment}
                  refine={(dates, paid) => refine({ dates, paid })}
                  set={(a, b) => change({ a, b, key: '' })}
                  select={(key) => change({ a: pair.left.name, b: pair.right.name, key })}
                />
              ) : (
                <p className="ly-rv-caption">
                  目前只有一个分组有记录。可扩大期间或调整筛选，查看是否有共同档位。
                </p>
              )}
            </div>
            <GroupOverview
              {...shared}
              groups={groups}
              current={current}
              select={
                pair
                  ? (name) => {
                      change({
                        a: name,
                        b: name === pair.right.name ? pair.left.name : pair.right.name,
                        key: '',
                      })
                      comparison.current?.scrollIntoView({ block: 'start' })
                    }
                  : undefined
              }
            />
            <Projects
              rows={forTask}
              project={project}
              choose={(key) => {
                selectProject(key)
                filters.current?.scrollIntoView({ block: 'start' })
              }}
            />
            <div className="ly-rv-foot">
              <p className="ly-rv-caption">
                历史分组按请求时设置记录，不代表当前可用性或实际中转渠道。回到目录后可自行核对令牌、协议和现价。
              </p>
              <button
                className="btn sm"
                onClick={() => reviewLink('models', { model, group: selected.left?.name ?? '' })}
              >
                查看模型目录
              </button>
            </div>
          </>
        ))}
      {finder && !!all.length && (
        <ReviewFinder
          rows={all}
          initial={{ project, task }}
          close={() => browse(false)}
          choose={(value) => {
            browse(false)
            pick(value.model)
            restrict(value.project)
            focus(value.task)
            change({ a: value.group, b: '', key: '' })
            filters.current?.scrollIntoView({ block: 'nearest' })
          }}
        />
      )}
      {detail && (
        <ReviewDetails
          site={site}
          group={detail}
          day={details?.day}
          subset={detailsCohort}
          lookup={site?.profile ? lookup : undefined}
          close={() => inspect(undefined)}
        />
      )}
      {exporting && local && rows.length > 0 && (
        <ReviewExport
          site={site}
          view={{ local, model, project, task, rows, groups, cohort, ledger, limits: alignment }}
          close={() => download(false)}
        />
      )}
    </section>
  )
}

export default function RouteReview(props: Props) {
  const owner = useStoreStatus((state) => state.scope)
  if (props.site?.profile && owner !== 'account-' + props.site.profile.id)
    return <p role="status">账号正在切换，请稍后重新打开方案复盘。</p>
  return <Workspace key={owner} {...props} />
}

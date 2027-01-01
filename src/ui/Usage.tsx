import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download, RefreshCw, Search, WalletCards } from 'lucide-react'
import { formatQuota, type LogRow, type UsagePage, type UsageQuery } from '../engine'
import { engine, refreshAccount, useAccount } from '../core/models'
import { show, toast, warn, safeError } from '../core/app'
import { localStart, receiptWindow } from '../core/receipts'
import { Empty, Field, IconButton, Modal, Page, Row, Spinner, errorCaption } from './primitives'
import { copyText } from '../core/clipboard'
import { BudgetBox, LocalLedger, UsageTrend, saveRows, usageRows } from './Spend'
import { useReviewLink } from '../usage/review-link'
import '../usage/review-tabs.css'
import './spend.css'
const AccountAnalysis = lazy(() => import('../usage'))
const RouteReview = lazy(() => import('../usage/RouteReview'))

type Filter = { model: string; token: string; group: string; requestId: string }
const none: Filter = { model: '', token: '', group: '', requestId: '' }
const tabKeys: [keyof Filter, string][] = [
  ['model', '模型'],
  ['group', '分组'],
  ['token', '令牌'],
  ['requestId', '请求 ID'],
]
const now = () => Math.floor(Date.now() / 1000)
const typeNames: Record<number, string> = {
  1: '充值',
  2: '消费',
  3: '管理',
  4: '系统',
  5: '错误',
  6: '退款',
  7: '登录',
}
const dateText = (at: number) => new Date(at * 1000).toLocaleString('zh-CN', { hour12: false })
export default function Usage() {
  const { snapshot: s, balancePending, balanceRefreshedAt } = useAccount()
  const arrival = useReviewLink('usage')
  const [tab, pick] = useState<'site' | 'local' | 'analysis' | 'review'>(
    arrival ? 'review' : s?.profile ? 'site' : 'local',
  )
  const [log, setLog] = useState<UsagePage>()
  const [days, setDays] = useState(7)
  const [page, setPage] = useState(1)
  const [draft, edit] = useState<Filter>(none)
  const [selected, apply] = useState<Filter>(none)
  const [key, setKey] = useState<keyof Filter>('model')
  const [detail, setDetail] = useState<LogRow>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [to, setTo] = useState(now)
  const [receiptAt, locate] = useState<number>()
  const [exporting, open] = useState(false)
  const [all, includeAll] = useState(false)
  const [format, saveAs] = useState<'xlsx' | 'csv'>('xlsx')
  const [issue, report] = useState('')
  const [count, progress] = useState<number>()
  const running = useRef<AbortController | undefined>(undefined)
  const lastChecked = useRef(balanceRefreshedAt)
  useEffect(() => {
    if (lastChecked.current === balanceRefreshedAt) return
    lastChecked.current = balanceRefreshedAt
    if (
      !balanceRefreshedAt ||
      tab !== 'site' ||
      page !== 1 ||
      detail ||
      exporting ||
      receiptAt != null ||
      Object.values(selected).some(Boolean)
    )
      return
    setTo(now())
  }, [balanceRefreshedAt, tab, page, detail, exporting, receiptAt, selected])
  const span = Math.min(days, s?.maxLogDays || days)
  const period = useMemo(
    () =>
      receiptAt == null
        ? { from: localStart(span, to * 1000), to }
        : receiptWindow(receiptAt, s?.maxLogDays || 1, to * 1000),
    [span, to, receiptAt, s?.maxLogDays],
  )
  const query = useMemo<UsageQuery>(
    () => ({ ...period, page, pageSize: 20, ...selected }),
    [period, page, selected],
  )

  useEffect(() => {
    if (!s?.profile || tab !== 'site') return
    const ctrl = new AbortController()
    setBusy(true)
    setError('')
    setLog(undefined)
    void engine.station
      .usage(query, ctrl.signal)
      .then((value) => {
        if (!ctrl.signal.aborted) setLog(value)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(safeError(e))
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setBusy(false)
      })
    return () => ctrl.abort()
  }, [tab, s?.profile?.id, query])
  useEffect(() => () => running.current?.abort(), [])
  const take = (next: Partial<Filter>) => {
    const value = { ...none, ...next }
    const first = tabKeys.find(([k]) => value[k])?.[0]
    if (first) setKey(first)
    if (!value.requestId) locate(undefined)
    apply(value)
    edit(value)
    setPage(1)
  }
  const refresh = () => {
    setTo(now())
    apply({ ...selected })
    setPage(1)
    if (tab === 'site') void refreshAccount(true)
  }
  const lookup = (requestId: string, at: number) => {
    pick('site')
    take({ requestId })
    locate(at)
    setTo(now())
  }
  const exportRows = async () => {
    if (!log || !s || running.current) return
    const controller = (running.current = new AbortController())
    report('')
    progress(0)
    try {
      const rows = all ? await engine.station.exportUsage(query, controller.signal, progress) : log.rows
      controller.signal.throwIfAborted()
      await saveRows(usageRows(s, rows), '灵元使用明细', format)
      open(false)
      toast('已保存 ' + rows.length + ' 条记录')
    } catch (e) {
      if (!controller.signal.aborted) report(safeError(e))
    } finally {
      progress(undefined)
      running.current = undefined
    }
  }
  const amount = (n: number) => (s ? formatQuota(s, n) : '—')
  return (
    <Page
      title="使用记录"
      caption="核对站点账单、模型消耗和本机请求回执。"
      action={
        <div className="switch-tabs ly-review-tabs" role="group" aria-label="使用记录视图">
          <button
            data-active={tab === 'site'}
            aria-pressed={tab === 'site'}
            onClick={() => {
              if (
                tab !== 'site' &&
                page === 1 &&
                receiptAt == null &&
                !Object.values(selected).some(Boolean)
              )
                setTo(now())
              pick('site')
            }}
          >
            站点账单
          </button>
          <button
            data-active={tab === 'analysis'}
            aria-pressed={tab === 'analysis'}
            onClick={() => pick('analysis')}
          >
            用量分析
          </button>
          <button
            data-active={tab === 'review'}
            aria-pressed={tab === 'review'}
            onClick={() => pick('review')}
          >
            方案复盘
          </button>
          <button
            data-active={tab === 'local'}
            aria-pressed={tab === 'local'}
            onClick={() => pick('local')}
          >
            本机回执
          </button>
        </div>
      }
    >
      {tab === 'local' ? (
        <>
          {!s?.profile && (
            <div className="group-list">
              <Row
                icon={WalletCards}
                title="登录查看站点账单"
                note="查看余额、用量和按模型分类的消费趋势"
                onClick={() => show({ activeDialog: 'login' })}
              />
            </div>
          )}
          <LocalLedger s={s} lookup={lookup} />
        </>
      ) : tab === 'review' ? (
        <Suspense fallback={<Spinner />}>
          <RouteReview key={s?.profile?.id ?? 'offline'} site={s} lookup={lookup} initial={arrival} />
        </Suspense>
      ) : !s?.profile ? (
        <Empty
          icon={WalletCards}
          title="登录后查看灵元站点账单"
          hint="直连模型由对应服务商结算。未登录时也可以查看本机回执。"
          action={
            <button className="btn primary" onClick={() => show({ activeDialog: 'login' })}>
              登录灵元
            </button>
          }
        />
      ) : tab === 'analysis' ? (
        <Suspense fallback={<Spinner />}>
          <AccountAnalysis key={s.profile.id} site={s} lookup={lookup} />
        </Suspense>
      ) : (
        <>
          <div className="metrics">
            {[
              [balancePending ? '可用额度 · 待更新' : '可用额度', amount(s.profile.quota)],
              ['期间用量', log?.stats ? amount(log.stats.quota) : '—'],
              ['符合条件的记录', log?.total?.toLocaleString() || '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <BudgetBox s={s} />
          {balancePending && (
            <p role="status" className="footnote">
              任务刚结束，余额可能稍后更新。费用以站点明细为准。
            </p>
          )}
          <div className="row spread wrap usage-range">
            {receiptAt != null ? (
              <div className="row wrap">
                <strong>按本机回执定位</strong>
                <button
                  className="btn sm"
                  onClick={() => {
                    take({})
                    setTo(now())
                  }}
                >
                  返回近期账单
                </button>
              </div>
            ) : (
              <div className="switch-tabs">
                {Array.from(new Set([1, 7, 30, 90, span]))
                  .sort((a, b) => a - b)
                  .filter((n) => n <= s.maxLogDays)
                  .map((n) => (
                    <button
                      data-active={n === span}
                      key={n}
                      onClick={() => {
                        setDays(n)
                        setTo(now())
                        setPage(1)
                      }}
                    >
                      {n === 1 ? '今天' : n + ' 天'}
                    </button>
                  ))}
              </div>
            )}
            <div className="row">
              <IconButton icon={RefreshCw} label="刷新记录" disabled={busy} onClick={refresh} />
              <button
                className="btn"
                disabled={busy || !log?.rows.length}
                onClick={() => {
                  open(true)
                  report('')
                }}
              >
                <Download size={16} />
                导出明细
              </button>
            </div>
          </div>
          {receiptAt != null ? (
            <p className="footnote">
              查询范围（本机时间）{dateText(period.from)} 至 {dateText(period.to)}
            </p>
          ) : (
            <UsageTrend s={s} days={span} to={to} take={(model) => take({ model })} />
          )}
          <h2 className="section-title">使用明细</h2>
          <form
            className="log-filter"
            onSubmit={(e) => {
              e.preventDefault()
              setPage(1)
              if (selected.requestId !== draft.requestId) locate(undefined)
              apply({ ...draft })
            }}
          >
            <select className="input" value={key} onChange={(e) => setKey(e.target.value as keyof Filter)}>
              {tabKeys.map(([k, label]) => (
                <option value={k} key={k}>
                  {label}
                </option>
              ))}
            </select>
            <input
              className="input"
              type="search"
              placeholder="输入筛选条件"
              value={draft[key]}
              onChange={(e) => edit({ ...draft, [key]: e.target.value })}
            />
            <button className="btn primary">
              <Search size={16} />
              查询
            </button>
          </form>
          <div className="row wrap log-tags">
            {tabKeys
              .filter(([k]) => selected[k])
              .map(([k, title]) => (
                <button className="chip" key={k} onClick={() => take({ ...selected, [k]: '' })}>
                  <span>
                    {title} · {selected[k]}
                  </span>{' '}
                  ×
                </button>
              ))}
          </div>
          {errorCaption(error)}
          {busy ? (
            <div className="log-pending">
              <Spinner />
              正在读取站点记录
            </div>
          ) : error ? (
            <button className="btn" onClick={refresh}>
              重新查询
            </button>
          ) : log?.rows.length ? (
            <div className="group-list">
              {log.rows.map((r) => (
                <Row
                  key={r.id}
                  title={r.model || r.token || typeNames[r.type] || '站点记录'}
                  note={dateText(r.at) + ' · ' + (r.group || r.token || '—')}
                  onClick={() => setDetail(r)}
                >
                  <div className="log-amount">
                    <strong>{r.quotaReported === false ? '未提供' : amount(r.quota)}</strong>
                    <small>
                      {typeNames[r.type] || '其他'} · {(r.input + r.output).toLocaleString()} tokens
                    </small>
                  </div>
                </Row>
              ))}
            </div>
          ) : (
            <Empty
              icon={Search}
              title={receiptAt != null ? '没有找到这笔请求的站点记录' : '这段时间暂无记录'}
              hint={
                receiptAt != null
                  ? '记录可能尚未入账、超出站点保留期，或还有其他筛选条件。请稍后再查。'
                  : undefined
              }
            />
          )}
          <div className="row spread">
            <button className="btn" disabled={page <= 1 || busy} onClick={() => setPage((v) => v - 1)}>
              上一页
            </button>
            <span>第 {page} 页</span>
            <button
              className="btn"
              disabled={page * 20 >= (log?.total || 0) || busy}
              onClick={() => setPage((v) => v + 1)}
            >
              下一页
            </button>
          </div>
          {exporting && (
            <Modal
              title="导出使用明细"
              small
              close={() => {
                running.current?.abort()
                open(false)
              }}
              foot={
                <button
                  className="btn primary"
                  disabled={count !== undefined}
                  onClick={() => void exportRows()}
                >
                  {count !== undefined ? (
                    <>
                      <Spinner />
                      已读取 {count} 条
                    </>
                  ) : (
                    <>保存为 {format.toUpperCase()}</>
                  )}
                </button>
              }
            >
              <div className="form-stack">
                <Field label="记录范围">
                  <select
                    value={all ? 'all' : 'page'}
                    onChange={(e) => includeAll(e.target.value === 'all')}
                  >
                    <option value="page">仅本页（{log?.rows.length} 条）</option>
                    <option value="all">按时间和筛选条件（约 {log?.total} 条）</option>
                  </select>
                </Field>
                <Field label="格式">
                  <select value={format} onChange={(e) => saveAs(e.target.value as 'xlsx' | 'csv')}>
                    <option value="xlsx">Excel 工作簿</option>
                    <option value="csv">CSV 明细</option>
                  </select>
                </Field>
                <p className="footnote">
                  {all ? '完整导出需站点开放权限，单次最多 20,000 条。' : ''}包含令牌名称与请求编号，不包含
                  API 密钥和对话内容。
                </p>
                {errorCaption(issue)}
              </div>
            </Modal>
          )}
          {detail && (
            <Modal
              title={detail.model || '使用明细'}
              hint={dateText(detail.at)}
              close={() => setDetail(undefined)}
            >
              <div className="group-list">
                {(
                  [
                    ['用量', detail.quotaReported === false ? '未提供' : amount(detail.quota)],
                    ['类型', typeNames[detail.type] || detail.type],
                    ['令牌', detail.token],
                    ['分组', detail.group],
                    ['返回模型', detail.actualModel || detail.model],
                    ['输入', detail.input],
                    ['输出', detail.output],
                    ['命中缓存', detail.cached],
                    ['耗时', detail.seconds + ' 秒'],
                    ['流式', detail.stream ? '是' : '否'],
                  ] as const
                ).map(([k, v]) => (
                  <Row key={k} title={k}>
                    <span className="log-value">{v}</span>
                  </Row>
                ))}
              </div>
              {detail.requestId && (
                <button
                  className="text-btn"
                  onClick={() =>
                    void copyText(detail.requestId)
                      .then(() => toast('已复制请求 ID'))
                      .catch(warn)
                  }
                >
                  <Copy size={15} />
                  复制请求 ID
                </button>
              )}
              <p className="footnote">{detail.detail}</p>
            </Modal>
          )}
        </>
      )}
    </Page>
  )
}

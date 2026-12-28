import { useEffect, useState } from 'react'
import { Copy, Download, RefreshCw, Search, WalletCards } from 'lucide-react'
import { formatQuota, type LogRow, type UsagePage } from '../engine'
import { engine, refreshAccount, useAccount } from '../core/models'
import { show, toast, warn, safeError } from '../core/app'
import { Empty, IconButton, Modal, Page, Row, Spinner, errorCaption } from './primitives'
import { platform } from '../platform'
import { copyText } from '../core/clipboard'

export default function Usage() {
  const { snapshot: s } = useAccount()
  const [log, setLog] = useState<UsagePage>()
  const [days, setDays] = useState(7),
    [page, setPage] = useState(1)
  const [q, setQ] = useState(''),
    [filter, apply] = useState('')
  const [key, setKey] = useState<'model' | 'group' | 'token' | 'requestId'>('model')
  const [detail, setDetail] = useState<LogRow>()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    if (!s?.profile) return
    const ctrl = new AbortController()
    setBusy(true)
    setError('')
    const to = Math.floor(Date.now() / 1000)
    void engine.station
      .usage(
        {
          page,
          pageSize: 20,
          from: to - 86400 * Math.min(days, s.maxLogDays || days) + 1,
          to,
          [key]: filter || undefined,
        },
        ctrl.signal,
      )
      .then((v) => {
        if (!ctrl.signal.aborted) setLog(v)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(safeError(e))
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setBusy(false)
      })
    return () => ctrl.abort()
  }, [s?.profile?.id, filter, key, days, page, refresh])
  if (!s?.profile)
    return (
      <Empty
        icon={WalletCards}
        title="登录查看使用记录"
        hint="可按模型、分组、令牌和请求 ID 对照账单。"
        action={
          <button className="btn primary" onClick={() => show({ activeDialog: 'login' })}>
            登录灵元
          </button>
        }
      />
    )
  const amount = (n: number) => formatQuota(s, n)
  const exportRows = async () => {
    if (!log) return
    const row = (items: (number | string)[]) =>
      items
        .map((v) =>
          typeof v === 'number'
            ? v
            : '"' +
              String(v)
                .replace(/^[=+@-]/, "'$&")
                .replaceAll('"', '""') +
              '"',
        )
        .join(',')
    const csv = [
      '时间,分组,令牌,模型,输入,输出,缓存,计费,请求编号',
      ...log.rows.map((r) =>
        row([
          new Date(r.at * 1000).toLocaleString(),
          r.group,
          r.token,
          r.model,
          r.input,
          r.output,
          r.cached,
          amount(r.quota),
          r.requestId,
        ]),
      ),
    ].join('\r\n')
    await platform.saveFile(
      '灵元用量-第' + page + '页.csv',
      'text/csv',
      new TextEncoder().encode('\uFEFF' + csv),
    )
  }
  return (
    <Page
      title="使用记录"
      caption="灵元账号的站点用量。直连的第三方模型由对应服务商结算。"
      action={
        <>
          <IconButton
            icon={RefreshCw}
            label="刷新记录"
            disabled={busy}
            onClick={() => {
              setRefresh((v) => v + 1)
              void refreshAccount(true)
            }}
          />
          <button
            className="btn"
            disabled={busy || !log?.rows.length}
            onClick={() => void exportRows().catch(warn)}
          >
            <Download size={16} />
            导出本页
          </button>
        </>
      }
    >
      <div className="metrics">
        {[
          ['可用额度', amount(s.profile.quota)],
          ['期间用量', log?.stats ? amount(log.stats.quota) : '—'],
          ['符合条件的记录', log?.total?.toLocaleString() || '—'],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <form
        className="usage-filter"
        onSubmit={(e) => {
          e.preventDefault()
          setPage(1)
          apply(q.trim())
        }}
      >
        <select
          className="input"
          value={days}
          onChange={(e) => {
            setPage(1)
            setDays(+e.target.value)
          }}
        >
          {[1, 7, 30, 90].map((n) => (
            <option key={n} value={n}>
              最近 {n} 天
            </option>
          ))}
        </select>
        <select
          className="input"
          value={key}
          onChange={(e) => {
            setKey(e.target.value as typeof key)
            setPage(1)
            setQ('')
            apply('')
          }}
        >
          <option value="model">模型</option>
          <option value="group">分组</option>
          <option value="token">令牌</option>
          <option value="requestId">请求 ID</option>
        </select>
        <input
          className="input"
          type="search"
          placeholder="输入筛选条件"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="btn primary">
          <Search size={16} />
          查询
        </button>
      </form>
      {errorCaption(error)}
      {busy ? (
        <div className="loading">
          <Spinner />
        </div>
      ) : log?.rows.length ? (
        <div className="group-list">
          {log.rows.map((r) => (
            <Row
              key={r.id}
              title={r.model || r.token || '站点记录'}
              note={new Date(r.at * 1000).toLocaleString() + ' · ' + (r.group || r.token)}
              onClick={() => setDetail(r)}
            >
              <strong>{amount(r.quota)}</strong>
            </Row>
          ))}
        </div>
      ) : (
        <Empty icon={Search} title="这段时间暂无记录" />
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
      {detail && (
        <Modal title={detail.model || '使用明细'} close={() => setDetail(undefined)}>
          <div className="group-list">
            {[
              ['扣费', amount(detail.quota)],
              ['令牌', detail.token],
              ['分组', detail.group],
              ['输入', detail.input],
              ['输出', detail.output],
              ['缓存', detail.cached],
              ['耗时', detail.seconds + ' 秒'],
            ].map(([k, v]) => (
              <Row key={k} title={k}>
                {v}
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
    </Page>
  )
}

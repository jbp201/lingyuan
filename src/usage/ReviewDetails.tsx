import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Download, ReceiptText, Search } from 'lucide-react'
import { data, openThread, safeError, scope, toast } from '../core/app'
import { account } from '../core/models'
import type { StationSnapshot } from '../engine'
import { platform } from '../platform'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import { billLabels, type Observation } from './review-billing'
import type { ReviewView } from './review-export'
import { instant, numberText as n, payment, timeText } from './review-format'
import type { Cohort, Group } from './review-stats'

type Lookup = (key: string, at: number) => void
function original(row: Observation) {
  const t = data().threads.find((thread) => thread.id === row.thread && !thread.origin)
  if (
    !t?.entries.some((e) => e.id === row.run && e.role === 'assistant' && !e.origin && e.state === 'done')
  ) {
    toast('当前找不到这条本机任务。', 'alert')
    return
  }
  openThread(t.id, row.run)
}
export function ReviewDetails({
  site,
  group,
  day,
  subset,
  lookup,
  close,
}: {
  site?: StationSnapshot
  group: Group
  day?: string
  subset?: Cohort
  lookup?: Lookup
  close: () => void
}) {
  const [term, search] = useState('')
  const [sort, order] = useState<'latest' | 'duration' | 'output'>('latest')
  const [limit, more] = useState(30)
  const [selected, pick] = useState<string>()
  const shown = useMemo(() => {
    const key = term.trim().toLowerCase()
    const rows = group.rows.filter(
      (row) =>
        !key ||
        [row.projectName, row.receiptModel, row.upstream, row.request, row.task].some((value) =>
          value?.toLowerCase().includes(key),
        ),
    )
    if (sort !== 'latest') rows.sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || b.at - a.at)
    return rows
  }, [group, term, sort])
  return (
    <Modal
      wide
      title={(subset ? '同档样本 · ' : '分组样本 · ') + group.name}
      hint={(day ? day + ' · ' : '') + group.rows.length + ' 条最终答复 · 每条仅使用最后一轮回执'}
      close={close}
      extra="ly-rv-dialog"
    >
      <div className="ly-rv-find">
        <label className="search-box">
          <Search size={15} />
          <input
            type="search"
            aria-label="查找复盘样本"
            placeholder="项目、回执标识或请求编号"
            value={term}
            onChange={(e) => {
              search(e.target.value)
              more(30)
            }}
          />
        </label>
        <select aria-label="样本排序" value={sort} onChange={(e) => order(e.target.value as typeof sort)}>
          <option value="latest">最近答复</option>
          <option value="duration">耗时较长</option>
          <option value="output">输出较多</option>
        </select>
      </div>
      <div className="ly-rv-records">
        {shown.slice(0, limit).map((row) => (
          <div key={row.run}>
            <button
              className="ly-rv-record"
              aria-expanded={selected === row.run}
              onClick={() => pick(selected === row.run ? undefined : row.run)}
            >
              <span>
                <b>{row.projectName}</b>
                <small>
                  {instant(row.at)} · 第 {row.round} 轮{row.private ? ' · 仅本机' : ''}
                </small>
              </span>
              <span>
                <b>{timeText(row.duration)}</b>
                <small>
                  {n(row.input)} 输入 · {n(row.output)} 输出
                </small>
              </span>
            </button>
            {selected === row.run && (
              <div className="ly-rv-through">
                <dl>
                  <div>
                    <dt>请求模型</dt>
                    <dd>{row.model}</dd>
                  </div>
                  <div>
                    <dt>回执标识</dt>
                    <dd>{row.receiptModel || '未记录'}</dd>
                  </div>
                  {row.upstream && (
                    <div>
                      <dt>账单实际模型</dt>
                      <dd>{row.upstream}</dd>
                    </div>
                  )}
                  <div>
                    <dt>任务类型</dt>
                    <dd>{row.task}</dd>
                  </div>
                  <div>
                    <dt>本轮耗时</dt>
                    <dd>{row.duration === undefined ? '未记录有效时长' : n(row.duration) + ' ms'}</dd>
                  </div>
                  {row.noUsage && (
                    <div>
                      <dt>计数信息</dt>
                      <dd>本轮没有返回用量</dd>
                    </div>
                  )}
                  <div>
                    <dt>输入 / 输出</dt>
                    <dd>
                      {row.input === undefined ? '0 或未报' : n(row.input)} /{' '}
                      {row.output === undefined ? '0 或未报' : n(row.output)}
                    </dd>
                  </div>
                  <div>
                    <dt>缓存读入</dt>
                    <dd>
                      {row.cacheInvalid
                        ? '计数冲突'
                        : row.cached === undefined
                          ? '0 或未报'
                          : n(row.cached) + ' tokens'}
                    </dd>
                  </div>
                  <div>
                    <dt>实扣</dt>
                    <dd>
                      {row.quota === undefined
                        ? billLabels[row.bill]
                        : payment(site, row.quota) + ' · 原始额度 ' + n(row.quota)}
                    </dd>
                  </div>
                  {row.billedAt && (
                    <div>
                      <dt>站点时间</dt>
                      <dd>{instant(row.billedAt * 1000)}</dd>
                    </div>
                  )}
                  <div>
                    <dt>请求编号</dt>
                    <dd>{row.request || '未记录'}</dd>
                  </div>
                </dl>
                <div className="row wrap">
                  <button className="text-btn" onClick={() => original(row)}>
                    查看原任务 <ArrowUpRight size={14} />
                  </button>
                  {lookup && row.request && (
                    <button className="text-btn" onClick={() => lookup(row.request!, row.at)}>
                      <ReceiptText size={14} />
                      按请求编号查账
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
        {!shown.length && <p className="footnote">没有匹配的样本。</p>}
        {shown.length > limit && (
          <button className="text-btn" onClick={() => more(limit + 30)}>
            继续显示
          </button>
        )}
      </div>
    </Modal>
  )
}

export function ReviewExport(props: { site?: StationSnapshot; view: ReviewView; close: () => void }) {
  const [{ site, view }] = useState(() => ({ site: props.site, view: props.view }))
  const close = props.close
  const [names, include] = useState(false)
  const [daily, withDays] = useState(false)
  const [busy, wait] = useState(false)
  const [issue, warn] = useState('')
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  async function save() {
    if (busy) return
    const owner = scope()
    const current = () =>
      alive.current && owner === scope() && account().snapshot?.sessionId === site?.sessionId
    wait(true)
    warn('')
    try {
      const { reviewWorkbook } = await import('./review-export')
      if (!current()) {
        if (alive.current) warn('当前账号或会话已经变化，请关闭后重新核对。')
        return
      }
      const bytes = await reviewWorkbook(site, view, names, daily)
      if (!current()) {
        if (alive.current) warn('当前账号或会话已经变化，请关闭后重新核对。')
        return
      }
      await platform.saveFile(
        '灵元方案复盘-' + view.local.range.first + '-' + view.local.range.last + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes,
      )
      if (current()) {
        toast('已保存方案复盘。')
        close()
      }
    } catch (reason) {
      if (current()) warn(safeError(reason))
    } finally {
      if (alive.current) wait(false)
    }
  }
  return (
    <Modal
      title="导出方案复盘"
      small
      extra="ly-rv-dialog"
      close={() => {
        if (!busy) close()
      }}
      hint={
        view.local.range.first +
        ' 至 ' +
        view.local.range.last +
        ' · ' +
        n(view.rows.length) +
        ' 条最终答复'
      }
      foot={
        <>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Spinner /> : <Download size={16} />}保存 Excel
          </button>
        </>
      }
    >
      <p className="ly-rv-export-title">
        {view.model} · {view.groups.length} 个分组
      </p>
      <p>
        仅导出统计口径、当前筛选的分组全貌、项目使用情况{view.cohort ? '与当前同档对照' : ''}
        。会包含模型和分组名称。
      </p>
      {view.cohort && (
        <p className="footnote">
          当前对照 · {view.cohort.left.name} {view.cohort.left.rows.length} 条，{view.cohort.right.name}{' '}
          {view.cohort.right.rows.length} 条。
          {view.limits?.datesOnly && '仅共同日期。'}
          {view.limits?.chargedOnly && '仅已核对实扣的样本。'}
          附加条件不影响分组全貌。
        </p>
      )}
      {view.cohort && (
        <label className="ly-rv-opt">
          <input
            type="checkbox"
            disabled={busy}
            checked={daily}
            onChange={(e) => withDays(e.target.checked)}
          />
          附当前两组的逐日汇总
        </label>
      )}
      <label className="ly-rv-opt">
        <input
          type="checkbox"
          disabled={busy}
          checked={names}
          onChange={(e) => include(e.target.checked)}
        />
        包含本机项目名称
      </label>
      <p className="footnote">
        默认用项目代号。工作簿不含请求编号、令牌名称、对话正文或逐条记录。
        {view.rows.some((row) => row.private) && '汇总包含标记为仅本机的任务计数。'}
        {!view.ledger && '本次尚未查账，实扣栏留空。'}
      </p>
      {errorCaption(issue)}
    </Modal>
  )
}

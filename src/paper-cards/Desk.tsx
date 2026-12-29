import { useRef, useState } from 'react'
import { BookCopy, Copy, FileCheck2, Globe, Search, X } from 'lucide-react'
import type { ChatEntry } from '../core/types'
import { Modal, Spinner } from '../ui/primitives'
import { maxLookups, maxMentions, type PaperRow } from './model'
import { differentHint, indexed, paperRows, usable } from './results'
import { readySources, selectedRows, type Selection } from './selection'
import { useChecks } from './useChecks'
import { PaperItem } from './PaperItem'
import Deliver from './Deliver'
import CompareLibrary from './CompareLibrary'
import './desk.css'

const tabs = { all: '全部', hits: '检索', pending: '待核', picked: '已选' }
type Tab = keyof typeof tabs
const pageSize = maxLookups
function matches(row: PaperRow, query: string) {
  if (!query) return true
  const record = row.accepted?.record ?? indexed(row)
  return [
    row.doi,
    row.mention?.context,
    record?.title,
    record?.year,
    record?.publication,
    record?.authors.join(' '),
  ].some((value) => value?.toLowerCase().includes(query))
}

export default function Desk({
  entry,
  threadId,
  result,
  close,
}: {
  entry: ChatEntry
  threadId: string
  result: ReturnType<typeof paperRows>
  close: () => void
}) {
  const { rows, missing, pending, hits, duplicates } = result
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const [page, setPage] = useState(0)
  const [chosen, setChosen] = useState(new Set<string>())
  const [delivery, setDelivery] = useState<Selection>()
  const [compare, setCompare] = useState(false)
  const start = useRef<HTMLDivElement>(null)
  const flow = useChecks(threadId, entry, close)
  const { selected, available, pending: unverified } = selectedRows(rows, chosen)
  const { checks, locked, progress } = flow
  const waiting = (r: PaperRow) => checks.get(r.doi)?.status === 'received'
  const unresolved = selected.filter(waiting)
  const toCheck = selected.filter((r) => !waiting(r))
  const failed = selected.filter((r) => checks.get(r.doi)?.status === 'failed')
  const transferable = available.filter((r) => !waiting(r))
  const needsAction = unverified.length + available.filter(waiting).length
  const canUse = transferable.length > 0 && !needsAction
  const needle = query.trim().toLowerCase()
  const counts = {
    all: rows.length + missing.length,
    hits,
    pending: pending + missing.length,
    picked: selected.length,
  }
  const showFilters = counts.all > 3
  const view = rows.filter(
    (r) =>
      (tab === 'all' ||
        (tab === 'picked' ? chosen.has(r.doi) : tab === 'pending' ? !usable(r) : r.hits.length > 0)) &&
      matches(r, needle),
  )
  const manual =
    tab === 'hits' || tab === 'picked'
      ? []
      : missing.filter((item) => item.title.toLowerCase().includes(needle))
  const pages = Math.ceil(view.length / pageSize)
  const index = Math.min(Math.max(pages - 1, 0), page)
  const visible = view.slice(index * pageSize, (index + 1) * pageSize)
  const onPage = visible.every((row) => chosen.has(row.doi))
  const bulk = visible.filter(
    (r) => usable(r) && !waiting(r) && !usable(r)?.flag && !differentHint(r) && !chosen.has(r.doi),
  )
  const hidden = selected.filter((row) => !visible.includes(row)).length

  function go(n: number) {
    setPage(n)
    requestAnimationFrame(() => start.current?.scrollIntoView({ block: 'start' }))
  }
  function pick(list: PaperRow[], add: boolean, reset = false) {
    const next = reset ? new Set<string>() : new Set(chosen)
    for (const row of list) {
      if (add) next.add(row.doi)
      else next.delete(row.doi)
    }
    setChosen(next)
    flow.setNote('')
  }
  function openDelivery() {
    try {
      flow.validate()
      if (!canUse) throw Error('请先处理所选待核项。')
      setDelivery(readySources(selected))
    } catch (e) {
      flow.report(e)
    }
  }
  function review() {
    setTab(showFilters ? 'picked' : 'all')
    setQuery('')
    go(0)
    void flow.begin()
  }

  return (
    <>
      <Modal
        wide
        extra="pc-modal pc-desk"
        title="对话题录"
        hint={[
          hits && '检索 ' + hits,
          rows.length > hits && '回答提及 ' + (rows.length - hits),
          missing.length && '无 DOI ' + missing.length,
          duplicates && '合并重复 ' + duplicates + ' 次',
        ]
          .filter(Boolean)
          .join(' · ')}
        close={() => {
          if (!flow.saving) close()
        }}
        foot={
          !rows.length ? (
            <>
              {flow.note && (
                <div role="status" className="pc-note">
                  {flow.note}
                </div>
              )}
              <button className="btn" onClick={close}>
                完成
              </button>
            </>
          ) : (
            <>
              {progress ? (
                <div className="pc-inline pc-progress" role="status">
                  <Spinner />
                  <span>
                    已核对 {progress.done} / {progress.total}
                  </span>
                  <button className="btn" onClick={flow.abort}>
                    停止核对
                  </button>
                </div>
              ) : (
                <>
                  {flow.note && (
                    <div className="pc-note" role="status">
                      {flow.note}
                    </div>
                  )}
                  <div className="pc-count">
                    <b>已选 {selected.length} 条</b>
                    {hidden > 0 && (
                      <button
                        className="text-btn"
                        onClick={() => {
                          setQuery('')
                          setTab('picked')
                          go(0)
                        }}
                      >
                        含未显示 {hidden} 条
                      </button>
                    )}
                    {toCheck.length > maxLookups ? (
                      <span>每批最多核对 {maxLookups} 条</span>
                    ) : (
                      needsAction > 0 && (
                        <span>
                          {unresolved.length ? '有核对结果待处理' : '待核 ' + unverified.length + ' 条'}
                        </span>
                      )
                    )}
                    {needsAction > 0 && transferable.length > 0 && (
                      <button
                        className="text-btn"
                        onClick={() => pick(transferable, true, true)}
                        disabled={locked}
                      >
                        仅留可用 {transferable.length} 条
                      </button>
                    )}
                  </div>
                  <div className="pc-controls">
                    <button
                      className="btn"
                      disabled={locked || !toCheck.length || toCheck.length > maxLookups}
                      onClick={() => flow.request(toCheck.map((r) => r.doi))}
                    >
                      <Globe size={15} />
                      {unresolved.length ? '核对其余' : '核对所选'}
                    </button>
                    <button className="btn primary" disabled={locked || !canUse} onClick={openDelivery}>
                      <FileCheck2 size={16} />
                      保存或导出
                    </button>
                  </div>
                </>
              )}
            </>
          )
        }
      >
        <div className="pc-start" ref={start}>
          <p className="pc-hint">
            {hits || missing.length ? '检索记录来自已授权的 Crossref 查询。' : '未关联本机检索记录。'}
            {rows.length > hits && '仅回答提及的 DOI 须核对后采用。'}引用结论前请查阅原文。
          </p>
          {showFilters && (
            <div className="pc-toolbar">
              <div className="pc-tabs" role="group" aria-label="筛选题录">
                {(Object.keys(tabs) as Tab[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={tab === key}
                    onClick={() => {
                      setTab(key)
                      setPage(0)
                    }}
                  >
                    {tabs[key]} <span>{counts[key]}</span>
                  </button>
                ))}
              </div>
              <label className="pc-search">
                <Search size={15} aria-hidden />
                <input
                  value={query}
                  aria-label="搜索本条回答的题录"
                  placeholder="题名、作者、年份或 DOI"
                  maxLength={220}
                  onChange={(e) => {
                    setPage(0)
                    setQuery(e.target.value)
                  }}
                />
              </label>
            </div>
          )}
          {!!rows.length && (
            <div className="pc-actions">
              {visible.length > 1 && (
                <button className="text-btn" disabled={locked} onClick={() => pick(visible, !onPage)}>
                  {onPage ? '取消本页' : '全选本页'} {visible.length}
                </button>
              )}
              {bulk.length > 0 && bulk.length < visible.length && (
                <button className="text-btn" disabled={locked} onClick={() => pick(bulk, true)}>
                  勾选可用 {bulk.length}
                </button>
              )}
              {chosen.size > 0 && (
                <button className="text-btn" disabled={locked} onClick={() => pick([], true, true)}>
                  <X size={13} />
                  清空
                </button>
              )}
              {chosen.size > 0 && (
                <button className="text-btn" disabled={locked} onClick={() => setCompare(true)}>
                  <BookCopy size={14} />
                  对照已有库
                </button>
              )}
              {unverified.length > 0 && (
                <button
                  className="text-btn"
                  onClick={() =>
                    void flow.copy(
                      '待核 DOI（未采用，请查阅原始记录）\n' + unverified.map((r) => r.doi).join('\n'),
                      '已复制 ' + unverified.length + ' 个待核 DOI。',
                    )
                  }
                >
                  <Copy size={13} />
                  复制待核 DOI
                </button>
              )}
              {failed.length > 0 && (
                <button
                  className="text-btn"
                  disabled={locked}
                  onClick={() => flow.request(failed.map((r) => r.doi))}
                >
                  重试失败 {failed.length} 条
                </button>
              )}
            </div>
          )}
        </div>
        <div className="pc-items">
          {visible.map((row) => (
            <PaperItem
              key={row.doi}
              row={row}
              selected={chosen.has(row.doi)}
              onSelect={() => pick([row], !chosen.has(row.doi))}
              check={checks.get(row.doi)}
              locked={locked}
              onCopy={() => void flow.copy(row.doi, '已复制 DOI。')}
              apply={(result) => void flow.apply(row.doi, result)}
              discard={() => flow.discard(row.doi)}
              retry={() => flow.request([row.doi])}
            />
          ))}
        </div>
        {!visible.length && !manual.length && (
          <p className="pc-empty">
            {tab === 'picked' && !chosen.size ? '还没有勾选题录。' : '当前条件下没有题录。'}
          </p>
        )}
        {pages > 1 && (
          <nav className="pc-pages" aria-label="题录分页">
            <button className="btn sm" disabled={!index} onClick={() => go(index - 1)}>
              上一页
            </button>
            <span>
              {index + 1} / {pages}
            </span>
            <button className="btn sm" disabled={index >= pages - 1} onClick={() => go(index + 1)}>
              下一页
            </button>
          </nav>
        )}
        {!!manual.length && (
          <details className="pc-manual" open={!visible.length}>
            <summary>检索仅有题名 · 待人工查证 {manual.length} 条</summary>
            <p className="pc-hint">
              未找到可用 DOI。可复制题名，在科研办公的文献库中手动检索。这里的标题不会进入导出。
            </p>
            {manual.map(({ title, round }, index) => (
              <div key={index} className="pc-manual-item">
                <span>
                  第 {round} 轮 · {title}
                </span>
                <button
                  className="icon-btn"
                  aria-label={'复制题名 ' + (index + 1)}
                  onClick={() => void flow.copy(title, '已复制题名。')}
                >
                  <Copy size={15} />
                </button>
              </div>
            ))}
          </details>
        )}
        {result.limited && (
          <p className="pc-hint">回答中的标识较多，最多列出 {maxMentions} 个不同 DOI，其余内容见原回答。</p>
        )}
      </Modal>
      {flow.confirm && (
        <Modal
          title="向 Crossref 核对 DOI"
          extra="pc-modal pc-consent"
          close={flow.cancel}
          foot={
            <>
              <button className="btn" onClick={flow.cancel}>
                取消
              </button>
              <button className="btn primary" onClick={review}>
                <Globe size={15} />
                确认核对 {flow.confirm.length} 条
              </button>
            </>
          }
        >
          <p>
            将逐一向公开索引 Crossref 发送下列
            DOI，不发送对话内容、题名、搜索词或附件。请先检查标识符中是否夹带了无关字符。
          </p>
          <ol>
            {flow.confirm.map((id) => (
              <li key={id}>{id}</li>
            ))}
          </ol>
          <p className="pc-hint">核对后请逐条比较并决定是否采用。可中途停止，已发送的请求无法收回。</p>
        </Modal>
      )}
      {delivery && (
        <Deliver
          owner={flow.owner}
          validate={flow.validate}
          selection={delivery}
          close={() => setDelivery(undefined)}
        />
      )}
      {compare && (
        <CompareLibrary
          owner={flow.owner}
          validate={flow.validate}
          rows={selected}
          close={() => setCompare(false)}
          skip={(ids) => {
            pick(
              selected.filter((row) => ids.has(row.doi)),
              false,
            )
            setCompare(false)
            flow.setNote('已取消勾选 ' + ids.size + ' 个相同 DOI。')
          }}
        />
      )}
    </>
  )
}

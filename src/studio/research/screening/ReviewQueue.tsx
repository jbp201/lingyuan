import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronRight, FileText, ListFilter, RotateCcw } from 'lucide-react'
import { Button, Dialog } from '../../shared'
import { errorText } from '../../model'
import {
  accepted,
  choices,
  decision,
  heading,
  judge,
  labels,
  locked,
  messageOf,
  roundNames,
  updateRow,
  type Project,
  type Round,
} from './model'
import { statuses } from './counts'
import { Citation, Criteria, Notice, searchable } from './pieces'
import { chooseVote, fromVote, StudyField, VoteForm, type Draft } from './VoteForm'
import type { Session } from './archive'
const PdfDesk = lazy(() => import('./PdfDesk'))

type Filter =
  'all' | 'pending' | 'pass' | 'include' | 'exclude' | 'hold' | 'missing' | 'conflicts' | 'draft'
interface Props {
  p: Project
  session: Session
  round: Round
  target?: string
  compare: (code: string) => void
  finish: () => void
}
export function ReviewQueue({ p, session, round, target, compare, finish }: Props) {
  const review = useMemo(() => statuses(p, round), [p, round])
  const [filter, view] = useState<Filter>(!target && review.pending.length ? 'pending' : 'all')
  const [scope, group] = useState('')
  const [query, type] = useState('')
  const [focus, select] = useState(target ?? '')
  const [panel, open] = useState<'list' | 'pdf' | 'clear'>()
  const [error, fail] = useState('')
  const [stamp, render] = useState(0)
  const [draftStudy, enter] = useState<string>()
  const [page, turn] = useState(0)
  const [siblings, expand] = useState(0)
  const pane = useRef<HTMLDivElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  const reviewRoot = useRef<HTMLDivElement>(null)
  const term = useDeferredValue(query.trim().toLowerCase())
  const draftRows = useMemo(
    () => (session.drafts.size ? review.items.filter((r) => session.drafts.has(round + '/' + r.code)) : []),
    [session, review, round, stamp],
  )
  const selected = useMemo(() => {
    const source =
      filter === 'all'
        ? review.items
        : filter === 'draft'
          ? draftRows
          : filter === 'pass' || filter === 'include'
            ? review.pass
            : review[filter]
    return source.filter(
      (r) =>
        (!scope || scope === r.batch) &&
        (!term || searchable(r).includes(term) || r.source.abstract?.toLowerCase().includes(term)),
    )
  }, [review, term, scope, filter, draftRows])
  const count = selected.length
  const at = Math.max(
    0,
    selected.findIndex((r) => r.code === focus),
  )
  const item = selected[at],
    code = item?.code ?? ''
  const data = p.work.rows[code]
  const related = useMemo(
    () => (code ? p.pool.records.filter((r) => p.work.rows[r.code]?.duplicate?.keep === code) : []),
    [code, p],
  )
  const hints = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of related) {
      for (const hint of row.origin?.pages ?? []) if (!map.has(hint.id)) map.set(hint.id, hint.page)
      const location = p.work.rows[row.code]?.pdf
      if (location?.id) map.set(location.id, location.page)
    }
    return map
  }, [related, p])
  const result = accepted(p, code, round)
  const fixed = locked(p, round)
  const stageKey = round + '/' + code
  const draft = session.drafts.get(stageKey) ?? fromVote(result.own, data?.study)
  const size = 54
  const currentPage = Math.min(page, Math.max(0, Math.floor((count - 1) / size)))
  const rows = selected.slice(currentPage * size, (currentPage + 1) * size)
  const modal = panel !== undefined
  const nextTab =
    round === 'title' && !p.pool.task ? '开始全文核对' : p.pool.task ? '导出复核结果' : '查看核对表'
  useEffect(() => {
    enter(undefined)
    expand(0)
    fail('')
    pane.current?.scrollTo(0, 0)
    summary.current?.scrollTo(0, 0)
    turn(Math.floor(at / size))
  }, [code])
  useEffect(() => {
    turn(0)
  }, [term, scope, filter])
  useEffect(() => {
    const buttons = reviewRoot.current?.querySelectorAll<HTMLElement>(
      '.lysc-rows button[aria-current=true]',
    )
    for (const active of buttons ?? []) if (active.offsetWidth) active.scrollIntoView({ block: 'nearest' })
  }, [code, currentPage, panel])
  function reset(f: Filter) {
    type('')
    group('')
    view(f)
    select('')
    turn(0)
  }
  function change(next: Draft) {
    session.drafts.set(stageKey, next)
    render(stamp + 1)
    fail('')
  }
  function pick(id: string) {
    select(id)
    open(undefined)
  }
  function step(dir: number) {
    const row = selected[at + dir]
    if (row) pick(row.code)
  }
  function accept() {
    if (!draft.choice || fixed || !code) return
    try {
      const next = judge(p, code, round, decision(draft.choice, draft.reason, draft.note))
      const fresh =
        draft.choice === 'include' && !p.pool.task
          ? updateRow(next, code, { study: draft.study.trim() })
          : next
      session.drafts.delete(stageKey)
      session.edit(fresh, roundNames[round] + ' · ' + code, true, { round, code })
      const target = selected[at + 1] ?? (filter !== 'all' ? selected[0] : undefined)
      select(target?.code ?? code)
      fail('')
    } catch (e) {
      fail(errorText(e))
    }
  }
  const hot = useRef<(e: KeyboardEvent) => void>(() => {})
  hot.current = (e) => {
    if (!item || modal || e.isComposing || e.repeat || e.defaultPrevented) return
    const top = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
    if (!top?.classList.contains('lysc-room')) return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey && !fixed && draft.choice) {
      e.preventDefault()
      if (!result.own || session.drafts.has(stageKey)) accept()
      return
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return
    if (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]')) return
    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault()
      step(e.key === 'j' ? 1 : -1)
      return
    }
    if (fixed) return
    const choice = choices(round)[Number(e.key) - 1]
    if (choice) {
      e.preventDefault()
      change(chooseVote(draft, choice))
    }
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => hot.current(e)
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [])
  const filterChoices: [Filter, string, number][] = [
    ['all', '全部', review.items.length],
    ['pending', '尚未判断', review.pending.length],
    ['hold', '待核实', review.hold.length],
    [round === 'title' ? 'pass' : 'include', round === 'title' ? '进入全文' : '纳入', review.pass.length],
    ['exclude', '排除', review.exclude.length],
  ]
  if (round === 'full') filterChoices.push(['missing', '未获取', review.missing.length])
  if (draftRows.length || filter === 'draft')
    filterChoices.push(['draft', '未确认的卡片', draftRows.length])
  if (review.conflicts.length) filterChoices.push(['conflicts', '未决分歧', review.conflicts.length])
  function queue() {
    return (
      <div className="lysc-queue">
        <strong>
          {roundNames[round]} · {review.items.length.toLocaleString()} 条
        </strong>
        <input
          type="search"
          aria-label="筛选队列检索"
          placeholder="编号、题名、作者、摘要或 DOI"
          value={query}
          onChange={(e) => type(e.target.value)}
        />
        <div className="lysc-line">
          <select
            aria-label="按判断筛选"
            value={filter}
            onChange={(e) => {
              view(e.target.value as Filter)
              select('')
            }}
          >
            {filterChoices.map(([id, name, count]) => (
              <option value={id} key={id}>
                {name} · {count}
              </option>
            ))}
          </select>
          {p.pool.batches.length > 1 && (
            <select
              aria-label="按来源批次"
              value={scope}
              onChange={(e) => {
                group(e.target.value)
                select('')
              }}
            >
              <option value="">全部来源</option>
              {p.pool.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id} · {b.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="lysc-rows">
          {rows.map((r) => {
            const row = accepted(p, r.code, round)
            return (
              <button key={r.code} aria-current={r.code === code} onClick={() => pick(r.code)}>
                <small>
                  {r.code} ·{' '}
                  {row.conflict ? '分歧' : row.effective ? labels[row.effective.choice] : '未判断'}
                  {session.drafts.has(round + '/' + r.code) ? ' · 编辑中' : ''}
                </small>
                <span>{heading(r)}</span>
              </button>
            )
          })}
        </div>
        {count > size && (
          <div className="lysc-line">
            <Button disabled={!currentPage} onClick={() => turn(currentPage - 1)}>
              上一组
            </Button>
            <small>
              {currentPage + 1} / {Math.ceil(count / size)}
            </small>
            <Button disabled={(currentPage + 1) * size >= count} onClick={() => turn(currentPage + 1)}>
              下一组
            </Button>
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="lysc-review" ref={reviewRoot}>
      <aside className="lysc-left">{queue()}</aside>
      <div className="lysc-main">
        <div className="lysc-nav">
          <Button tone="soft" icon={ListFilter} className="lysc-open-list" onClick={() => open('list')}>
            队列
          </Button>
          <strong className="lyx-flex">{count ? `${at + 1} / ${count}` : '已到队尾'}</strong>
          <Button label="上一条" icon={ArrowUp} disabled={!at} onClick={() => step(-1)} />
          <Button label="下一条" icon={ArrowDown} disabled={at >= count - 1} onClick={() => step(1)} />
          {item && (
            <Button
              className="lysc-jump"
              onClick={() => {
                const panel = pane.current?.querySelector<HTMLElement>('.lysc-vote')
                if (panel) pane.current?.scrollTo({ top: panel.offsetTop })
              }}
            >
              判断
            </Button>
          )}
          {item && (
            <Button
              tone={round === 'full' ? 'soft' : 'outline'}
              icon={FileText}
              onClick={() => open('pdf')}
            >
              {data?.pdf ? (data.pdf.id ? '回到原页' : '找回原件') : '本机全文'}
            </Button>
          )}
        </div>
        {item ? (
          <div className="lysc-body" ref={pane}>
            <div className="lysc-detail" ref={summary}>
              <Citation row={item} p={p} />
              {!!related.length && (
                <details
                  key={code}
                  className="lysc-expand"
                  onToggle={(e) => expand(e.currentTarget.open ? 8 : 0)}
                >
                  <summary>核对其他来源 · 已标记重复 {related.length} 条</summary>
                  {related.slice(0, siblings).map((r) => (
                    <div className="lysc-batch" key={r.code}>
                      <Citation row={r} p={p} compact />
                    </div>
                  ))}
                  {siblings > 0 && siblings < related.length && (
                    <Button onClick={() => expand(siblings + 8)}>继续显示</Button>
                  )}
                </details>
              )}
              {data?.pdf && (
                <button className="lysc-link" onClick={() => open('pdf')}>
                  {data.pdf.id ? '已关联 ' : ''}
                  {data.pdf.title} · 第 {data.pdf.page} 页
                  {data.pdf.anchor
                    ? ` · ${data.pdf.anchor.layer === 'ocr' ? 'OCR ' : ''}第 ${data.pdf.anchor.offset + 1} 字符`
                    : ''}
                </button>
              )}
              {round === 'title' && data?.full && (
                <Notice>已有全文判断。若改为排除或待核实，该判断暂不计数，再次进入全文时恢复。</Notice>
              )}
              <Criteria rules={p.pool.protocol} />
            </div>
            <aside className="lysc-vote">
              <div className="lysc-between">
                <strong>{roundNames[round]}</strong>
                <small>{result.own ? '已记 · ' + labels[result.own.choice] : '尚未判断'}</small>
              </div>
              {fixed ? (
                <>
                  <Notice>复核范围已固定。原始判断留存，需更改时到「复核」商定结论。</Notice>
                  <p>主筛　{messageOf(result.own)}</p>
                  {result.other && (
                    <>
                      <p>复核　{messageOf(result.other)}</p>
                      <p>当前　{result.conflict ? '未决分歧' : messageOf(result.effective)}</p>
                      <Button tone="soft" onClick={() => compare(code)}>
                        查看复核记录
                      </Button>
                    </>
                  )}
                  {round === 'full' && result.effective?.choice === 'include' && (
                    <>
                      <StudyField code={code} value={draftStudy ?? data?.study ?? ''} change={enter} />
                      <Button
                        disabled={draftStudy === undefined}
                        onClick={() => {
                          session.edit(updateRow(p, code, { study: draftStudy?.trim() }), '更新研究标识')
                          enter(undefined)
                        }}
                      >
                        保存研究标识
                      </Button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <VoteForm
                    round={round}
                    value={draft}
                    rules={p.pool.protocol}
                    change={change}
                    study={p.pool.task ? undefined : code}
                  />
                  {error && (
                    <p className="lysc-alert" role="alert">
                      {error}
                    </p>
                  )}
                  <div className="lysc-decision">
                    <Button
                      icon={Check}
                      tone="primary"
                      disabled={!draft.choice || (!!result.own && !session.drafts.has(stageKey))}
                      onClick={accept}
                    >
                      确认判断{at < count - 1 ? '并下一条' : ''}
                    </Button>
                    {session.drafts.has(stageKey) && (
                      <Button
                        label="放弃卡片编辑"
                        icon={RotateCcw}
                        onClick={() => {
                          session.drafts.delete(stageKey)
                          render(stamp + 1)
                          fail('')
                        }}
                      />
                    )}
                    {result.own && <Button onClick={() => open('clear')}>重置</Button>}
                  </div>
                  <small>
                    确认后在本机保存。
                    <span className="lysc-keyhint">J / K 切换，数字键选择，Ctrl 或 ⌘ 加回车确认。</span>
                    {session.drafts.has(stageKey) ? '此卡尚未确认。' : ''}
                  </small>
                </>
              )}
            </aside>
          </div>
        ) : (
          <div className="lysc-empty">
            <Check size={30} />
            <h3>
              {!review.items.length
                ? '本轮还没有题录'
                : review.pending.length
                  ? '未找到匹配题录'
                  : '本轮都已记录判断'}
            </h3>
            {!!review.items.length && (
              <p>
                有 {review.hold.length} 条待核实，{review.conflicts.length} 条分歧未处理。
              </p>
            )}
            <div className="lysc-line">
              {!!review.items.length && (
                <Button tone="outline" onClick={() => reset('all')}>
                  查看全部
                </Button>
              )}
              {!!review.hold.length && <Button onClick={() => reset('hold')}>回看待核实</Button>}
              <Button tone="primary" icon={ChevronRight} onClick={finish}>
                {nextTab}
              </Button>
            </div>
          </div>
        )}
      </div>
      {panel === 'list' && (
        <Dialog title="筛选队列" onClose={() => open(undefined)}>
          {queue()}
        </Dialog>
      )}
      {panel === 'pdf' && item && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              正在打开本机阅读器…
            </div>
          }
        >
          <PdfDesk
            entry={item}
            related={hints}
            current={data?.pdf}
            close={() => open(undefined)}
            bind={(pdf) => {
              session.edit(updateRow(p, code, { pdf }), '全文位置 · ' + code)
              open(undefined)
            }}
          />
        </Suspense>
      )}
      {panel === 'clear' && (
        <Dialog
          title="重置本轮判断"
          onClose={() => open(undefined)}
          footer={
            <>
              <Button onClick={() => open(undefined)}>取消</Button>
              <Button
                tone="danger"
                onClick={() => {
                  session.drafts.delete(stageKey)
                  session.edit(judge(p, code, round), '重置判断 · ' + code, true, { round, code })
                  open(undefined)
                }}
              >
                确认重置
              </Button>
            </>
          }
        >
          <p>
            将 {code} 的{roundNames[round]}恢复为未判断。关联 PDF 和另一轮判断会保留。
          </p>
        </Dialog>
      )}
    </div>
  )
}

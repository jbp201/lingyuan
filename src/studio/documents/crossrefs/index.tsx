import { useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Paper } from '../../model'
import { Button, Dialog, Empty } from '../../shared'
import { audit, type Line, type Report, type Target } from './audit'
import { labelOf, type Span } from './numbers'
import { excerpts, linkedCaptions, revise, type Change } from './edits'
import Row, { brief, Fragment } from './Row'
import './crossrefs.css'

type Props = {
  paper: Paper
  close: () => void
  apply: (paper: Paper, at: number, end: number, count: number) => void
  locate: (at: number, end: number) => void
  caption: (at: number) => void
  format: () => void
}

type Filter = '待核对' | '正文' | '图表'
const pageSize = 10
function search(row: Line, query: string, number?: string) {
  if (!query) return true
  if (number) {
    if (row.type === 'reference') return row.value.key === number
    if (row.type === 'object')
      return [row.value.printed, row.value.source, row.value.prior].some((n) => n?.key === number)
  }
  const text =
    row.type === 'reference'
      ? [row.value.left, row.value.raw, row.value.right].join('')
      : row.type === 'object'
        ? [row.value.printed?.raw, row.value.source?.raw, row.value.title].join(' ')
        : row.value.title
  return (text + ' ' + row.value.line).replace(/\s/g, '').toLowerCase().includes(query)
}
const name = (v: { name: string; created: number }) =>
  brief(v.name, 22) + ' · ' + new Date(v.created).toLocaleString('zh-CN', { hour12: false })

function Desk({
  paper,
  close,
  apply,
  locate,
  caption,
  format,
  report,
  version,
  compare,
}: Props & {
  report: Report
  version: string
  compare: (id: string) => void
}) {
  const { lines, refs, entries } = report
  const versions = paper.review?.versions.filter((v) => v.text !== paper.text) ?? []
  const issues = useMemo(() => lines.filter((l) => l.value.problem), [lines])
  const [tab, setTab] = useState<Filter>('待核对')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<number | null>(issues[0]?.value.at ?? null)
  const [changes, select] = useState(new Map<number, Change>())
  const [preview, review] = useState(false)
  const [problem, warn] = useState('')
  const [pending, ask] = useState<{ leave: () => void }>()
  const list = useRef<HTMLOListElement>(null)
  const key = query.replace(/\s/g, '').toLowerCase()
  const number = labelOf(key)?.key
  const all = useMemo(
    () =>
      lines.filter(
        (row) =>
          (tab === '待核对'
            ? !!row.value.problem
            : tab === '正文'
              ? row.type === 'reference'
              : row.type !== 'reference') && search(row, key, number),
      ),
    [lines, tab, key, number],
  )
  const edits = useMemo(() => [...changes.values()].sort((a, b) => a.at - b.at), [changes])
  const samples = useMemo(
    () => (preview ? excerpts(paper.text, edits) : undefined),
    [paper.text, preview, edits],
  )
  const linked = preview ? linkedCaptions(paper, report, changes) : []
  const total = preview ? edits.length : all.length
  const last = Math.max(0, Math.ceil(total / pageSize) - 1)
  const current = Math.min(page, last)
  const start = current * pageSize
  const count = { 待核对: issues.length, 正文: refs.length, 图表: lines.length - refs.length }
  const reset = (n = 0) => {
    setPage(n)
    warn('')
    setOpen(null)
    requestAnimationFrame(() => list.current?.closest('.lyx-dialog-content')?.scrollTo(0, 0))
  }
  function choose(row: Line, edit?: Change) {
    const next = new Map(changes)
    if (edit) next.set(row.value.at, edit)
    else next.delete(row.value.at)
    select(next)
    warn('')
    if (!next.size && preview) {
      review(false)
      reset()
    }
  }
  function confirm() {
    try {
      const result = revise(paper, report, edits)
      apply(result.next, result.at, result.at + result.length, edits.length)
    } catch (e) {
      warn(e instanceof Error ? e.message : '未修改文稿。请重新核对这份作品。')
    }
  }
  const leave = (next: () => void) => (changes.size ? ask({ leave: next }) : next())
  const cancel = () => (pending ? ask(undefined) : leave(close))
  const go = (spot: Span) => leave(() => locate(spot.at, spot.end))
  const edit = (item: Target) => leave(() => caption(item.at))
  const showUses = (item: Target) => {
    setTab('正文')
    setQuery(item.printed?.raw ?? '')
    reset()
  }
  return (
    <Dialog
      wide
      title={preview ? '确认图表改号' : '核对图表引用'}
      onClose={cancel}
      footer={
        pending ? (
          <>
            <Button onClick={() => ask(undefined)}>继续核对</Button>
            <Button tone="danger" onClick={pending.leave}>
              放弃选择并离开
            </Button>
          </>
        ) : preview ? (
          <>
            <Button
              onClick={() => {
                review(false)
                reset()
              }}
            >
              继续核对
            </Button>
            <Button tone="primary" onClick={confirm}>
              确认修改 {edits.length} 处
            </Button>
          </>
        ) : (
          <>
            {!changes.size && <Button onClick={format}>论文排版</Button>}
            <Button tone={changes.size ? 'plain' : 'primary'} onClick={cancel}>
              {changes.size ? '取消' : '完成'}
            </Button>
            {!!changes.size && (
              <Button
                tone="primary"
                onClick={() => {
                  review(true)
                  reset()
                }}
              >
                预览修改 {changes.size} 处
              </Button>
            )}
          </>
        )
      }
    >
      <div className="lyxr">
        {pending ? (
          <p role="alert">已选的 {changes.size} 处修改还没有写入文稿。离开后需要重新选择。</p>
        ) : (
          <>
            {preview ? (
              <>
                <p>只修改下列题号。确认后可以一次撤销。</p>
                {!!linked.length && (
                  <div className="lyxr-set">
                    <span className="lyx-muted">所选题注仍有 {linked.length} 处原稿旧号。</span>
                    <Button
                      tone="soft"
                      onClick={() => {
                        const next = new Map(changes)
                        for (const item of linked) next.set(item.row.value.at, item)
                        select(next)
                        reset()
                      }}
                    >
                      加入题号同步
                    </Button>
                  </div>
                )}
                {problem && (
                  <p role="alert" className="lyx-error">
                    {problem}
                  </p>
                )}
                <ol className="lyxr-list" ref={list}>
                  {edits.slice(start, start + pageSize).map((item) => (
                    <li key={item.at} className="lyxr-edit">
                      <div className="lyxr-meta">
                        <span>
                          第 {item.line} 行 · {item.row.type === 'object' ? '原稿题号' : '正文引用'}
                        </span>
                        <b>
                          {item.before} → {item.after}
                        </b>
                        <Button onClick={() => choose(item.row)}>保留原文</Button>
                      </div>
                      <p>
                        {item.row.type === 'reference' ? (
                          <Fragment row={item.row} preview={samples?.get(item.at)} />
                        ) : (
                          <>同步原稿，排版后显示的题号不变。</>
                        )}
                      </p>
                      <small>
                        对应第 {item.target.line} 行 · {brief(item.target.title, 86)}
                      </small>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <>
                <div className="lyxr-top">
                  <strong>{report.mode}</strong>
                  {!!versions.length && (
                    <label>
                      <span>对照</span>
                      <select
                        value={version}
                        disabled={!!changes.size}
                        aria-label="对照审阅版本"
                        onChange={(e) => compare(e.target.value)}
                      >
                        <option value="">仅当前正文</option>
                        {versions.map((v) => (
                          <option key={v.id} value={v.id}>
                            {name(v)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <details className="lyxr-scope">
                    <summary>核对范围</summary>
                    <p>
                      按当前文稿预览和 Word 的题注核对，图、表分别计数。识别独立本机插图和带「表题」的
                      Markdown 表格。{report.chapter ? '按所选章节顺序自 1 起算，章外保留原题注。' : ''}
                    </p>
                    <p>
                      识别正文中「图」或「表」加阿拉伯数字的常见写法。分图、范围、引用的外部图表、表内文字、脚注、代码和公式等请另行核对。编号相同不能证明所指内容正确。
                    </p>
                    <p>
                      原稿编号来自当前题注开头的手写旧号。
                      {versions.length
                        ? '选择旧稿后，只比对唯一图片标记或标题、内容相同且唯一的表格。历史正文按当前规则重新排号。'
                        : ''}
                      核对在本机完成，只有确认的修改才写入文稿。
                    </p>
                  </details>
                </div>
                {report.history && (
                  <p className="lyx-muted" role="status">
                    {report.history}
                  </p>
                )}
                <div className="lyxr-bar">
                  <div className="lyxr-tabs" role="group" aria-label="核对项目">
                    {(['待核对', '正文', '图表'] as const).map((label) => (
                      <button
                        type="button"
                        key={label}
                        aria-pressed={tab === label}
                        onClick={() => {
                          setTab(label)
                          setQuery('')
                          reset()
                        }}
                      >
                        {label} <small>{count[label]}</small>
                      </button>
                    ))}
                  </div>
                  {(count[tab] > pageSize || !!query) && (
                    <input
                      type="search"
                      placeholder="查找题号、文字或行"
                      aria-label="查找核对项"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value)
                        reset()
                      }}
                    />
                  )}
                </div>
                {!all.length ? (
                  <Empty
                    icon={!key && tab === '待核对' && refs.length ? CheckCircle2 : undefined}
                    title={
                      key
                        ? '没有匹配项'
                        : tab === '图表'
                          ? '未找到可识别的图表'
                          : tab === '正文' || !refs.length
                            ? '未识别到常见的正文图表引用'
                            : '已识别的题号未见明确冲突'
                    }
                  >
                    {!key && (
                      <p>
                        {entries.length
                          ? '请在「正文」和「图表」中核对实际指向。'
                          : '请先检查插图或 Markdown 表格的题注。'}
                      </p>
                    )}
                  </Empty>
                ) : (
                  <ol ref={list} className="lyxr-list">
                    {all.slice(start, start + pageSize).map((row) => (
                      <Row
                        key={row.value.at}
                        row={row}
                        paper={paper}
                        entries={entries}
                        selected={changes.get(row.value.at)}
                        go={go}
                        edit={edit}
                        showUses={showUses}
                        expanded={open === row.value.at}
                        toggle={() => setOpen(open === row.value.at ? null : row.value.at)}
                        choose={(change) => choose(row, change)}
                      />
                    ))}
                  </ol>
                )}
              </>
            )}
            {last > 0 && (
              <div className="lyxr-pages">
                <Button
                  icon={ChevronLeft}
                  label="上一页"
                  disabled={!current}
                  onClick={() => reset(current - 1)}
                />
                <span>
                  {start + 1}–{Math.min(start + pageSize, total)} / {total}
                </span>
                <Button
                  icon={ChevronRight}
                  label="下一页"
                  disabled={current >= last}
                  onClick={() => reset(current + 1)}
                />
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}

export default function CrossReferences(props: Props) {
  const [initial, refresh] = useState(props.paper)
  const [version, compare] = useState('')
  const report = useMemo(() => audit(initial, version), [initial, version])
  if (initial !== props.paper || typeof report === 'string')
    return (
      <Dialog
        title="核对图表引用"
        onClose={props.close}
        footer={
          <>
            <Button onClick={props.close}>返回编辑器</Button>
            {initial !== props.paper ? (
              <Button
                tone="primary"
                onClick={() => {
                  refresh(props.paper)
                  compare('')
                }}
              >
                重新核对
              </Button>
            ) : (
              <Button tone="primary" onClick={props.format}>
                论文排版
              </Button>
            )}
          </>
        }
      >
        <p role="alert">
          {initial !== props.paper ? '文稿已发生变化。请重新核对，原来的选择没有写入。' : String(report)}
        </p>
      </Dialog>
    )
  return <Desk key={version} {...props} report={report} version={version} compare={compare} />
}

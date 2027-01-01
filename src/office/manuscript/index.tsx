import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, MapPin, Sparkles } from 'lucide-react'
import { safeError, scope } from '../../core/app'
import type { Paper } from '../../studio/model'
import { openEditor } from '../../studio/library'
import { Spinner } from '../../ui/primitives'
import { choosePaper, changeTarget, useWriter } from '../../writing/state'
import { selectionLimit } from '../../writing/contracts'
import Desk, { type CompareProps, type View } from './Desk'
import { Preview } from './Preview'
import { comparePapers, filters, type Tag, type Comparison } from './proof'
import { RevisionButton } from './redline/Export'

function ChangeView({
  view,
  result,
  thread,
  close,
}: {
  view: View<Paper>
  result: Comparison
  thread?: string
  close: () => void
}) {
  const [type, filter] = useState<Tag | 'all'>('all')
  const [query, typeText] = useState('')
  const [index, pick] = useState(0)
  const { current, busy, older, version, check } = view
  const rows = useMemo(() => {
    const s = query.trim().toLowerCase()
    return result.rows.filter((row) => {
      if (type !== 'all' && !row.tags.includes(type)) return false
      if (!s) return true
      return [
        result.a.text.slice(row.before.from, row.before.to),
        result.b.text.slice(row.after.from, row.after.to),
        ...(row.fields?.flatMap((f) => [f.field, f.before, f.after]) ?? []),
      ].some((value) => value.toLowerCase().includes(s))
    })
  }, [type, query, result])
  const at = Math.min(index, rows.length - 1)
  const row = rows[at]
  const fragment = row ? result.b.text.slice(row.after.from, row.after.to) : ''
  const selected = fragment.trim()
  const editable = row && !row.fields && selected.length > 0 && selected.length <= selectionLimit
  function open(edit = false) {
    if (!row || busy || (edit && !editable)) return
    check(() => {
      if (thread === undefined) {
        view.locate?.({ offset: row.after.from, length: Math.max(0, row.after.to - row.after.from) })
        close()
        return
      }
      const previous = useWriter.getState().target
      if (previous?.document && previous.document !== current.id) {
        const draft = openEditor(previous.document, scope())
        if (draft && draft.read().status !== 'ready') throw Error('另一份文稿尚未保存，请先完成保存。')
      }

      const start = row.after.from + (edit ? fragment.length - fragment.trimStart().length : 0)
      choosePaper(thread, current.id)
      changeTarget({
        compared: {
          document: current.id,
          revision: current.revision,
          createdAt: current.createdAt,
          updatedAt: current.updatedAt,
          from: start,
          to: edit ? start + selected.length : row.after.to,
          edit: edit ? selected : undefined,
        },
      })
      close()
    })
  }
  const oldName = older?.title || version?.name || '历史正文'
  if (!result.rows.length)
    return (
      <p className="ly-mcmp-note">
        {version ? '两份正文一致。' : '正文、可比较的已引用题录和插图未发现差异。'}不比较排版与批注。
      </p>
    )
  return (
    <>
      <div className="ly-mcmp-search" data-revision={result.edits > 0 || undefined}>
        <select
          value={type}
          aria-label="查看哪类差异"
          onChange={(e) => {
            filter(e.target.value as Tag | 'all')
            pick(0)
          }}
        >
          <option value="all">全部差异 · {result.rows.length}</option>
          {Object.entries(filters).map(
            ([key, label]) =>
              result.totals.has(key as Tag) && (
                <option value={key} key={key}>
                  {label} · {result.totals.get(key as Tag)}
                </option>
              ),
          )}
        </select>
        <input
          className="input"
          type="search"
          placeholder="查找改动文字"
          aria-label="查找改动文字"
          value={query}
          onChange={(e) => {
            typeText(e.target.value)
            pick(0)
          }}
        />
        {result.edits > 0 && <RevisionButton view={view} comparison={result} />}
      </div>
      {!result.edits && <p className="ly-mcmp-note">差异仅在题录或原图中，没有可导出的正文修订。</p>}
      {!row ? (
        <p className="ly-mcmp-note">没有符合条件的差异。</p>
      ) : (
        <>
          <div className="ly-mcmp-nav">
            <button type="button" aria-label="上一处差异" disabled={at === 0} onClick={() => pick(at - 1)}>
              <ChevronLeft size={17} />
            </button>
            <select aria-label="跳至差异" value={at} onChange={(e) => pick(Number(e.target.value))}>
              {rows.map((v, i) => (
                <option value={i} key={i}>
                  {i + 1}/{rows.length}　{v.title} · 现稿第 {v.after.line} 行
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-label="下一处差异"
              disabled={at === rows.length - 1}
              onClick={() => pick(at + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="ly-mcmp-tags" aria-live="polite">
            <b>
              {result.edits} 处正文差异{result.records ? ' · ' + result.records + ' 项题录或原图变化' : ''}
            </b>
            <span>
              {row.tags
                .filter((t) => t !== 'added' && t !== 'removed')
                .map((t) => filters[t])
                .join(' · ')}
            </span>
          </div>
          <Preview
            key={type + ':' + at + ':' + row.before.from + ':' + row.after.from}
            result={result}
            row={row}
            oldName={oldName}
            newName={current.title}
          />
          <div className="ly-mcmp-foot">
            <span>
              {thread === undefined
                ? '定位到当前文稿，保留两版内容。'
                : row.fields
                  ? '按标识对照，定位首次出现处。'
                  : editable
                    ? '修改前可核对现稿选段，不带入旧稿。'
                    : selected.length > selectionLimit
                      ? '片段较长，请定位后缩小选段。'
                      : '可定位后在现稿中重新选择文字。'}
            </span>
            <button className="btn" type="button" disabled={busy} onClick={() => open()}>
              <MapPin size={15} />
              {row.after.to === row.after.from ? '定位缺口' : '定位现稿'}
            </button>
            {thread !== undefined && editable && (
              <button className="btn primary" type="button" disabled={busy} onClick={() => open(true)}>
                <Sparkles size={15} />
                修改此处
              </button>
            )}
          </div>
        </>
      )}
    </>
  )
}

function Review({ view, thread, close }: { view: View<Paper>; thread?: string; close: () => void }) {
  const [report, update] = useState<Comparison>()
  const [error, fail] = useState('')
  const { current, older, version } = view
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        update(
          comparePapers(
            { text: older?.content.text ?? version?.text ?? '', paper: older?.content },
            { text: current.content.text, paper: current.content },
          ),
        )
      } catch (e) {
        fail(safeError(e))
      }
    }, 0)

    return () => clearTimeout(timer)
  }, [current, older, version])
  if (error)
    return (
      <p role="alert" className="alert-panel">
        {error}
      </p>
    )
  if (!report)
    return (
      <div className="loading" role="status">
        <Spinner />
        正在比较正文和标记
      </div>
    )
  return <ChangeView result={report} view={view} thread={thread} close={close} />
}

export default function CompareManuscripts(props: CompareProps) {
  return (
    <Desk<Paper> {...props} title="对照旧稿" kind="document">
      {(view) => <Review view={view} thread={props.thread} close={props.close} />}
    </Desk>
  )
}

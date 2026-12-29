import { Fragment, useMemo, useState, type ClipboardEvent, type ReactNode } from 'react'
import { LoaderCircle, Square } from 'lucide-react'
import { Button } from '../../shared'
import type { useTask } from '../../reading/useTask'
import { detail, heading, type RecordItem, type Protocol, type Project } from './model'

export function Progress({ task, cancel = false }: { task: ReturnType<typeof useTask>; cancel?: boolean }) {
  if (task.error)
    return (
      <p className="lysc-alert" role="alert">
        {task.error}
      </p>
    )
  return task.busy ? (
    <div className="lysc-line" role="status">
      <LoaderCircle size={16} className="lyx-spin" />
      <span className="lyx-flex">{task.progress}</span>
      {cancel && (
        <Button icon={Square} onClick={task.stop}>
          停止
        </Button>
      )}
    </div>
  ) : null
}
export function Field({
  label,
  value,
  change,
  max,
  rows,
  help,
  disabled,
}: {
  label: string
  value: string
  change: (s: string) => void
  max: number
  rows?: number
  help?: string
  disabled?: boolean
}) {
  const [warning, feedback] = useState('')
  function paste(e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    const { selectionStart: a, selectionEnd: b } = e.currentTarget
    if (value.length + text.length - ((b ?? 0) - (a ?? 0)) > max) {
      e.preventDefault()
      feedback(`本栏上限 ${max} 字符，过长的内容未粘贴。`)
    } else if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\p{Surrogate}]/u.test(text)) {
      e.preventDefault()
      feedback('粘贴内容含无法导出的控制字符，请先清理。')
    } else feedback('')
  }
  const props = {
    'aria-label': label,
    value,
    maxLength: max,
    placeholder: help,
    disabled,
    onPaste: paste,
    onInput: () => feedback(''),
  }
  return (
    <label className="lyx-field">
      {label}
      {rows ? (
        <textarea rows={rows} {...props} onChange={(e) => change(e.target.value)} />
      ) : (
        <input {...props} onChange={(e) => change(e.target.value)} />
      )}
      {warning && (
        <small className="lyx-error" role="alert">
          {warning}
        </small>
      )}
    </label>
  )
}
export function Notice({ children }: { children: ReactNode }) {
  return <p className="lysc-note">{children}</p>
}
export function Criteria({ rules, open = false }: { rules: Protocol; open?: boolean }) {
  return (
    <details className="lysc-expand" open={open}>
      <summary>查看筛选标准</summary>
      <div className="lysc-standards">
        <span>
          <b>研究问题</b>
          {rules.question || '未填写'}
        </span>
        <span>
          <b>纳入条件</b>
          {rules.include || '未填写'}
        </span>
        <span>
          <b>排除条件</b>
          {rules.exclude || '未填写'}
        </span>
        {!!rules.terms.length && (
          <span>
            <b>阅读高亮词</b>
            {rules.terms.join('、')}
          </span>
        )}
      </div>
    </details>
  )
}
export function searchable(row: RecordItem) {
  const s = row.source
  return [row.code, s.title, s.year, s.doi, s.publication, s.publisher, ...s.authors]
    .join(' ')
    .toLowerCase()
}
export function Highlight({ value, terms }: { value: string; terms: string[] }) {
  const tokens = useMemo(() => {
    if (!terms.length || !value) return value
    const regex = new RegExp(
      terms
        .slice()
        .sort((a, b) => b.length - a.length)
        .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|'),
      'giu',
    )
    const out: ReactNode[] = []
    let at = 0
    for (const m of value.matchAll(regex)) {
      if (!m[0] || out.length >= 180) break
      out.push(
        <Fragment key={m.index}>
          {value.slice(at, m.index)}
          <mark>{m[0]}</mark>
        </Fragment>,
      )
      at = m.index + m[0].length
    }
    out.push(value.slice(at))
    return out
  }, [value, terms])
  return <>{tokens}</>
}
export function Citation({ row, p, compact = false }: { row: RecordItem; p: Project; compact?: boolean }) {
  const data = row.source
  const name = p.pool.batches.find((b) => b.id === row.batch)?.label || row.batch
  const terms = p.pool.protocol.terms
  const body = data.abstract?.trim()
  return (
    <article className="lysc-citation" data-small={compact}>
      <small>
        {row.code}　{row.batch} · {name}
        {row.ordinal ? ' · 原文件第 ' + row.ordinal + ' 条' : ''}
      </small>
      <h3>
        <Highlight value={heading(row)} terms={terms} />
      </h3>
      {detail(data) && <p className="lysc-byline">{detail(data)}</p>}
      <div className="lysc-line">
        <small>{data.provenance === 'local' ? '本机录入 · 请核对' : data.provenance}</small>
        {data.doi && <small>DOI　{data.doi}</small>}
      </div>
      {data.flag && (
        <p className="lysc-alert">
          {data.flag === 'withdrawn'
            ? '题录有关联撤稿信息，请核查原件。'
            : '题录有关联更正信息，请核查原件。'}
        </p>
      )}
      {!compact && (
        <details className="lysc-expand">
          <summary>完整著录</summary>
          <p>
            {[
              data.authors.join('、'),
              data.year,
              data.title,
              data.publication,
              data.publisher,
              data.place,
              data.volume,
              data.issue,
              data.pages,
              data.doi,
              data.url,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </details>
      )}
      {compact ? (
        <details className="lysc-expand">
          <summary>核对摘要</summary>
          <p>{body || '没有摘要'}</p>
        </details>
      ) : (
        <>
          <h4>摘要</h4>
          {body ? (
            <p className="lysc-abstract">
              <Highlight value={body} terms={terms} />
            </p>
          ) : (
            <Notice>这条题录没有摘要。可先标记待核实，或取得原文后再判断。</Notice>
          )}
        </>
      )}
    </article>
  )
}

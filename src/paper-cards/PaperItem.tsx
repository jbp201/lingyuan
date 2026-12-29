import { useState } from 'react'
import { BookOpenCheck, Check, ChevronDown, Copy, MessageSquareQuote, TriangleAlert } from 'lucide-react'
import { Spinner } from '../ui/primitives'
import { sourceLabels } from '../studio/research/citations'
import type { PaperRow, Publication } from './model'
import { flagLabel } from './record'
import { differentHint, indexed, statusOf, usable } from './results'
import { comparison, type Lookup } from './verify'

const stamp = (at: number) =>
  new Date(at).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
function RecordDetails({ item }: { item?: Publication }) {
  if (!item) return <p>这次检索没有可完整读取的题录字段。</p>
  return (
    <>
      <b>{item.title}</b>
      <p>{item.authors.join('、') || '缺少作者'}</p>
      <p>
        {[
          item.year || '缺少年份',
          item.type === 'other' ? '类型未注明' : sourceLabels[item.type],
          item.publication,
          (item.volume || item.type === 'journal') && '卷 ' + (item.volume || '—'),
          (item.issue || item.type === 'journal') && '期 ' + (item.issue || '—'),
          (item.pages || item.type === 'journal') && '页 ' + (item.pages || '—'),
          item.place,
          item.publisher,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {!!item.flag && <p className="pc-warning">{flagLabel(item)}，请查阅原始发布记录。</p>}
    </>
  )
}

function Evidence({ row, locked, revert }: { row: PaperRow; locked: boolean; revert: () => void }) {
  const [asking, setAsking] = useState(false)
  return (
    <details className="pc-evidence">
      <summary>
        <ChevronDown size={14} aria-hidden />
        查看出处{row.hits.length > 1 ? ' · 检索 ' + row.hits.length + ' 次' : ''}
      </summary>
      {row.mention && (
        <div className="pc-source">
          <strong>回答片段{row.mention.count > 1 ? ' · 提及 ' + row.mention.count + ' 次' : ''}</strong>
          <p>{row.mention.context}</p>
          <small>这段文字只作定位线索，不会写进文献库或引文。</small>
        </div>
      )}
      {row.accepted && (
        <div className="pc-source">
          <strong>已采用的 Crossref 题录 · {stamp(row.accepted.at)}</strong>
          <RecordDetails item={row.accepted.record} />
          {asking ? (
            <div className="pc-inline">
              <span>撤销后会恢复原来的题录状态，已保存的文献库不受影响。</span>
              <button className="btn sm" onClick={() => setAsking(false)}>
                取消
              </button>
              <button
                className="btn sm negative"
                disabled={locked}
                onClick={() => {
                  setAsking(false)
                  revert()
                }}
              >
                确认撤销
              </button>
            </div>
          ) : (
            <button className="text-btn" disabled={locked} onClick={() => setAsking(true)}>
              撤销采用
            </button>
          )}
        </div>
      )}
      {row.hits.map((hit, i) => (
        <div key={i} className="pc-source">
          <strong>
            Crossref 检索 · 第 {hit.round} 轮 · {stamp(hit.at)}
          </strong>
          <RecordDetails item={hit.row.record} />
        </div>
      ))}
    </details>
  )
}

function CheckResult({
  row,
  check,
  locked,
  adopt,
  discard,
  retry,
  selected,
}: {
  row: PaperRow
  check: Lookup
  locked: boolean
  adopt: () => void
  discard: () => void
  retry: () => void
  selected: boolean
}) {
  if (check.status === 'working')
    return (
      <p className="pc-inline pc-wait" role="status">
        <Spinner />
        正在核对这个 DOI
      </p>
    )
  if (check.status === 'failed')
    return (
      <div className="pc-inline pc-return">
        <span className="pc-warning">{check.reason}</span>
        <button className="text-btn" disabled={locked || !selected} onClick={retry}>
          重试此条
        </button>
      </div>
    )
  const { rows, different, complete, hasRecord } = comparison(row, check.record)
  return (
    <section className="pc-return" aria-label={'核对差异 ' + row.doi}>
      <h4>
        {!complete
          ? '返回字段不全'
          : different
            ? '请核对差异'
            : hasRecord
              ? '核对结果'
              : '找到相同 DOI 的题录'}
      </h4>
      <div className="pc-compare" role="table" aria-label="字段对照">
        <div role="row">
          <b role="columnheader">字段</b>
          <b role="columnheader">{hasRecord ? '原题录' : '回答线索'}</b>
          <b role="columnheader">Crossref 返回</b>
        </div>
        {rows.map((field) => (
          <div key={field.label} role="row" data-status={field.state}>
            <b role="rowheader">
              {field.label}
              {field.state !== 'same' && (
                <small>
                  {field.state === 'different' ? '不同' : field.state === 'missing' ? '缺少' : '新增'}
                </small>
              )}
            </b>
            <span role="cell">{field.before || '—'}</span>
            <span role="cell">{field.after || '—'}</span>
          </div>
        ))}
      </div>
      {!!check.record.flag && <p className="pc-warning">{flagLabel(check.record)}，请查阅原始发布记录。</p>}
      <p>
        {complete
          ? '采用后，仅在这条回答下保留右栏题录。原回答和已保存的文献库不变。'
          : '题名、作者或年份不完整，暂不能采用。'}
      </p>
      <div className="pc-inline">
        <button className="btn sm" disabled={locked} onClick={discard}>
          {usable(row) ? '沿用原题录' : '保留待核'}
        </button>
        {complete && (
          <button className="btn sm primary" disabled={locked} onClick={adopt}>
            <Check size={14} />
            采用核对结果
          </button>
        )}
      </div>
    </section>
  )
}

export function PaperItem({
  row,
  selected,
  onSelect,
  check,
  locked,
  onCopy,
  apply,
  discard,
  retry,
}: {
  row: PaperRow
  selected: boolean
  onSelect: () => void
  check?: Lookup
  locked: boolean
  onCopy: () => void
  apply: (result?: Extract<Lookup, { status: 'received' }>) => void
  discard: () => void
  retry: () => void
}) {
  const record = row.accepted?.record ?? indexed(row)
  const available = !!usable(row)
  const author = record?.authors
  const fromReply = !record && row.mention?.title
  const title = record?.title || fromReply || (!row.hits.length ? '回答中的 DOI' : '检索记录待补全')
  const metadata = record
    ? [
        author?.length
          ? author.slice(0, 3).join('、') + (author.length > 3 ? ' 等 ' + author.length + ' 位' : '')
          : '缺少作者',
        record.year || '缺少年份',
        record.publication,
      ]
        .filter(Boolean)
        .join(' · ')
    : [row.mention?.authors, row.mention?.year, row.mention?.publication].filter(Boolean).join(' · ')
  return (
    <article className="pc-item" data-selected={selected} aria-label={row.doi}>
      <label className="pc-pick">
        <input
          type="checkbox"
          checked={selected}
          aria-label={'选择 ' + row.doi}
          onChange={onSelect}
          disabled={locked}
        />
        <span className="pc-main">
          <span className="pc-status" data-ready={available}>
            {row.hits.length || row.accepted ? (
              <BookOpenCheck size={15} aria-hidden />
            ) : (
              <MessageSquareQuote size={15} aria-hidden />
            )}
            {statusOf(row)}
            {row.hits.length && !row.accepted ? ' · Crossref' : ''}
          </span>
          <b className="pc-title">
            {!record && row.mention && row.hits.length > 0 ? '回答线索 · ' : ''}
            {title}
          </b>
          {metadata && <span className="pc-meta">{metadata}</span>}
          {!record && !!row.mention && !fromReply && (
            <span className="pc-meta pc-excerpt">{row.mention.context}</span>
          )}
        </span>
      </label>
      <div className="pc-offset">
        <div className="pc-doi">
          <span>{row.doi}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={onCopy}
            title="复制 DOI"
            aria-label={'复制 ' + row.doi}
          >
            <Copy size={14} />
          </button>
        </div>
        {differentHint(row) && (
          <p className="pc-warning">
            <TriangleAlert size={14} aria-hidden /> 回答中的字段可能不同，请对照出处。
          </p>
        )}
        {!!record?.flag && (
          <p className="pc-warning">
            <TriangleAlert size={14} aria-hidden /> {flagLabel(record)}，请查阅原始记录。
          </p>
        )}
        <Evidence row={row} locked={locked} revert={() => apply()} />
      </div>
      {check && (
        <CheckResult
          row={row}
          check={check}
          locked={locked}
          selected={selected}
          adopt={() => {
            if (check.status === 'received') apply(check)
          }}
          discard={discard}
          retry={retry}
        />
      )}
    </article>
  )
}

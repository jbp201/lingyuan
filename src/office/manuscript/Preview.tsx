import { useMemo, useState } from 'react'
import { diffArrays } from 'diff'
import { ReadButton } from '../../text-reader'
import { domOffset } from '../../writing/positions'
import { tableAt } from '../../studio/documents/thesis/plan'
import { splitTableRow } from '../../studio/sheets/delimited'
import type { Indexed, Mark } from './index-paper'
import { filters, type Comparison, type Difference, type Side } from './proof'

function TablePreview({ doc, mark, spot }: { doc: Indexed; mark: Mark; spot: Side }) {
  const rows = doc.text.slice(mark.from, mark.to).split(/\r\n?|\n/)
  const heading = rows.findIndex((s, i) => tableAt(s, rows[i + 1]))
  if (heading < 0) return null
  const first = Math.max(heading + 2, spot.line - mark.line)
  const last = Math.max(first, doc.place(Math.max(spot.from, spot.to - 1), spot.to).line - mark.line)
  const body = rows.slice(first, Math.min(last + 1, first + 5))
  const cells = (row: string) => splitTableRow(row).slice(0, 12)
  const clipped = splitTableRow(rows[heading]).length > 12 || last - first >= 5
  return (
    <div className="ly-mcmp-grid">
      <table>
        <thead>
          <tr>
            {cells(rows[heading]).map((v, i) => (
              <th key={i} scope="col">
                {v}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, i) => (
            <tr key={i}>
              {cells(row).map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {clipped && <small>表格预览最多显示 5 行数据、12 列。</small>}
    </div>
  )
}
function Evidence({ doc, spot, mark, change }: { doc: Indexed; spot: Side; mark: Mark; change: string }) {
  const image = mark.kind === 'picture' ? doc.image(mark.key) : undefined
  const [error, fail] = useState(false)
  const preview =
    image && !error ? (
      <img src={image.data} alt={mark.label} onError={() => fail(true)} />
    ) : (
      <small>当前没有可显示的原图。</small>
    )
  return (
    <div className="ly-mcmp-evidence">
      <b>
        {change}
        {filters[mark.kind]}
      </b>{' '}
      {mark.label}
      {mark.kind === 'table' && <TablePreview doc={doc} mark={mark} spot={spot} />}
      {mark.kind === 'picture' &&
        doc.paper &&
        (spot.marks.length > 1 ? (
          <details>
            <summary>核对插图</summary>
            {preview}
          </details>
        ) : (
          preview
        ))}
    </div>
  )
}
function snippets(before: string, after: string) {
  if (before === after) return { before, after }
  // A digit in isolation can obscure the amount that changed. Emphasize
  // complete percentages, decimal numbers and reference keys instead.
  const tokens = (s: string) =>
    s.match(
      /\[@[\w:.-]+(?:,[^\]\n]+)?\]|\[\^[^\]\n]+\]|[0-9０-９]+(?:[.,:/，．：][0-9０-９]+)*[%％‰]?|[a-zA-Z]+|[\s\S]/gu,
    ) ?? []
  const pieces =
    before.length + after.length <= 5000
      ? diffArrays(tokens(before), tokens(after), { timeout: 50, maxEditLength: 600 })?.map((part) => ({
          ...part,
          value: part.value.join(''),
        }))
      : undefined
  if (!pieces)
    return {
      before: <del>{before}</del>,
      after: <ins>{after}</ins>,
    }
  return {
    before: pieces.map((p, i) => (p.added ? null : p.removed ? <del key={i}>{p.value}</del> : p.value)),
    after: pieces.map((p, i) => (p.removed ? null : p.added ? <ins key={i}>{p.value}</ins> : p.value)),
  }
}
export function Preview({
  result,
  row,
  oldName,
  newName,
}: {
  result: Comparison
  row: Difference
  oldName: string
  newName: string
}) {
  const { before, after } = row
  const previous = result.a.text.slice(before.from, before.to)
  const current = result.b.text.slice(after.from, after.to)
  const [chosen, choose] = useState<'before' | 'after'>(current.trim() ? 'after' : 'before')
  const display = useMemo(
    () => snippets(previous.replace(/\r\n?/g, '\n'), current.replace(/\r\n?/g, '\n')),
    [previous, current],
  )
  const field = (side: 'before' | 'after') => {
    const old = side === 'before'
    const doc = old ? result.a : result.b
    const spot = row[side]
    const portion = old ? previous : current
    const imageOnly = !!row.fields && row.tags.includes('picture')
    const marks = row.fields && !imageOnly ? [] : spot.marks
    const delta = (old ? row.removed : row.added) ?? []
    const label = old ? '旧稿' : '现稿'
    const initial = { from: domOffset(doc.text, spot.from), to: domOffset(doc.text, spot.to) }
    const previousLine = doc.text.slice(Math.max(0, spot.from - 100), spot.from).split(/\r\n?|\n/u)
    const afterLine = doc.text.slice(spot.to, spot.to + 100).split(/\r\n?|\n/u)
    const nearby = previousLine.at(-1)
    const following = /[\r\n]$/u.test(portion) ? '' : afterLine[0]

    return (
      <section className="ly-mcmp-side" data-current={side === chosen} aria-label={label + '片段'}>
        <header>
          <strong>
            {label} · 第 {spot.line} 行
          </strong>
          <ReadButton
            name={old ? oldName : newName}
            text={doc.text}
            origin={label + (doc.paper ? ' · 本机已保存版本' : ' · 历史正文')}
            initial={initial}
            note={portion ? '已定位对照位置，行号按所选副本计算。' : '已定位缺口，空白处没有对应文字。'}
          />
        </header>
        {row.fields?.map((f, i) => (
          <div className="ly-mcmp-metadata" key={i}>
            <small>{f.field}</small>
            <span>{f[side] || '未填写'}</span>
          </div>
        ))}
        {!imageOnly && (
          <div className="ly-mcmp-excerpt" tabIndex={0}>
            <span>{nearby}</span>
            {portion ? (
              <span className="ly-mcmp-main">{display[side]}</span>
            ) : (
              <span className="ly-mcmp-gap">{old ? '〔插入位置〕' : '〔删除位置〕'}</span>
            )}
            <span>{following}</span>
          </div>
        )}
        {marks.slice(0, 6).map((m, i) => (
          <Evidence
            key={i}
            doc={doc}
            mark={m}
            spot={spot}
            change={delta.includes(m) ? (old ? '此处移除' : '此处新增') : ''}
          />
        ))}
        {marks.length > 6 && <small>另有 {marks.length - 6} 个标记，可展开阅读。</small>}
      </section>
    )
  }
  return (
    <>
      <div className="ly-mcmp-tabs ly-mcmp-narrow" role="group" aria-label="选择对照侧">
        <button type="button" aria-pressed={chosen === 'before'} onClick={() => choose('before')}>
          旧稿
        </button>
        <button type="button" aria-pressed={chosen === 'after'} onClick={() => choose('after')}>
          现稿
        </button>
      </div>
      <div className="ly-mcmp-both">
        {field('before')}
        {field('after')}
      </div>
    </>
  )
}

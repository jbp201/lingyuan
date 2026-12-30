import { useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Button } from '../../shared'
import { address } from '../delimited'
import { rawAtom } from '../formula'
import { short } from './model'
import {
  duplicateTails,
  duplicates,
  headings,
  origin,
  type Datum,
  type RecordLine,
  type Review,
} from './review'

type View = '全部' | '重复' | '需核对' | '已排除'
const size = 10
const label = (row: RecordLine) => origin(row).slice(0, 2).join(' · ') + ' · 第 ' + (row.y + 1) + ' 行'
function typeOf(cell?: Datum) {
  if (!cell) return '空'
  if (cell.formula) return '公式原文'
  const atom = rawAtom(cell.raw)
  if (typeof atom === 'number') return cell.format || cell.raw.trim().endsWith('%') ? '百分数' : '数值'
  return typeof atom === 'boolean' ? '布尔值' : '文字'
}

interface Props {
  review: Review
  skip: ReadonlySet<number>
  setSkip: (next: Set<number>) => void
  name: string
  setName: (name: string) => void
}
export default function Preview({ review, skip, setSkip, name, setName }: Props) {
  const { plan, rows } = review
  const [column, key] = useState(-1)
  const [view, select] = useState<View>('全部')
  const [q, find] = useState('')
  const [page, move] = useState(0)
  const [selected, show] = useState<RecordLine>()
  const table = useRef<HTMLDivElement>(null),
    detail = useRef<HTMLDivElement>(null)
  const data = useMemo(() => duplicates(rows, column), [rows, column])
  const repeated = data.repeated
  const flagged = useMemo(() => rows.filter((r) => r.flags.length || data.unknown.has(r.id)), [rows, data])
  const removed = useMemo(() => rows.filter((r) => skip.has(r.id)), [rows, skip])
  const summaries = rows.filter((r) => r.summary && !skip.has(r.id))
  const tails = duplicateTails(data, skip)
  const counts: Record<View, RecordLine[]> = {
    全部: rows,
    重复: repeated,
    需核对: flagged,
    已排除: removed,
  }
  const source = counts[view]
  const query = q.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      !query
        ? source
        : source.filter(
            (r) =>
              label(r).toLowerCase().includes(query) ||
              r.cells.some((v) => v.text.toLowerCase().includes(query)),
          ),
    [source, query],
  )
  const current = Math.max(0, Math.min(page, Math.ceil(filtered.length / size) - 1))
  const first = current * size
  const selectedCells = selected && new Map(selected.cells.map((c) => [c.target, c]))
  const selectedGroup = selected && data.byRow.get(selected.id)
  const sources = new Map(plan.sheets.map((s, i) => [s, i + 1]))
  const shownNames = new Map(
    plan.sheets.map(({ input }) => {
      const same = plan.sheets.some(
        (other) => other.input !== input && other.input.alias.trim() === input.alias.trim(),
      )
      return [input.src.id, same ? input.src.sheet.name : input.alias.trim()]
    }),
  )
  const formulas = review.formulas - removed.reduce((n, row) => n + row.formulas, 0)
  function reset(n = 0) {
    show(undefined)
    move(n)
    table.current?.scrollTo(0, 0)
  }
  function include(row: RecordLine, keep: boolean) {
    const next = new Set(skip)
    if (keep) next.delete(row.id)
    else next.add(row.id)
    setSkip(next)
  }
  function omit(ids: number[]) {
    setSkip(new Set([...skip, ...ids]))
    select('已排除')
    find('')
    reset()
  }
  function inspect(row: RecordLine) {
    show(row)
    requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <>
      <div className="lyss-section">
        <strong>
          保留 {rows.length - skip.size} 行 · {headings(plan).length} 列
        </strong>
        <small>
          共 {rows.length} 行 · 已排除 {skip.size} 行
        </small>
      </div>
      <div className="lyss-name">
        <label className="lyx-field">
          新副本名称
          <input value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="lyx-field">
          查重依据
          <select
            value={column}
            onChange={(e) => {
              key(Number(e.target.value))
              reset()
            }}
          >
            <option value={-1}>整行完全相同</option>
            {plan.fields.map((f, i) => (
              <option key={i} value={i}>
                按「{short(f.name, 64)}」
              </option>
            ))}
          </select>
        </label>
      </div>
      <details className="lyss-counts">
        <summary>
          {plan.sheets.length} 张表 · {plan.trace.length ? '附来源及原行号' : '不附来源列'} · 查看行数
        </summary>
        {plan.sheets.map((s) => {
          const all = rows.filter((r) => r.layout === s)
          return (
            <div key={s.input.src.id}>
              <span>
                {sources.get(s)}　{s.input.alias} · {s.input.src.sheet.name}
              </span>
              <strong>
                保留 {all.filter((r) => !skip.has(r.id)).length} / {all.length}
              </strong>
            </div>
          )
        })}
        <small>
          所选范围跳过 {review.empty} 个空行、{review.hidden} 个隐藏行、{review.ignored}{' '}
          个所留字段全空的行。
        </small>
        {plan.trace.length > 0 && <small>附加列为 {plan.trace.join('、')}。</small>}
      </details>
      {formulas > 0 && (
        <p className="lyss-note" role="status">
          {formulas} 格公式按文字保留，请核对路径等隐私信息。
        </p>
      )}
      <details className="lyss-checkline">
        <summary>
          {data.groups.length
            ? '重复 ' + data.groups.length + ' 组 · ' + repeated.length + ' 行'
            : data.unknown.size
              ? '可比较的记录未见重复'
              : '未发现重复行'}
          {!!data.unknown.size && ' · 另有 ' + data.unknown.size + ' 行无法比较'}
          {column >= 0 && data.groups.some((g) => g.conflict)
            ? ' · ' + data.groups.filter((g) => g.conflict).length + ' 组存在差异'
            : ''}
          {skip.size > 0 && '（含已排除）'}
        </summary>
        <small>
          {column < 0
            ? '按汇入的字段值及类型、百分比格式比较，不计来源与已忽略列。'
            : '按字段内容精确比较，保留前导零与空格。查重列为空、含公式或可能已舍入的长数值时，整行单独核对。'}
          可在「重复」或「需核对」中批量排除。排除行仍参与核对。
        </small>
      </details>
      <div className="lyss-reviewbar">
        <div className="lyss-tabs" role="group" aria-label="明细筛选">
          {(Object.keys(counts) as View[]).map((v) => (
            <button
              key={v}
              aria-pressed={v === view}
              type="button"
              onClick={() => {
                select(v)
                reset()
              }}
            >
              {v} <small>{counts[v].length}</small>
            </button>
          ))}
        </div>
        {(rows.length > size || !!q) && (
          <input
            type="search"
            aria-label="查找汇总记录"
            placeholder="查找来源或内容"
            value={q}
            onChange={(e) => {
              find(e.target.value)
              reset()
            }}
          />
        )}
      </div>
      {!query && view === '重复' && !!tails.length && (
        <div className="lyss-bulk">
          <Button tone="outline" onClick={() => omit(tails)}>
            完全重复只留首行 · 排除 {tails.length} 行
          </Button>
          <small>只比较汇入列，跳过有其他提示的组。</small>
        </div>
      )}
      {!query && view === '需核对' && !!summaries.length && (
        <div className="lyss-bulk">
          <Button tone="outline" onClick={() => omit(summaries.map((r) => r.id))}>
            排除疑似合计和表头 {summaries.length} 行
          </Button>
        </div>
      )}
      {!query && view === '已排除' && !!skip.size && (
        <div className="lyss-bulk">
          <Button
            onClick={() => {
              setSkip(new Set())
              select('全部')
              reset()
            }}
          >
            恢复全部排除行
          </Button>
        </div>
      )}
      {filtered.length ? (
        <>
          <div
            className="lyss-table lyss-records"
            role="region"
            aria-label="汇总预览"
            ref={table}
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>保留 · 来源行</th>
                  {plan.fields.map((f) => (
                    <th key={f.name} title={f.name}>
                      {short(f.name, 34)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.slice(first, first + size).map((row) => {
                  const map = new Map(row.cells.map((c) => [c.target, c]))
                  const group = data.byRow.get(row.id)
                  return (
                    <tr key={row.id} data-skip={skip.has(row.id)}>
                      <th scope="row">
                        <div>
                          <input
                            type="checkbox"
                            checked={!skip.has(row.id)}
                            aria-label={'保留 ' + label(row)}
                            onChange={(e) => include(row, e.target.checked)}
                          />
                          <button
                            type="button"
                            className="lyss-origin"
                            title={'查看 ' + label(row)}
                            aria-label={'查看 ' + label(row)}
                            onClick={() => inspect(row)}
                          >
                            表{sources.get(row.layout)} · 行{row.y + 1}
                          </button>
                        </div>
                        <small>
                          {short(shownNames.get(row.layout.input.src.id) ?? row.layout.input.alias, 11)}
                        </small>
                        {group && (
                          <small className="lyss-issue">
                            {group.conflict ? '有差异' : '重复'} · 第 {group.number} 组
                          </small>
                        )}
                        {data.unknown.has(row.id) && <small className="lyss-issue">查重列待核</small>}
                        {!!row.flags.length && (
                          <small className="lyss-issue">{row.flags.join(' · ')}</small>
                        )}
                      </th>
                      {plan.fields.map((_, i) => {
                        const cell = map.get(i)
                        return (
                          <td key={i} data-diff={group?.different.has(i)} title={cell?.text}>
                            {cell && short(cell.text, 60)}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="lyss-section">
            <small>
              勾选保留。点来源行看原列与完整值。
              {selectedGroup?.conflict && '标色列的内容、类型或格式有差异。'}
            </small>
            {filtered.length > size && (
              <div className="lyss-actions">
                <Button
                  icon={ChevronLeft}
                  label="上一页"
                  disabled={!current}
                  onClick={() => reset(current - 1)}
                />
                <small>
                  {first + 1}–{Math.min(first + size, filtered.length)} / {filtered.length}
                </small>
                <Button
                  icon={ChevronRight}
                  label="下一页"
                  disabled={first + size >= filtered.length}
                  onClick={() => reset(current + 1)}
                />
              </div>
            )}
          </div>
        </>
      ) : (
        <p className="lyx-muted">此范围没有记录。</p>
      )}
      {selected && selectedCells && (
        <div className="lyss-detail" ref={detail}>
          <div className="lyss-section">
            <strong>{label(selected)}</strong>
            <Button icon={X} label="关闭行详情" onClick={() => show(undefined)} />
          </div>
          <label className="lyss-option">
            <input
              type="checkbox"
              checked={!skip.has(selected.id)}
              onChange={(e) => include(selected, e.target.checked)}
            />
            保留这一行
          </label>
          {data.unknown.has(selected.id) && (
            <small>该行的查重列为空、含公式或可能已舍入，未参加按列比对。</small>
          )}
          <dl>
            {plan.fields.map((f, i) => {
              const cell = selectedCells.get(i)
              const sourceColumn = selected.layout.targets.find((c) => c.target === i)
              return (
                <div key={i} data-diff={selectedGroup?.different.has(i)}>
                  <dt>
                    {f.name}
                    <small>
                      {sourceColumn
                        ? address(selected.y, sourceColumn.x) + ' · ' + typeOf(cell)
                        : '原表缺列'}
                    </small>
                  </dt>
                  <dd>{cell?.text ?? '—'}</dd>
                </div>
              )
            })}
          </dl>
        </div>
      )}
    </>
  )
}

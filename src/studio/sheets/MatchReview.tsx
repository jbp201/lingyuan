import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { address } from './delimited'
import {
  decisions,
  selectedWrites,
  statusNames,
  type MatchRow,
  type Report,
  type Status,
} from './match-engine'
import {
  colLabel,
  fieldName,
  sideName,
  sides,
  type Layout,
  type MatchInput,
  type Side,
} from './match-model'
import { reader } from './match-values'
import { rangeName } from './ranges'

type Filter = Status | 'all' | 'attention' | 'pending' | 'skipped' | 'adjusted' | 'tolerance' | 'protected'
const filters: Record<Filter, string> = {
  all: '全部',
  attention: '需复核',
  ...statusNames,
  pending: '拟回填行',
  skipped: '已跳过',
  adjusted: '键写法不同',
  tolerance: '容差内',
  protected: '保护公式',
}
export type ReviewCursor = { filter: Filter; query: string; page: number; focus: string }
type Props = {
  titles: Record<Side, string>
  input: MatchInput
  report: Report
  layout: Layout
  skip: Set<number>
  toggle: (row: number) => void
  locate?: (side: Side, row: number, column: number, cursor?: ReviewCursor) => void
  cursor?: ReviewCursor
}
const showKey = (keys: string[]) => keys.map((value) => (value.trim() ? value : '（空）')).join(' · ')
function caption(row: MatchRow) {
  return [
    row.left ? '主 ' + (row.left.row + 1) + ' 行' : '',
    row.right ? '对照 ' + (row.right.row + 1) + ' 行' : '',
  ]
    .filter(Boolean)
    .join(' / ')
}
function groups(row: MatchRow, skip: Set<number>): Filter[] {
  const tags: Filter[] = ['all', row.status]
  if (row.status !== 'same' && row.status !== 'fill') tags.push('attention')
  if (row.adjusted) tags.push('adjusted')
  if (row.changes.some((c) => c.decision === 'within')) tags.push('tolerance')
  if (row.changes.some((c) => c.decision === 'formula')) tags.push('protected')
  if (row.left && row.changes.some((c) => c.write))
    tags.push(skip.has(row.left.row) ? 'skipped' : 'pending')
  return tags
}
function Pager({
  start,
  count,
  step,
  go,
}: {
  start: number
  count: number
  step: number
  go: (start: number) => void
}) {
  if (count <= step) return null
  return (
    <div className="lym-page">
      <Button icon={ChevronLeft} disabled={!start} onClick={() => go(Math.max(0, start - step))}>
        上一页
      </Button>
      <small>
        {start + 1}–{Math.min(count, start + step)} / {count}
      </small>
      <Button icon={ChevronRight} disabled={start + step >= count} onClick={() => go(start + step)}>
        下一页
      </Button>
    </div>
  )
}
function Value({ text }: { text: string }) {
  return text ? <span className="lym-value">{text}</span> : <small>（空白）</small>
}
function Details({
  input,
  report,
  layout,
  skip,
  toggle,
  locate,
  item,
  select,
  close,
}: Props & {
  item: MatchRow
  select: (row: MatchRow) => void
  close: () => void
}) {
  const [page, move] = useState(0)
  const selected = item.left?.row
  const omitted = selected !== undefined && skip.has(selected)
  const canFill = selected !== undefined && item.changes.some((c) => c.write)
  const read = useMemo(
    () => ({
      left: reader(input.left.book, input.left.index, input.left.widths),
      right: reader(input.right.book, input.right.index, input.right.widths),
    }),
    [input],
  )
  const related = useMemo(
    () => (item.group ? report.rows.filter((r) => r.group === item.group) : []),
    [item.group, report],
  )
  const changed = new Map(item.changes.map((c) => [c.field, c]))
  return (
    <Dialog
      title={statusNames[item.status] + ' · ' + caption(item)}
      onClose={close}
      wide
      footer={
        <>
          {canFill && (
            <Button tone="outline" onClick={() => toggle(selected)}>
              {omitted ? '恢复此行回填' : '跳过此行回填'}
            </Button>
          )}
          <Button tone="primary" onClick={close}>
            返回结果
          </Button>
        </>
      }
    >
      <div className="lym-dialog lym-detail">
        {item.note && <p className="lym-tip">{item.note}</p>}
        {omitted && <p className="lym-tip">这行的回填已全部跳过，副本保留主表原值。</p>}
        <h4>匹配键</h4>
        {input.plan.keys.map((pair, i) => (
          <div key={i} className="lym-split">
            {sides.map((side) => (
              <div key={side}>
                <small>
                  {sideName[side]} · {colLabel(layout[side], pair[side])}
                </small>
                {item[side] ? <Value text={item[side].keys[i]} /> : <small>此条不含该侧记录</small>}
              </div>
            ))}
            {item.normalized && <small>用于匹配　{item.normalized[i]}</small>}
          </div>
        ))}
        {related.length > 0 && (
          <section>
            <h4>同键记录 · 全部暂缓</h4>
            <div className="lym-row">
              {related.slice(page, page + 10).map((r) => (
                <Button key={caption(r)} aria-pressed={r === item} onClick={() => select(r)}>
                  {caption(r)}
                </Button>
              ))}
            </div>
            <Pager start={page} count={related.length} step={10} go={move} />
          </section>
        )}
        {item.left && item.right && input.plan.fields.length > 0 && (
          <section>
            <h4>逐字段核对</h4>
            {input.plan.fields.map((field, n) => {
              const change = changed.get(n)
              const original = field.action === 'append' ? '' : read.left(item.left!.row, field.left).text
              const compared = read.right(item.right!.row, field.right).text
              return (
                <div className="lym-split" key={n}>
                  <div>
                    <small>
                      {field.action === 'append' ? '新列' : '主表'} · {fieldName(field, layout)}
                    </small>
                    <Value text={original} />
                  </div>
                  <div>
                    <small>对照 · {colLabel(layout.right, field.right)}</small>
                    <Value text={compared} />
                  </div>
                  <small data-write={!!change?.write && !omitted}>
                    <b>
                      {change ? (omitted && change.write ? '已跳过' : decisions[change.decision]) : '一致'}
                    </b>
                    {change?.delta !== undefined && ' · 差额 ' + change.delta}
                    {change?.note && ' · ' + change.note}
                  </small>
                </div>
              )
            })}
            <small>差额按对照值减主表值计算。</small>
          </section>
        )}
        {sides.map((side) => {
          const data = item[side]
          if (!data) return null
          const source = input[side],
            sheet = source.book.sheets[source.index]
          const local = locate && input.left.book === source.book
          return (
            <details key={side} open={!item.left || !item.right}>
              <summary>
                {sideName[side]}原行 · {sheet.name} · 第 {data.row + 1} 行
              </summary>
              <small>
                仅展示核对范围内的值。
                {local ? '点地址可回到单元格，保留本轮映射。' : '这是所选数据的只读快照。'}
              </small>
              <div className="lym-origin">
                {layout[side].map((h) => {
                  const col = h.field.column,
                    cell = read[side](data.row, col),
                    name = address(data.row, col)
                  return (
                    <div key={col}>
                      {local ? (
                        <Button
                          icon={ArrowUpRight}
                          label={'定位' + sideName[side] + ' ' + name}
                          onClick={() => locate(side, data.row, col)}
                        >
                          {name}
                        </Button>
                      ) : (
                        <code>{name}</code>
                      )}
                      <small>
                        {h.caption}
                        {cell.formula ? ' · 公式' : ''}
                      </small>
                      <Value text={cell.text} />
                    </div>
                  )
                })}
              </div>
            </details>
          )
        })}
      </div>
    </Dialog>
  )
}

export function MatchReview(props: Props) {
  const { report, skip, input, layout } = props
  const { stats, rows } = report
  const chosen = selectedWrites(report, skip)
  const [filter, choose] = useState<Filter>(props.cursor?.filter ?? 'all')
  const [query, search] = useState(props.cursor?.query ?? '')
  const [page, move] = useState(props.cursor?.page ?? 0)
  const searchBox = useRef<HTMLLabelElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!props.cursor) return
    const id = requestAnimationFrame(() => previous.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(id)
  }, [props.cursor])
  const [entry, select] = useState<MatchRow>()
  const counts = useMemo(() => {
    const map = new Map<Filter, number>()
    for (const row of rows) for (const label of groups(row, skip)) map.set(label, (map.get(label) ?? 0) + 1)
    return map
  }, [rows, skip])
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    const at = /^(主(?:表)?|对照(?:表)?)[#＃]\s*([1-9]\d{0,4})$/.exec(term)
    const visible = rows.filter((row) => {
      if (!groups(row, skip).includes(filter)) return false
      if (!term) return true
      if (at) return row[at[1].startsWith('主') ? 'left' : 'right']?.row === Number(at[2]) - 1
      const values = [
        ...(row.left?.keys ?? []),
        ...(row.right?.keys ?? []),
        ...(row.normalized ?? []),
        caption(row),
      ]
      return (
        values.some((value) => value.toLowerCase().includes(term)) ||
        row.changes.some((c) => c.left.toLowerCase().includes(term) || c.right.toLowerCase().includes(term))
      )
    })
    return filter === 'duplicate' ? visible.sort((a, b) => (a.group ?? 0) - (b.group ?? 0)) : visible
  }, [rows, skip, filter, query])
  const step = 30
  const first = Math.max(0, Math.min(page, Math.floor((filtered.length - 1) / step) * step))
  const names = Object.keys(filters) as Filter[]
  return (
    <>
      <div className="lym-counts">
        <div>
          <small>主表 / 对照</small>
          <b>
            {stats.scanned.left} / {stats.scanned.right}
          </b>
        </div>
        <div>
          <small>一对一匹配</small>
          <b>{stats.pairs} 对</b>
        </div>
        <div>
          <small>重复键</small>
          <b>{stats.duplicateGroups} 组</b>
        </div>
        <div>
          <small>拟回填</small>
          <b>{chosen.cells} 格</b>
        </div>
      </div>
      <details className="lym-note lym-balance">
        <summary>
          核对行数 · 点记录可查原行或跳过回填。
          {chosen.replaced > 0 && '将更新副本中 ' + chosen.replaced + ' 个已有值。'}
          {stats.protected > 0 && '已保护 ' + stats.protected + ' 个公式。'}
          {!!(stats.skipped.left + stats.skipped.right) &&
            '忽略整空行 ' + (stats.skipped.left + stats.skipped.right) + ' 行。'}
          {!input.plan.fields.length && '本轮仅核对名单。'}
        </summary>
        {sides.map((side) => {
          const source = input[side]
          return (
            <p key={side}>
              {sideName[side]} · {props.titles[side]} / {source.book.sheets[source.index].name} ·{' '}
              {rangeName(source.range)}
            </p>
          )
        })}
        <table aria-label="两表行数核对">
          <thead>
            <tr>
              <th scope="col">明细去向</th>
              <th scope="col">主表</th>
              <th scope="col">对照表</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['一对一', stats.pairs, stats.pairs],
              ['只在一侧', stats.counts.left, stats.counts.right],
              ['涉及重复', stats.bySide.left.duplicate, stats.bySide.right.duplicate],
              ['空键', stats.bySide.left.blank, stats.bySide.right.blank],
              ['异常键', stats.bySide.left.invalid, stats.bySide.right.invalid],
              ['明细合计', stats.scanned.left, stats.scanned.right],
              ['另忽略整空行', stats.skipped.left, stats.skipped.right],
            ].map(([name, a, b]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{a}</td>
                <td>{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>
          按原表行数分别核对。键唯一但字段异常的记录仍计入一对一。需复核包含字段差异、单边、重号、空键和异常。
        </small>
      </details>
      <div className="lym-filters">
        {names
          .filter((key) => counts.has(key) || key === filter)
          .map((key) => (
            <button
              type="button"
              aria-pressed={key === filter}
              key={key}
              onClick={() => {
                choose(key)
                move(0)
              }}
            >
              {filters[key]} <b>{counts.get(key) ?? 0}</b>
            </button>
          ))}
      </div>
      <label ref={searchBox} className="lym-search">
        <Search size={15} />
        <input
          value={query}
          aria-label="查找核对记录"
          placeholder="搜编号、差异值或主#15"
          maxLength={120}
          onChange={(e) => {
            search(e.target.value)
            move(0)
          }}
        />
        <small>{filtered.length} 条</small>
      </label>
      <div className="lym-results">
        {!filtered.length && <p>此范围没有匹配的记录。</p>}
        {filtered.slice(first, first + step).map((row) => {
          const key = showKey((row.left ?? row.right)!.keys)
          const change =
            row.changes.find(
              (c) =>
                c.decision ===
                (filter === 'tolerance' ? 'within' : filter === 'protected' ? 'formula' : 'invalid'),
            ) ??
            row.changes.find((c) => c.write) ??
            row.changes.find((c) => c.decision !== 'equivalent') ??
            row.changes[0]
          const skipped = row.left && skip.has(row.left.row)
          const prior = props.cursor?.focus === caption(row)
          return (
            <button
              type="button"
              key={caption(row)}
              className="lym-result"
              onClick={() => select(row)}
              ref={prior ? previous : undefined}
              data-resumed={prior}
            >
              <span data-kind={row.status}>{statusNames[row.status]}</span>
              <span>
                <b>{key}</b>
                <small>
                  {caption(row)}
                  {row.adjusted ? ' · 键写法不同' : ''}
                </small>
              </span>
              <span>
                {row.note ??
                  (change
                    ? fieldName(input.plan.fields[change.field], layout) +
                      ' · ' +
                      (change.left || '空白') +
                      ' → ' +
                      (change.right || '空白')
                    : row.status === 'left'
                      ? '对照表中没有此键'
                      : row.status === 'right'
                        ? '主表中没有此键'
                        : '已匹配')}
                {change && (
                  <small>
                    {skipped ? '回填已跳过' : decisions[change.decision]}
                    {row.changes.length > 1 ? ' · 共 ' + row.changes.length + ' 项' : ''}
                  </small>
                )}
              </span>
              <ChevronRight size={16} />
            </button>
          )
        })}
      </div>
      <Pager
        count={filtered.length}
        start={first}
        step={step}
        go={(n) => {
          move(n)
          searchBox.current?.scrollIntoView({ block: 'start' })
        }}
      />
      <small>
        一对一按对统计。单边、空键和重复关联按原始行分别列出。拟回填、容差内等筛选可以重叠，筛选只影响查看。
      </small>
      {entry && (
        <Details
          {...props}
          item={entry}
          select={select}
          close={() => select(undefined)}
          locate={
            props.locate
              ? (side, row, col) =>
                  props.locate!(side, row, col, { filter, query, page: first, focus: caption(entry) })
              : undefined
          }
        />
      )}
    </>
  )
}

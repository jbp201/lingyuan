import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, FileSearch, ListChecks, Search } from 'lucide-react'
import { Button, Dialog, Tabs } from '../shared'
import { address, columnName } from './delimited'
import { displayCell, rawAtom } from './formula'
import { usePivotColumns } from './usePivotColumns'
import { formattedPercent } from './percent'
import { allPeriods, type Detail, type Skipped } from './pivot-data'
import { caption, operationLabels } from './pivot-fields'
import { cellDetails, type PivotResult } from './pivot'

export type Position = { row: number; col: number }
const numbers = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 14 })
const reasons: Record<Skipped, string> = { blank: '空白', text: '不是数值', error: '公式或数值错误' }
const label = (result: PivotResult, row: number, col: number) =>
  String(rawAtom(result.rows[row]?.[col] ?? '') ?? '')
function valueText(result: PivotResult, row: number, col: number) {
  const value = rawAtom(result.rows[row]?.[col] ?? '')
  if (typeof value !== 'number') return value === null ? '—' : String(value)
  const format = result.percentFormats?.[address(row, col)]
  return format ? (formattedPercent(value, format) ?? String(value)) : numbers.format(value)
}
const rowName = (result: PivotResult, row: number) =>
  result.recipe.rows
    .map((_, col) => label(result, row, col))
    .filter(Boolean)
    .join(' / ')
const periodLabels = (result: PivotResult) =>
  result.slots.filter((slot) => slot.metric === 0).map((slot) => slot.period)
const band = (result: PivotResult, row: number) => result.bands[row - 1]?.type

function Pager({
  page,
  pages,
  move,
  what,
}: {
  page: number
  pages: number
  move: (page: number) => void
  what: string
}) {
  if (pages <= 1) return null
  return (
    <div className="lyx-pv-line lyx-pv-pages">
      <Button icon={ChevronLeft} disabled={!page} label={'上一页' + what} onClick={() => move(page - 1)} />
      <small>
        {page + 1} / {pages} 页
      </small>
      <Button
        icon={ChevronRight}
        disabled={page + 1 >= pages}
        label={'下一页' + what}
        onClick={() => move(page + 1)}
      />
    </div>
  )
}
function NumberCell({
  result,
  row,
  col,
  card,
  inspect,
}: {
  result: PivotResult
  row: number
  col: number
  card?: boolean
  inspect: (position: Position) => void
}) {
  const slot = result.slots[col - result.dimensions]
  const value = valueText(result, row, col)
  const name = result.names[slot.metric]
  return (
    <button
      type="button"
      data-pivot-value={address(row, col)}
      title={[rowName(result, row), slot.period.label, name, value].join(' · ')}
      aria-label={'查看 ' + address(row, col) + ' 明细 · ' + name + ' ' + value}
      onClick={() => inspect({ row, col })}
    >
      {card && <small>{name}</small>}
      <span>{value}</span>
    </button>
  )
}
function Matrix({
  result,
  rows,
  inspect,
}: {
  result: PivotResult
  rows: number[]
  inspect: (position: Position) => void
}) {
  const columns = !!result.recipe.columns
  const periods = periodLabels(result)
  return (
    <table className="lyx-pv-matrix" data-dimensions={result.dimensions} aria-label="透视交叉表">
      <thead>
        <tr>
          {result.recipe.rows.map((field, col) => (
            <th key={field.column} data-fixed={col} data-pinned scope="col" rowSpan={columns ? 2 : 1}>
              {label(result, 0, col)}
            </th>
          ))}
          {columns
            ? periods.map((period, index) => (
                <th
                  key={period.id}
                  data-period={index}
                  data-total={period.id === allPeriods.id}
                  scope="colgroup"
                  colSpan={result.names.length}
                >
                  <span>{period.label}</span>
                </th>
              ))
            : result.names.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
        </tr>
        {columns && (
          <tr>
            {result.slots.map((slot, i) => (
              <th
                key={i}
                data-total={slot.period.id === allPeriods.id}
                title={result.names[slot.metric]}
                scope="col"
              >
                {result.names[slot.metric]}
              </th>
            ))}
          </tr>
        )}
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row} data-band={band(result, row)}>
            {result.recipe.rows.map((_, col) => (
              <th key={col} scope="row" title={label(result, row, col)} data-fixed={col}>
                {label(result, row, col)}
              </th>
            ))}
            {result.slots.map((slot, i) => (
              <td key={i} data-total={columns && slot.period.id === allPeriods.id}>
                <NumberCell result={result} row={row} col={result.dimensions + i} inspect={inspect} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function Cards({
  result,
  rows,
  period,
  inspect,
}: {
  result: PivotResult
  rows: number[]
  period: number
  inspect: (position: Position) => void
}) {
  const start = result.dimensions + period * result.names.length
  return (
    <div className="lyx-pv-cards">
      {rows.map((row) => (
        <article key={row} data-band={band(result, row)}>
          <strong>{rowName(result, row)}</strong>
          <div data-columns={result.names.length === 4 ? 2 : Math.min(3, result.names.length)}>
            {result.names.map((_, i) => (
              <NumberCell key={i} card result={result} row={row} col={start + i} inspect={inspect} />
            ))}
          </div>
        </article>
      ))}
    </div>
  )
}

function Audit({ result, close }: { result: PivotResult; close: () => void }) {
  const { counts, recipe, sourceIndex, book } = result
  const { top, left, right } = recipe.range
  const source = book.sheets[sourceIndex]
  return (
    <Dialog title="核对统计口径" onClose={close} footer={<Button onClick={close}>返回报表</Button>}>
      <div className="lyx-pv-audit">
        <b>
          {source.name} · {address(top, left)}:{address(result.end, right)}
        </b>
        <p>
          表头以下共 {counts.scanned} 行，纳入 {result.details.length} 条。跳过 {counts.blanks} 个空行、
          {counts.summaries} 个合计行、{counts.filtered} 条筛选外记录。
        </p>
        {!!counts.labels && <p>有 {counts.labels} 条记录的分组或分类为空、含错误，已单独标记。</p>}
        {!!counts.periods && (
          <p className="lyx-pv-warning">
            有 {counts.periods}{' '}
            条日期无法归入指定期间，保留在「日期待核对」中。检查年份、日期格式或改用原始分类。
          </p>
        )}
        {!!counts.noYear && (
          <p className="lyx-pv-warning">
            {counts.noYear} 条记录只有月份或季度。同月或同季度会合并。跨年度数据请指定单独年份列。
          </p>
        )}
        {!!counts.carried && <p>{counts.carried} 条明细沿用上一条的行分组。</p>}
        {!!result.zeroDenominators && (
          <p className="lyx-pv-warning">{result.zeroDenominators} 个比率单元格的分母合计为零，已留空。</p>
        )}
        {result.metrics.map((info, i) => {
          const metric = recipe.metrics[i]
          return (
            <section key={i}>
              <b>{result.names[i]}</b>
              <p>
                {operationLabels[metric.op]}
                {metric.field ? ' · ' + columnName(metric.field.column) + ' ' + caption(metric.field) : ''}
                {metric.denominator
                  ? ' ÷ ' + columnName(metric.denominator.column) + ' ' + caption(metric.denominator)
                  : ''}
              </p>
              <small>
                计入 {info.used} 条 · 空白 {info.blank} 条 · 非数值 {info.text} 条 · 错误 {info.error} 条
              </small>
              {!!info.percent && info.percent !== info.used && (
                <p>部分原值为百分比，按实际数值参与计算，请核对显示单位。</p>
              )}
            </section>
          )
        })}
        <p>
          小计和总计都直接汇总底层明细。平均值按有效记录计数，合计之比只累加两列都为数值的配对行。空白和非数值不会自动补零。
        </p>
      </div>
    </Dialog>
  )
}

export function PivotPreview({
  result,
  inspect,
}: {
  result: PivotResult
  inspect: (position: Position) => void
}) {
  const [view, viewAs] = useState<'matrix' | 'cards'>(() =>
    matchMedia('(max-width: 650px)').matches ? 'cards' : 'matrix',
  )
  const [periodKey, choosePeriod] = useState(allPeriods.id)
  const [includeEmpty, showEmpty] = useState(false)
  const [query, search] = useState('')
  const [index, move] = useState(0)
  const [audit, open] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const { counts } = result
  const periods = periodLabels(result)
  const period = Math.max(
    0,
    periods.findIndex((slot) => slot.id === periodKey),
  )
  const cards = view === 'cards'
  const active = periods[period].id
  const periodCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of result.details) counts.set(item.period.id, (counts.get(item.period.id) ?? 0) + 1)
    counts.set(allPeriods.id, result.details.length)
    return counts
  }, [result])
  const absent = useMemo(() => {
    const empty = new Set<number>()
    if (!cards || active === allPeriods.id) return empty
    const groups = new Map<string, Set<string>>()
    for (const item of result.details) {
      if (item.period.id !== active) continue
      const id = item.labels[0].id
      const children = groups.get(id) ?? new Set<string>()
      if (item.labels[1]) children.add(item.labels[1].id)
      groups.set(id, children)
    }
    for (const [index, band] of result.bands.entries()) {
      const [first, second] = band.keys
      if (first && (!groups.has(first.id) || (second && !groups.get(first.id)?.has(second.id))))
        empty.add(index + 1)
    }
    return empty
  }, [cards, active, result])
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const all = result.bands.map((_, i) => i + 1).filter((row) => includeEmpty || !absent.has(row))
    return needle ? all.filter((row) => rowName(result, row).toLowerCase().includes(needle)) : all
  }, [query, result, includeEmpty, absent])
  const size = cards ? 16 : Math.max(12, Math.min(42, Math.floor(1900 / result.slots.length)))
  const pages = Math.ceil(rows.length / size)
  const page = Math.max(0, Math.min(index, pages - 1))
  const visible = rows.slice(page * size, (page + 1) * size)
  usePivotColumns(
    viewport,
    cards || !visible.length ? 0 : result.dimensions,
    result.slots.length,
    result.recipe.columns ? result.names.length : 1,
  )
  const skipped = result.metrics.reduce((n, metric) => n + metric.blank + metric.error + metric.text, 0)
  const attention =
    !!(counts.periods + counts.noYear + counts.labels + skipped + result.zeroDenominators) ||
    result.metrics.some((info) => info.percent > 0 && info.percent !== info.used)
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0
  }, [page, query, view, active])
  function selectPeriod(key: string) {
    choosePeriod(key)
    move(0)
  }
  function jumpPeriod(index: number) {
    const pane = viewport.current
    if (!pane) return
    const first = pane.querySelector<HTMLElement>('[data-period="0"]')
    const destination = pane.querySelector<HTMLElement>('[data-period="' + index + '"]')
    if (first && destination) pane.scrollLeft = destination.offsetLeft - first.offsetLeft
    if (periods[index]) choosePeriod(periods[index].id)
  }
  return (
    <div className="lyx-pv-preview">
      <div className="lyx-pv-summary">
        <div>
          <strong>{result.details.length.toLocaleString('zh-CN')} 条明细</strong>
          <small>
            {result.rows.length} 行 × {result.rows[0].length} 列
          </small>
        </div>
        <Button
          icon={ListChecks}
          tone={attention ? 'outline' : 'plain'}
          className={attention ? 'lyx-pv-alert' : ''}
          onClick={() => open(true)}
        >
          核对口径
        </Button>
      </div>
      <div className="lyx-pv-line lyx-pv-display">
        <Tabs
          label="预览方式"
          value={view}
          options={[
            ['matrix', '交叉表'],
            ['cards', result.recipe.columns ? '按期查看' : '分组卡片'],
          ]}
          onChange={(choice) => {
            viewAs(choice)
            move(0)
          }}
        />
        {!cards && periods.length > 1 && (
          <select
            className="lyx-pv-jump"
            aria-label="跳到列分类"
            value=""
            onChange={(event) => {
              if (event.currentTarget.value) jumpPeriod(Number(event.currentTarget.value))
            }}
          >
            <option value="">跳到列分类…</option>
            {periods.map((item, i) => (
              <option key={item.id} value={i}>
                {item.label}
              </option>
            ))}
          </select>
        )}
        {result.bands.length > 10 && (
          <label className="lyx-pv-search">
            <Search size={14} />
            <input
              aria-label="查找预览分组"
              placeholder="查找分组"
              value={query}
              onChange={(event) => {
                search(event.currentTarget.value)
                move(0)
              }}
            />
          </label>
        )}
      </div>
      {query.trim() && <small>查找仅影响预览，生成和导出仍包含全部分组。</small>}
      {cards && !!result.recipe.columns && (
        <div className="lyx-pv-line lyx-pv-period">
          <Button
            icon={ChevronLeft}
            label="上一列分类"
            disabled={!period}
            onClick={() => selectPeriod(periods[period - 1].id)}
          />
          <select
            aria-label="预览期间"
            value={periods[period].id}
            onChange={(e) => selectPeriod(e.currentTarget.value)}
          >
            {periods.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} · {periodCounts.get(item.id)} 条
              </option>
            ))}
          </select>
          <Button
            icon={ChevronRight}
            label="下一列分类"
            disabled={period === periods.length - 1}
            onClick={() => selectPeriod(periods[period + 1].id)}
          />
          {!!absent.size && (
            <Button
              aria-pressed={includeEmpty}
              label="显示无明细分组"
              title="只影响当前期间的预览"
              onClick={() => {
                showEmpty(!includeEmpty)
                move(0)
              }}
            >
              {includeEmpty ? '隐藏空组' : '显示空组'}
            </Button>
          )}
        </div>
      )}
      <div className="lyx-pv-viewport" ref={viewport}>
        {!visible.length ? (
          <p className="lyx-pv-empty">未找到对应分组。</p>
        ) : cards ? (
          <Cards result={result} rows={visible} period={period} inspect={inspect} />
        ) : (
          <Matrix result={result} rows={visible} inspect={inspect} />
        )}
      </div>
      <div className="lyx-pv-bottom">
        <small>
          点数值查看明细。{counts.summaries ? '已排除 ' + counts.summaries + ' 行合计。' : ''}
          {counts.periods
            ? counts.periods + ' 条日期待核对。'
            : counts.noYear
              ? counts.noYear + ' 条未注明年份。'
              : skipped
                ? skipped + ' 个指标值未计入。'
                : result.zeroDenominators
                  ? '有分母合计为零的单元格。'
                  : attention
                    ? '请核对统计口径。'
                    : ''}
        </small>
        <Pager page={page} pages={pages} move={move} what="预览" />
      </div>
      {audit && <Audit result={result} close={() => open(false)} />}
    </div>
  )
}

export function PivotDetails({
  result,
  position,
  close,
  locate,
  pending,
}: {
  result: PivotResult
  position: Position
  close: () => void
  locate: (sheet: number, row: number, col: number) => void
  pending: boolean
}) {
  const { row, col } = position
  const records = useMemo(() => cellDetails(result, row, col), [result, row, col])
  const slot = result.slots[col - result.dimensions]
  const accepted = useMemo(
    () => (slot ? records.filter((detail) => typeof detail.values[slot.metric] !== 'string') : []),
    [records, slot],
  )
  const [include, view] = useState(!accepted.length)
  const [query, search] = useState('')
  const [index, move] = useState(0)
  const sheet = result.book.sheets[result.sourceIndex]
  if (!slot || !result.bands[row - 1]) return null
  const metric = result.recipe.metrics[slot.metric]
  const target = metric.field?.column ?? result.recipe.rows[0].column
  const summary = (detail: Detail) =>
    [...detail.labels.map((label) => label.label), detail.originalPeriod].filter(Boolean).join(' · ')
  const detailValue = (detail: Detail) => {
    const value = detail.values[slot.metric]
    if (typeof value === 'string') {
      const raw = [metric.field, metric.denominator].flatMap((field) =>
        field ? [sheet.rows[detail.row]?.[field.column]?.trim() || '空白'] : [],
      )
      return reasons[value] + '，未计入 · ' + raw.join(' / ').slice(0, 120)
    }
    if (typeof value === 'object')
      return (
        displayCell(sheet, detail.row, target, value.value) +
        ' ÷ ' +
        displayCell(sheet, detail.row, metric.denominator!.column, value.target)
      )
    if (metric.op === 'rows') return '计入 1 条'
    return displayCell(sheet, detail.row, target, value)
  }
  const needle = query.trim().toLowerCase()
  const values = include ? records : accepted
  const filtered = needle
    ? values.filter((detail) =>
        (String(detail.row + 1) + ' ' + summary(detail) + ' ' + detailValue(detail))
          .toLowerCase()
          .includes(needle),
      )
    : values
  const size = 36,
    pages = Math.ceil(filtered.length / size),
    page = Math.max(0, Math.min(index, pages - 1))
  return (
    <Dialog
      title="来源明细"
      onClose={close}
      wide
      footer={
        <>
          <Pager page={page} pages={pages} move={move} what="明细" />
          <Button onClick={close}>返回</Button>
        </>
      }
    >
      <div className="lyx-pv-detail">
        <header>
          <div>
            <small>
              {rowName(result, row)} · {slot.period.label}
            </small>
            <strong>
              {result.names[slot.metric]}　{valueText(result, row, col)}
            </strong>
          </div>
          <small>
            {sheet.name} · 计入 {accepted.length} / {records.length} 条
          </small>
        </header>
        {metric.op === 'ratio' && accepted.length > 0 && !result.rows[row][col] && (
          <p className="lyx-pv-warning">这些明细的分母合计为零，本项留空。</p>
        )}
        {accepted.length !== records.length && (
          <label className="lyx-pv-option">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => {
                view(e.currentTarget.checked)
                move(0)
              }}
            />
            同时显示未计入的 {records.length - accepted.length} 条
          </label>
        )}
        {records.length > 8 && (
          <label className="lyx-pv-search">
            <Search size={15} />
            <input
              aria-label="查找来源明细"
              placeholder="按行号、分组或数值查找"
              value={query}
              onChange={(e) => {
                search(e.currentTarget.value)
                move(0)
              }}
            />
          </label>
        )}
        {pending && <small>定位后可从明细表上方返回预览。本次设置暂留到切换工作表或离开作品。</small>}
        <div className="lyx-pv-detail-list" key={page + query}>
          {!filtered.length && (
            <p className="lyx-pv-empty">
              <FileSearch size={19} />
              没有对应的明细。
            </p>
          )}
          {filtered.slice(page * size, (page + 1) * size).map((item) => (
            <button
              type="button"
              key={item.row}
              aria-label={'定位来源第 ' + (item.row + 1) + ' 行'}
              onClick={() => locate(result.sourceIndex, item.row, target)}
            >
              <small>第 {item.row + 1} 行</small>
              <span>
                {summary(item)}
                {item.carried ? '（沿用分组）' : ''}
              </span>
              <b>{detailValue(item)}</b>
              <ArrowUpRight size={15} />
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  )
}

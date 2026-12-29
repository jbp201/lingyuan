import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Check, ChevronLeft, ChevronRight, Filter, Plus, RotateCcw, Search, X } from 'lucide-react'
import { errorText, type Workbook } from '../model'
import { Button, Dialog, Tabs } from '../shared'
import { filterValues } from './pivot-data'
import {
  caption,
  groupingFor,
  metricTitle,
  operationLabels,
  periodLabels,
  type Header,
} from './pivot-fields'
import {
  maxFilters,
  maxMetrics,
  operations,
  periods,
  type Operation,
  type Period,
  type PivotAxis,
  type PivotField,
  type PivotFilter,
  type PivotMetric,
  type PivotRecipe,
} from './pivot-model'
import { rawAtom } from './formula'

type Settings = {
  book: Workbook
  index: number
  recipe: PivotRecipe
  headers: Header[]
  update: (recipe: PivotRecipe) => void
}
type Props = Settings & {
  sourceName?: string
  choose: (index: number) => void
  reset: () => void
  reuse: (index: number) => void
  library: () => void
  range: string
  editRange: (value: string) => void
  applyRange: (full: boolean) => void
  pending: boolean
}

function Field({
  label,
  value,
  headers,
  empty,
  change,
}: {
  label: string
  value?: PivotField
  headers: Header[]
  empty?: string
  change: (field: PivotField | undefined) => void
}) {
  const missing = !!value && value.column < 0
  return (
    <select
      aria-label={label}
      data-missing={missing}
      value={value?.column ?? ''}
      onChange={(event) =>
        change(headers.find((h) => String(h.field.column) === event.currentTarget.value)?.field)
      }
    >
      {empty && <option value="">{empty}</option>}
      {missing && (
        <option value={-1} disabled>
          需匹配 · {caption(value)}
        </option>
      )}
      {headers.map((item) => (
        <option key={item.field.column} value={item.field.column}>
          {item.label}
        </option>
      ))}
    </select>
  )
}
function Grouping({
  value,
  change,
  label,
}: {
  value: Period
  change: (period: Period) => void
  label: string
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => change(event.target.value as Period)}>
      {periods.map((p) => (
        <option key={p} value={p}>
          {periodLabels[p]}
        </option>
      ))}
    </select>
  )
}

const pageSize = 60
function FilterPicker({
  book,
  index,
  recipe,
  headers,
  item,
  close,
  save,
}: Settings & {
  item?: PivotFilter
  close: () => void
  save: (item: PivotFilter) => void
}) {
  const [axis, change] = useState<PivotAxis>(() => {
    if (item) return item
    const field =
      headers.find((h) => !recipe.filters.some((f) => f.field.column === h.field.column))?.field ??
      headers[0].field
    return field.column === recipe.columns?.field.column ? recipe.columns : { field, period: 'value' }
  })
  const [mode, setMode] = useState<PivotFilter['mode']>(item?.mode ?? 'include')
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const [selected, pick] = useState(() => new Set(item?.keys))
  const [values, show] = useState<ReturnType<typeof filterValues>>()
  const [problem, warn] = useState('')
  useEffect(() => {
    show(undefined)
    warn('')
    const timer = setTimeout(() => {
      try {
        show(filterValues(book, index, recipe, axis))
      } catch (error) {
        warn(errorText(error))
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [book, index, recipe, axis])
  const available = useMemo(() => new Set(values?.map((value) => value.id)), [values])
  const missing = values ? [...selected].filter((key) => !available.has(key)).length : 0
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase()
    return values?.filter((row) => row.label.toLowerCase().includes(term)) ?? []
  }, [query, values])
  const pages = Math.ceil(matches.length / pageSize)
  const all = !!matches.length && matches.every((item) => selected.has(item.id))
  function reset(value: PivotAxis) {
    change(value)
    show(undefined)
    pick(new Set())
    search('')
    move(0)
  }
  function toggle(keys: string[], remove: boolean) {
    const copy = new Set(selected)
    for (const key of keys) {
      if (remove) copy.delete(key)
      else copy.add(key)
    }
    pick(copy)
  }
  return (
    <Dialog
      title="筛选明细"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button
            tone="primary"
            icon={Check}
            disabled={!values || !selected.size || axis.field.column < 0}
            onClick={() => {
              save({ ...axis, mode, keys: [...selected] })
              close()
            }}
          >
            应用筛选
          </Button>
        </>
      }
    >
      <div className="lyx-pv-filter">
        <div className="lyx-pv-field-pair">
          <Field
            label="筛选字段"
            value={axis.field}
            headers={headers}
            change={(field) => {
              if (field)
                reset(
                  field.column === recipe.columns?.field.column
                    ? recipe.columns
                    : { field, period: 'value' },
                )
            }}
          />
          <Grouping
            label="筛选分组方式"
            value={axis.period}
            change={(period) => reset(groupingFor(axis.field, headers, period))}
          />
        </div>
        {axis.period !== 'value' && (
          <label className="lyx-pv-field">
            <span>年份</span>
            <Field
              label="筛选年份列"
              value={axis.yearField}
              headers={headers.filter((h) => h.field.column !== axis.field.column)}
              empty="使用本字段中的年份"
              change={(yearField) => reset({ ...axis, yearField })}
            />
          </label>
        )}
        <Tabs
          value={mode}
          label="筛选方式"
          onChange={setMode}
          options={[
            ['include', '只保留所选'],
            ['exclude', '排除所选'],
          ]}
        />
        <label className="lyx-pv-search">
          <Search size={15} />
          <input
            aria-label="查找筛选值"
            value={query}
            maxLength={160}
            placeholder="搜索分类"
            onChange={(event) => {
              search(event.currentTarget.value)
              move(0)
            }}
          />
        </label>
        <div className="lyx-pv-line">
          <Button
            disabled={!matches.length}
            onClick={() =>
              toggle(
                matches.map((value) => value.id),
                all,
              )
            }
          >
            {all ? '取消匹配项' : '选择匹配项'} · {matches.length}
          </Button>
          <Button onClick={() => pick(new Set())} disabled={!selected.size}>
            清空
          </Button>
          <small>已选 {selected.size}</small>
        </div>
        {!!missing && (
          <p className="lyx-pv-warning">
            有 {missing} 个已选值在当前范围内没有对应记录。
            <button
              type="button"
              onClick={() => pick(new Set([...selected].filter((key) => available.has(key))))}
            >
              移除失效项
            </button>
          </p>
        )}
        <div className="lyx-pv-values" key={page + query}>
          {problem ? (
            <p className="lyx-error" role="alert">
              {problem}
            </p>
          ) : !values ? (
            <p role="status">正在读取分类…</p>
          ) : !matches.length ? (
            <p>未找到匹配的分类。</p>
          ) : (
            matches.slice(page * pageSize, (page + 1) * pageSize).map((value) => (
              <label key={value.id}>
                <input
                  type="checkbox"
                  checked={selected.has(value.id)}
                  onChange={(event) => toggle([value.id], !event.currentTarget.checked)}
                />
                <span>{value.label}</span>
                <small>{value.count} 条</small>
              </label>
            ))
          )}
        </div>
        {pages > 1 && (
          <div className="lyx-pv-line lyx-pv-pages">
            <Button icon={ChevronLeft} label="上一页分类" disabled={!page} onClick={() => move(page - 1)} />
            <small>
              第 {page + 1} / {pages} 页
            </small>
            <Button
              icon={ChevronRight}
              label="下一页分类"
              disabled={page + 1 >= pages}
              onClick={() => move(page + 1)}
            />
          </div>
        )}
      </div>
    </Dialog>
  )
}

function Metrics({ book, index, recipe, headers, update }: Settings) {
  const list = recipe.metrics
  const section = useRef<HTMLElement>(null)
  const added = useRef(false)
  useEffect(() => {
    if (added.current) {
      section.current
        ?.querySelectorAll('.lyx-pv-metric')
        [list.length - 1]?.scrollIntoView({ block: 'center' })
      added.current = false
    }
  }, [list.length])
  const candidates = headers.filter(
    (h) =>
      !recipe.rows.some((field) => field.column === h.field.column) &&
      recipe.columns?.yearField?.column !== h.field.column &&
      recipe.columns?.field.column !== h.field.column,
  )
  const fallback = candidates[0]?.field ?? headers[0].field
  function replace(i: number, metric: PivotMetric) {
    update({ ...recipe, metrics: list.map((current, j) => (i === j ? metric : current)) })
  }
  function add() {
    const available = candidates.filter((h) => !list.some((m) => m.field?.column === h.field.column))
    const values = book.sheets[index].rows.slice(recipe.range.top + 1, recipe.range.top + 61)
    const field = available.find((h) =>
      values.some((row) => {
        const raw = row[h.field.column] ?? ''
        return typeof rawAtom(raw) === 'number' || raw.startsWith('=')
      }),
    )?.field
    const metric: PivotMetric = field
      ? { op: 'sum', field, label: '', format: 'auto' }
      : !list.some((item) => item.op === 'rows')
        ? { op: 'rows', label: '', format: 'number' }
        : { op: 'average', field: fallback, label: '', format: 'auto' }
    added.current = true
    update({ ...recipe, metrics: [...list, metric] })
  }
  function operation(i: number, next: Operation) {
    const old = list[i]
    if (next === 'rows') {
      replace(i, { op: 'rows', label: '', format: 'number' })
      return
    }
    const field = old.field ?? fallback
    const denominator =
      next === 'ratio'
        ? (candidates.find((h) => h.field.column !== field.column)?.field ?? headers[0].field)
        : undefined
    replace(i, { op: next, field, denominator, label: '', format: next === 'ratio' ? 'percent' : 'auto' })
  }
  return (
    <section ref={section} data-pv-group="指标">
      <header>
        <b>汇总指标</b>
        <small>
          {list.length} / {maxMetrics}
        </small>
        <Button icon={Plus} label="添加指标" disabled={list.length >= maxMetrics} onClick={add}>
          添加
        </Button>
      </header>
      {list.map((metric, i) => {
        const id = i + 1
        return (
          <div className="lyx-pv-metric" key={i}>
            <div className="lyx-pv-line">
              <strong>{id}</strong>
              <select
                aria-label={'指标 ' + id + ' 统计方式'}
                value={metric.op}
                onChange={(e) => operation(i, e.currentTarget.value as Operation)}
              >
                {operations.map((op) => (
                  <option key={op} value={op}>
                    {operationLabels[op]}
                  </option>
                ))}
              </select>
              {i > 0 && (
                <Button
                  label={'上移指标 ' + id}
                  icon={ArrowUp}
                  onClick={() => {
                    const order = list.slice()
                    order.splice(i - 1, 0, ...order.splice(i, 1))
                    update({ ...recipe, metrics: order })
                  }}
                />
              )}
              <Button
                icon={X}
                label={'删除指标 ' + id}
                disabled={list.length === 1}
                onClick={() => update({ ...recipe, metrics: list.filter((_, j) => i !== j) })}
              />
            </div>
            {metric.field && (
              <label className="lyx-pv-field">
                <span>{metric.op === 'ratio' ? '分子' : '数值'}</span>
                <Field
                  label={'指标 ' + id + ' 数值字段'}
                  value={metric.field}
                  headers={headers}
                  change={(field) => {
                    if (field)
                      replace(i, {
                        ...metric,
                        field,
                        label: metric.field && metric.label === caption(metric.field) ? '' : metric.label,
                      })
                  }}
                />
              </label>
            )}
            {metric.op === 'ratio' && (
              <label className="lyx-pv-field">
                <span>分母</span>
                <Field
                  label={'指标 ' + id + ' 分母字段'}
                  value={metric.denominator}
                  headers={headers}
                  change={(denominator) => {
                    if (denominator) replace(i, { ...metric, denominator })
                  }}
                />
              </label>
            )}
            <details>
              <summary title={metricTitle(metric)}>显示名与格式 · {metricTitle(metric)}</summary>
              <input
                aria-label={'指标 ' + id + ' 显示名'}
                placeholder={metricTitle({ ...metric, label: '' })}
                value={metric.label}
                maxLength={80}
                onChange={(event) => replace(i, { ...metric, label: event.currentTarget.value })}
              />
              {metric.op !== 'rows' && metric.op !== 'count' && (
                <select
                  aria-label={'指标 ' + id + ' 格式'}
                  value={metric.format}
                  onChange={(event) =>
                    replace(i, { ...metric, format: event.currentTarget.value as PivotMetric['format'] })
                  }
                >
                  <option value="auto">跟随数值</option>
                  <option value="number">普通数值</option>
                  <option value="percent">百分比</option>
                </select>
              )}
            </details>
          </div>
        )
      })}
      {list.some((metric) => metric.op === 'ratio') && (
        <p className="lyx-muted">合计之比只使用同一行中两列都为数值的记录。分母合计为零时留空。</p>
      )}
    </section>
  )
}

export function PivotFields(props: Props) {
  const { book, index, recipe, headers, update } = props
  const [filter, configure] = useState<number>()
  const panel = useRef<HTMLDivElement>(null)
  const copies = book.sheets.flatMap((item, i) => (item.pivot ? [{ name: item.name, index: i }] : []))
  const sources = book.sheets.flatMap((item, i) => (!item.pivot ? [{ name: item.name, index: i }] : []))
  const check = (
    key: 'extend' | 'rowTotals' | 'groupTotals' | 'columnTotals' | 'excludeSummaries' | 'carryLabels',
    label: string,
  ) => (
    <label className="lyx-pv-option">
      <input
        type="checkbox"
        checked={recipe[key]}
        onChange={(event) => update({ ...recipe, [key]: event.currentTarget.checked })}
      />
      {label}
    </label>
  )
  return (
    <div className="lyx-pv-controls" ref={panel}>
      {index >= 0 && (
        <nav aria-label="跳到报表设置">
          {['来源', '行列', '指标', '筛选', '合计'].map((name) => (
            <button
              key={name}
              type="button"
              aria-label={'跳到' + name + '设置'}
              onClick={(event) => {
                const target = panel.current?.querySelector<HTMLElement>('[data-pv-group="' + name + '"]')
                target?.scrollIntoView({ block: 'start' })
                if (event.detail === 0)
                  target?.querySelector<HTMLElement>('select,input,button')?.focus({ preventScroll: true })
              }}
            >
              {name}
            </button>
          ))}
        </nav>
      )}
      <section data-pv-group="来源">
        <header>
          <b>明细来源</b>
          <Button icon={RotateCcw} label="按表头重新推荐" disabled={index < 0} onClick={props.reset}>
            重新推荐
          </Button>
        </header>
        <select
          value={index}
          aria-label="明细工作表"
          onChange={(event) => props.choose(Number(event.currentTarget.value))}
        >
          {index < 0 && (
            <option disabled value={-1}>
              已移除 · {props.sourceName}
            </option>
          )}
          {sources.map((item) => (
            <option value={item.index} key={item.index}>
              {item.name}
            </option>
          ))}
        </select>
        {index < 0 ? (
          <p className="lyx-pv-warning">
            {sources.length ? '原表已移除，请重新选择来源，再核对列名。' : '请先添加一张普通明细表。'}
          </p>
        ) : (
          <>
            <div className="lyx-pv-line">
              <input
                aria-label="明细区域"
                spellCheck={false}
                value={props.range}
                maxLength={32}
                onChange={(e) => props.editRange(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    props.applyRange(false)
                  }
                }}
              />
              <Button disabled={!props.pending} tone="soft" onClick={() => props.applyRange(false)}>
                应用范围
              </Button>
              <Button onClick={() => props.applyRange(true)}>整表</Button>
            </div>
            {check('extend', '自动纳入表头下的新增行')}
            <small>范围首行是表头。自动扩展时一直读取到表尾。</small>
            {!!copies.length && (
              <select
                aria-label="复用报表设置"
                disabled={props.pending}
                value=""
                onChange={(event) => {
                  if (event.currentTarget.value) props.reuse(Number(event.currentTarget.value))
                }}
              >
                <option value="">复用工作簿中的报表设置…</option>
                {copies.map((item) => (
                  <option key={item.index} value={item.index}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
            <Button tone="outline" disabled={props.pending} onClick={props.library}>
              从其他工作簿复用
            </Button>
          </>
        )}
      </section>
      {index >= 0 && headers.length > 0 && (
        <>
          <section data-pv-group="行列">
            <header>
              <b>行与列</b>
            </header>
            <label className="lyx-pv-field">
              <span>主行</span>
              <Field
                label="主行字段"
                value={recipe.rows[0]}
                headers={headers}
                change={(field) => {
                  if (field) update({ ...recipe, rows: [field, ...recipe.rows.slice(1)] })
                }}
              />
            </label>
            <label className="lyx-pv-field">
              <span>次行</span>
              <Field
                label="次行字段"
                empty="不分第二层"
                value={recipe.rows[1]}
                headers={headers}
                change={(field) =>
                  update({
                    ...recipe,
                    rows: field ? [recipe.rows[0], field] : [recipe.rows[0]],
                    groupTotals: !!field && (!recipe.rows[1] || recipe.groupTotals),
                  })
                }
              />
            </label>
            <label className="lyx-pv-field">
              <span>列</span>
              <Field
                label="列字段"
                empty="不按列拆分"
                headers={headers}
                value={recipe.columns?.field}
                change={(field) =>
                  update({ ...recipe, columns: field ? groupingFor(field, headers) : undefined })
                }
              />
            </label>
            {recipe.columns && (
              <label className="lyx-pv-field">
                <span>分组</span>
                <Grouping
                  label="列分组方式"
                  value={recipe.columns.period}
                  change={(period) =>
                    update({ ...recipe, columns: groupingFor(recipe.columns!.field, headers, period) })
                  }
                />
              </label>
            )}
            {recipe.columns && recipe.columns.period !== 'value' && (
              <label className="lyx-pv-field">
                <span>年份</span>
                <Field
                  label="单独年份列"
                  value={recipe.columns.yearField}
                  headers={headers.filter((h) => h.field.column !== recipe.columns!.field.column)}
                  empty="使用本字段中的年份"
                  change={(yearField) => update({ ...recipe, columns: { ...recipe.columns!, yearField } })}
                />
              </label>
            )}
            {recipe.columns?.period && recipe.columns.period !== 'value' && (
              <small>支持 2026-01、2026/1/6、2026年1月等日期。跨年分开归组。</small>
            )}
          </section>
          <Metrics {...props} />
          <section data-pv-group="筛选">
            <header>
              <b>筛选明细</b>
              <Button
                icon={Filter}
                label="添加筛选"
                disabled={recipe.filters.length >= maxFilters}
                onClick={() => configure(recipe.filters.length)}
              >
                添加
              </Button>
            </header>
            {recipe.filters.length ? (
              recipe.filters.map((item, i) => (
                <div className="lyx-pv-line" key={i}>
                  <button type="button" className="lyx-pv-chip" onClick={() => configure(i)}>
                    {caption(item.field)} ·{' '}
                    {item.period !== 'value' ? periodLabels[item.period] + ' · ' : ''}
                    {item.mode === 'include' ? '保留' : '排除'} {item.keys.length} 项
                  </button>
                  <Button
                    icon={X}
                    label={'移除筛选 ' + (i + 1)}
                    onClick={() => update({ ...recipe, filters: recipe.filters.filter((_, j) => i !== j) })}
                  />
                </div>
              ))
            ) : (
              <small>可按期间、单位或其他字段保留或排除记录。</small>
            )}
            {check('excludeSummaries', '排除标为合计、小计、总计的行')}
            {check('carryLabels', '空白行标签沿用上方分组')}
            {recipe.carryLabels && <small>用于合并过的分组列。遇到空行、合计行或主分组变化时重置。</small>}
          </section>
          <section data-pv-group="合计">
            <header>
              <b>顺序与合计</b>
            </header>
            <select
              aria-label="行顺序"
              value={recipe.order}
              onChange={(event) =>
                update({ ...recipe, order: event.currentTarget.value as PivotRecipe['order'] })
              }
            >
              <option value="label">按分组名称</option>
              <option value="source">按明细出现顺序</option>
              <option value="descending">第一指标合计从高到低</option>
              <option value="ascending">第一指标合计从低到高</option>
            </select>
            {recipe.rows.length > 1 && check('groupTotals', '显示主行分组小计')}
            {recipe.columns && check('rowTotals', '显示右侧合计')}
            {check('columnTotals', '显示底部总计')}
          </section>
          {filter !== undefined && (
            <FilterPicker
              {...props}
              item={recipe.filters[filter]}
              close={() => configure(undefined)}
              save={(item) => {
                const next = recipe.filters.slice()
                next[filter] = item
                update({ ...recipe, filters: next })
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

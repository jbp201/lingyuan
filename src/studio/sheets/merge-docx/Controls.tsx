import { useMemo, useState } from 'react'
import { ChevronRight, SlidersHorizontal } from 'lucide-react'
import { Button } from '../../shared'
import type { Worksheet } from '../../model'
import type { Calculate } from '../analysis'
import { address } from '../delimited'
import { formats, readCell, type Binding, type Format } from './format'
import { suggestion, type Entry, type Plan, type Column, type List } from './roster'

const caption = (col: Column) => col.letter + ' · ' + (col.title || '无列名')
const guidance: Partial<Record<Format, string>> = {
  literal: '保留原字符和前导零。公式取计算结果。',
  digits: '只补足较短的数字串，不截断。无法找回源表已丢失的位数。',
  date: '按年、月、日识别，不含时间。数字按 Excel 1900 日期或八位年月日处理。',
  cnDate: '按年月日显示，不含时间。数字按 Excel 1900 日期或八位年月日处理。',
  time: '同日期规则，缺少时间按 00:00:00 处理。',
  ratio: '把 0.925 写成 92.5%。已有百分号的值不重复换算。',
  points: '把 92.5 写成 92.5%。已有百分号的值不重复换算。',
}
const options = (n: number, start = 0) =>
  Array.from({ length: n }, (_, i) => (
    <option key={i} value={start + i}>
      {start + i}
    </option>
  ))
function FormatOptions({
  field,
  onChange,
}: {
  field: Binding
  onChange: (patch: Partial<Binding>) => void
}) {
  return (
    <div className="wm-format">
      <label>
        输出格式
        <select
          aria-label={field.key + '的输出格式'}
          value={field.format}
          onChange={(e) => onChange({ format: e.target.value as Format })}
        >
          {Object.entries(formats).map(([value, title]) => (
            <option key={value} value={value}>
              {title}
            </option>
          ))}
        </select>
      </label>
      {field.format === 'digits' && (
        <label>
          补足位数
          <select
            aria-label={field.key + '的补足位数'}
            value={field.digits}
            onChange={(e) => onChange({ digits: +e.target.value })}
          >
            {options(32, 1)}
          </select>
        </label>
      )}
      {(field.format === 'ratio' || field.format === 'points') && (
        <label>
          小数位
          <select
            aria-label={field.key + '的小数位'}
            value={field.places}
            onChange={(e) => onChange({ places: +e.target.value })}
          >
            <option value={-1}>自动</option>
            {options(7)}
          </select>
        </label>
      )}
      {guidance[field.format] && <p>{guidance[field.format]}</p>}
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={field.optional}
          onChange={(e) => onChange({ optional: e.target.checked })}
        />
        允许「{field.key}」留空
      </label>
    </div>
  )
}
type MappingProps = {
  plan: Plan
  sheet: Worksheet
  evaluate: Calculate
  entry?: Entry
  change: (plan: Plan) => void
}
export function Mapping({ plan, sheet, evaluate, entry, change }: MappingProps) {
  const { columns, bindings } = plan
  const hints = bindings.map((b) => (b.column === -1 ? suggestion(b.key, columns) : -1))
  const suggestions = hints.filter((i) => i >= 0).length
  const [editing, edit] = useState('')
  const used = bindings.map((b) => b.column).filter((i) => i >= 0)
  const choices = columns.map((col) => (
    <option key={col.index} value={col.index}>
      {caption(col)}
    </option>
  ))
  function update(index: number, patch: Partial<Binding>) {
    change({ ...plan, bindings: bindings.map((b, i) => (i === index ? { ...b, ...patch } : b)) })
  }
  return (
    <div className="wm-mapping">
      {suggestions > 0 && (
        <div className="wm-hint">
          <span>近似列名，请核对</span>
          <Button
            tone="outline"
            onClick={() =>
              change({
                ...plan,
                bindings: bindings.map((b, i) => (hints[i] >= 0 ? { ...b, column: hints[i] } : b)),
              })
            }
          >
            采用 {suggestions} 项建议
          </Button>
        </div>
      )}
      {bindings.map((b, i) => {
        const hint = columns.find((c) => c.index === hints[i])
        const cell = entry && b.column >= 0 ? readCell(sheet, evaluate, entry.row, b) : undefined
        const shared = b.column >= 0 && used.indexOf(b.column) !== used.lastIndexOf(b.column)
        const expanded = editing === b.key
        return (
          <div className="wm-pair" key={b.key}>
            <div className="wm-link">
              <span title={'{{' + b.key + '}}'}>{b.key}</span>
              <select
                aria-label={b.key + '对应列'}
                value={b.column}
                onChange={(e) => update(i, { column: +e.target.value })}
                aria-invalid={b.column < 0}
              >
                <option value="-1">{hint ? '建议 ' + caption(hint) : '请选择列'}</option>
                {choices}
              </select>
              <Button
                icon={SlidersHorizontal}
                label={b.key + '格式与留空'}
                aria-expanded={expanded}
                aria-pressed={expanded}
                onClick={() => edit(expanded ? '' : b.key)}
              />
            </div>
            {b.column < 0 && !hint && <p className="lyx-error">没有唯一同名列，请按列号指定。</p>}
            {hint && <p>可选 {caption(hint)}</p>}
            {cell && entry && (
              <p className={cell.issue ? 'lyx-error' : ''}>
                <b>{address(entry.row, b.column)}</b>{' '}
                {cell.issue || (
                  <>
                    {cell.source !== cell.value && <>{cell.source} → </>}
                    {cell.value || '留空'}
                  </>
                )}
                {b.format !== 'sheet' && ' · ' + formats[b.format]}
                {b.optional && ' · 可空'}
                {shared && ' · 与其他字段共用列'}
                {cell.unit && <em className="wm-note"> · {cell.unit}</em>}
              </p>
            )}
            {expanded && <FormatOptions field={b} onChange={(patch) => update(i, patch)} />}
          </div>
        )
      })}
      <label className="wm-filename">
        文件名字段
        <select
          aria-label="文件名字段"
          value={plan.filename}
          onChange={(e) => change({ ...plan, filename: +e.target.value })}
        >
          <option value="-1">仅用行号</option>
          {choices}
        </select>
      </label>
      <p className="wm-help">文件名始终带原行号。缺值默认跳过，可单独设置允许留空。公式错误不会导出。</p>
    </div>
  )
}

const pageSize = 30
type RowsProps = {
  list: List
  active?: Entry
  duplicates: Set<number>
  chosen: Set<number>
  pick: (rows: Set<number> | undefined) => void
  toggle: (row: number) => void
  open: (entry: Entry) => void
  ready: boolean
}
export function Rows({ list, active, duplicates, chosen, pick, toggle, open, ready }: RowsProps) {
  const [status, setStatus] = useState('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const filter = query.trim().toLowerCase()
  const matches = useMemo(
    () =>
      list.entries.filter((e) => {
        if (status === 'problems' && !e.problems.length) return false
        if (status === 'unit' && !e.units.length) return false
        if (status === 'repeat' && !duplicates.has(e.row)) return false
        if (status === 'chosen' && !chosen.has(e.row)) return false
        if (!filter) return true
        const span = /^#(\d+)(?:\s*[-:～至]\s*(\d+))?$/.exec(filter)
        if (span) return e.row + 1 >= Number(span[1]) && e.row + 1 <= Number(span[2] ?? span[1])
        return [e.stem, String(e.row + 1), ...e.record.values()].some((v) =>
          v.toLowerCase().includes(filter),
        )
      }),
    [list, chosen, filter, duplicates, status],
  )
  const pages = Math.max(1, Math.ceil(matches.length / pageSize))
  const start = Math.min(page, pages - 1) * pageSize
  const filtered = !!filter || status !== 'all'
  function update(include: boolean) {
    if (!filtered) {
      pick(include ? undefined : new Set())
      return
    }
    const result = new Set(chosen)
    for (const e of matches) {
      if (include && !e.problems.length) result.add(e.row)
      else if (!include) result.delete(e.row)
    }
    pick(result)
  }
  return (
    <div className="wm-rows">
      <div className="wm-search">
        <input
          type="search"
          placeholder="内容或行号 #3-20"
          aria-label="查找名单"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
        />
        <select
          aria-label="筛选名单"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(0)
          }}
        >
          <option value="all">全部行</option>
          <option value="chosen">已勾选</option>
          <option value="problems">待修正</option>
          <option value="repeat">同名</option>
          <option value="unit">核对单位</option>
        </select>
      </div>
      <div className="wm-choose">
        {filtered && (
          <Button
            tone="outline"
            disabled={!ready || !matches.some((e) => !e.problems.length)}
            onClick={() => pick(new Set(matches.filter((e) => !e.problems.length).map((e) => e.row)))}
          >
            仅选结果
          </Button>
        )}
        <Button
          tone="soft"
          disabled={!ready || !matches.some((e) => !e.problems.length)}
          onClick={() => update(true)}
        >
          {filtered ? '勾选结果' : '全选可用'}
        </Button>
        <Button disabled={!chosen.size} onClick={() => update(false)}>
          {filtered ? '取消结果' : '清空勾选'}
        </Button>
        <span>{matches.length} 行</span>
      </div>
      {filtered && <p className="wm-help">筛选保留其他勾选。导出名单包含全部已勾选行。</p>}
      {!ready && <p className="lyx-error">请先完成字段对应。</p>}
      {!matches.length && <p className="wm-help">没有符合条件的记录。</p>}
      {matches.slice(start, start + pageSize).map((e) => {
        const line = e.row + 1
        const sample = [...e.record.values()]
          .filter((v) => v && v !== e.name)
          .slice(0, 3)
          .join(' · ')
        return (
          <div key={line} className="wm-record" data-active={active?.row === e.row}>
            <label>
              <input
                type="checkbox"
                aria-label={'勾选第 ' + line + ' 行'}
                checked={chosen.has(e.row)}
                disabled={!ready || !!e.problems.length}
                onChange={() => toggle(e.row)}
              />
            </label>
            <button type="button" onClick={() => open(e)} aria-label={'预览第 ' + line + ' 行'}>
              <span>
                <strong>{e.stem}.docx</strong>
                {sample && <small>{sample}</small>}
                {duplicates.has(e.row) && <em className="wm-note">同名，已用行号区分</em>}
                {e.units.length > 0 && <em className="wm-note">请核对单位 · {e.units.join('，')}</em>}
                {e.problems.length ? (
                  <em>{e.problems.join('，')}</em>
                ) : (
                  !!e.blanks.length && <em className="wm-note">{e.blanks.join('、')}留空</em>
                )}
              </span>
              <ChevronRight aria-hidden size={15} />
            </button>
          </div>
        )
      })}
      {pages > 1 && (
        <div className="wm-choose">
          <Button disabled={!start} onClick={() => setPage(start / pageSize - 1)}>
            上一页
          </Button>
          <span>
            {start / pageSize + 1} / {pages}
          </span>
          <Button disabled={start / pageSize + 1 >= pages} onClick={() => setPage(start / pageSize + 1)}>
            下一页
          </Button>
        </div>
      )}
      <p className="wm-help">
        跳过空行 {list.empty} 行、汇总 {list.totals} 行。
      </p>
    </div>
  )
}

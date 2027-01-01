import { useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { safeError } from '../../core/app'
import type { Workbook } from '../../studio/model'
import {
  initial,
  table,
  mapFields,
  suggested,
  fieldName,
  short,
  type Field,
  type Table,
  type Span,
  type Key,
  type Mapping,
  type Side,
} from './table'

export type Setup = { left: Span; right: Span; key?: Key; extra?: Key; choices: Record<number, number> }
const empty = { left: -1, right: -1 }
export const setup = (left: Workbook, right: Workbook): Setup => ({
  left: initial(left),
  right: initial(right),
  choices: {},
})
function checked(work: Workbook, range: Span) {
  try {
    return { data: table(work, range) }
  } catch (error) {
    return { error: safeError(error) }
  }
}
function label(field: Field) {
  return short(fieldName(field), 55) + (field.duplicate ? '（重名）' : '')
}
function TableSide({
  side,
  book,
  selection,
  data,
  issue,
  rule,
  extra,
  setSpan,
  setKey,
}: {
  side: Side
  book: Workbook
  selection: Span
  data?: Table
  issue?: string
  rule: Key
  extra?: Key
  setSpan: (s: Span) => void
  setKey: (which: 'key' | 'extra', pair: Key) => void
}) {
  const name = side === 'left' ? '旧表' : '现表'
  const fields = data?.fields ?? []
  function keyInput(which: 'key' | 'extra', pair: Key) {
    const title = which === 'key' ? '编号列' : '第二列'
    const used = which === 'key' ? extra?.[side] : rule[side]
    const sample = fields.find((f) => f.column === pair[side])?.sample
    return (
      <label>
        {title}
        <select
          value={pair[side]}
          aria-label={name + title}
          disabled={!data}
          onChange={(e) => setKey(which, { ...pair, [side]: Number(e.target.value) })}
        >
          <option value={-1}>请选择</option>
          {fields.map((f) => (
            <option value={f.column} disabled={f.column === used} key={f.column}>
              {label(f)}
            </option>
          ))}
        </select>
        <small title={sample}>首个非空值　{sample || '—'}</small>
      </label>
    )
  }

  return (
    <section className="ly-scmp-form" aria-label={name + '设置'}>
      <strong>{name}</strong>
      <label>
        工作表
        <select
          aria-label={name + '工作表'}
          value={selection.index}
          onChange={(e) => setSpan(initial(book, Number(e.target.value)))}
        >
          {book.sheets.map((s, i) => (
            <option value={i} key={i} disabled={!!s.pivot}>
              {s.name}
              {s.pivot ? '（透视表）' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="ly-scmp-window">
        <label>
          表头行
          <input
            type="text"
            inputMode="numeric"
            value={selection.header}
            maxLength={5}
            aria-label={name + '表头行'}
            onChange={(e) => setSpan({ ...selection, header: e.target.value })}
          />
        </label>
        <label>
          末行
          <input
            type="text"
            inputMode="numeric"
            value={selection.last}
            maxLength={5}
            aria-label={name + '末行'}
            onChange={(e) => setSpan({ ...selection, last: e.target.value })}
          />
        </label>
      </div>
      {issue ? (
        <small role="status">{issue}</small>
      ) : (
        <>
          {keyInput('key', rule)}
          {extra && keyInput('extra', extra)}
        </>
      )}
    </section>
  )
}

function Columns({ map, set }: { map: Mapping; set: (n: number, x: number) => void }) {
  const [page, pick] = useState(0)
  const left = map.left.fields.filter((f) => !map.keys.some((k) => k.left === f))
  const right = map.right.fields.filter((f) => !map.keys.some((k) => k.right === f))
  const matches = map.values
  const width = 10,
    start = Math.min(page * width, Math.max(0, Math.floor((left.length - 1) / width) * width))
  return (
    <>
      <p className="ly-mcmp-note">
        去掉表头首尾空白后只自动匹配同名且唯一的列。重名、空表头和改过名的列请按列号核对。要换列，请先解除原配对。
      </p>
      <div className="ly-scmp-cols">
        <b>旧表字段</b>
        <b>对应现表字段</b>

        {left.slice(start, start + width).map((field) => {
          const assigned = matches.find((p) => p.left === field)?.right
          return (
            <div className="ly-scmp-column" key={field.column}>
              <div>
                {label(field)}
                <small>{field.sample || '无样本值'}</small>
              </div>
              <div>
                <select
                  value={assigned?.column ?? -1}
                  aria-label={'匹配 ' + fieldName(field)}
                  onChange={(e) => set(field.column, Number(e.target.value))}
                >
                  <option value={-1}>不比较</option>
                  {right.map((f) => (
                    <option
                      value={f.column}
                      key={f.column}
                      disabled={matches.some((m) => m.right === f && m.left !== field)}
                    >
                      {label(f)}
                    </option>
                  ))}
                </select>
                <small>{assigned ? assigned.sample || '无样本值' : '—'}</small>
              </div>
            </div>
          )
        })}
      </div>
      {left.length > width && (
        <div className="ly-scmp-arrows">
          <button
            type="button"
            aria-label="上一页字段"
            disabled={!start}
            onClick={() => pick(start / width - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          {start + 1}–{Math.min(start + width, left.length)} / {left.length}
          <button
            type="button"
            aria-label="下一页字段"
            disabled={start + width >= left.length}
            onClick={() => pick(start / width + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      {map.newOnly.length > 0 && (
        <p className="ly-mcmp-note">现表未配对列　{map.newOnly.map(label).join('、')}</p>
      )}
    </>
  )
}

export default function Fields({
  before,
  after,
  first,
  start,
  busy,
}: {
  before: Workbook
  after: Workbook
  first: Setup
  start: (rule: Setup, map: Mapping) => void
  busy: boolean
}) {
  const [settings, update] = useState(first)
  const [expanded, open] = useState(false)
  const left = useMemo(() => checked(before, settings.left), [before, settings.left])
  const right = useMemo(() => checked(after, settings.right), [after, settings.right])

  const data = left.data && right.data
  const rule = settings.key ?? (left.data && right.data ? suggested(left.data, right.data) : empty)
  let plan: Mapping | undefined,
    issue = ''
  if (left.data && right.data) {
    try {
      plan = mapFields(
        left.data,
        right.data,
        settings.extra ? [rule, settings.extra] : [rule],
        settings.choices,
      )
    } catch (error) {
      issue = safeError(error)
    }
  }
  const side = (which: Side, ref: typeof left, book: Workbook) => (
    <TableSide
      side={which}
      book={book}
      selection={settings[which]}
      data={ref.data}
      issue={ref.error}
      rule={rule}
      extra={settings.extra}
      setSpan={(span) => {
        open(false)
        if (settings[which].index === span.index && settings[which].header === span.header) {
          update({ ...settings, [which]: span })
          return
        }
        update({
          ...settings,
          [which]: span,
          key: undefined,
          extra: settings.extra ? empty : undefined,
          choices: {},
        })
      }}
      setKey={(key, value) => {
        // Keep the user's other aliases when a second key resolves
        // duplicate numbers. Only reserved key columns must be released.
        const choices = { ...settings.choices }
        for (const [source, to] of Object.entries(choices)) {
          if (Number(source) === value.left || (value.right >= 0 && to === value.right))
            delete choices[Number(source)]
        }
        update({ ...settings, [key]: value, choices })
      }}
    />
  )
  const unmatched = plan ? plan.oldOnly.length + plan.newOnly.length : 0
  const different = plan?.keys.some((p) => !p.left.name || p.left.name !== p.right.name)
  return (
    <div className="ly-scmp">
      <div className="ly-scmp-config">
        {side('left', left, before)}
        {side('right', right, after)}
      </div>
      <label className="ly-scmp-second">
        <input
          type="checkbox"
          checked={!!settings.extra}
          onChange={(e) => update({ ...settings, extra: e.target.checked ? empty : undefined })}
        />
        再加一列共同确定编号
      </label>
      {issue && data && (
        <p role="status" className="ly-mcmp-note">
          {issue}
          {Object.keys(settings.choices).length > 0 && (
            <button type="button" className="text-btn" onClick={() => update({ ...settings, choices: {} })}>
              重新按表头匹配
            </button>
          )}
        </p>
      )}
      {plan && (
        <>
          {different && (
            <p className="ly-scmp-warning">编号列表头不同或未命名，请核对两边确实是同一类编号。</p>
          )}
          <details open={expanded} onToggle={(e) => open(e.currentTarget.open)}>
            <summary>
              核对字段 · 已配对 {plan.values.length} 组
              {unmatched > 0 ? '，未配对 ' + unmatched + ' 列' : ''}
            </summary>
            {expanded && (
              <Columns
                map={plan}
                set={(n, x) => update({ ...settings, choices: { ...settings.choices, [n]: x } })}
              />
            )}
          </details>
          {!!unmatched && (
            <p className="ly-scmp-warning">
              {plan.values.length
                ? '未配对的列不比较内容。可展开调整字段。'
                : '没有配对字段，目前只核对编号增减。'}
            </p>
          )}
        </>
      )}
      <div className="ly-mcmp-foot">
        <span>编号逐字匹配，保留前导零。重复号、空编号和公式编号留给你核对。只比公式原文，不重算。</span>
        <button
          type="button"
          className="btn primary"
          disabled={!plan || busy}
          onClick={() => plan && start(settings, plan)}
        >
          比较版本
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { QuoteRange } from '../../ui/MaterialPreview'
import { safeError } from '../../core/app'
import { IconButton } from '../../ui/primitives'
import type { DocumentSource, Section } from './document'
import './document.css'
import { ColumnPick } from './ColumnPick'

export function DocumentRange({
  doc,
  path,
  control,
}: {
  doc: DocumentSource
  path: string
  control: QuoteRange
}) {
  const [current, save] = useState(doc.initial)
  const [range, set] = useState(current.range)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const { unit, sheets } = doc
  const size = doc.count(range.sheet)
  const isSame = (v: Section) =>
    v.from === current.range.from &&
    v.to === current.range.to &&
    v.sheet === current.range.sheet &&
    v.header === current.range.header &&
    (v.columns ?? []).join(',') === (current.range.columns ?? []).join(',') &&
    !!v.columns === !!current.range.columns
  const dirty = !isSame(range)
  const change = (v: Section) => {
    set(v)
    fail('')
    control.pending(!isSame(v) || !current.file.text?.trim())
  }
  const apply = async (next: Section) => {
    if (busy || control.busy) return
    wait(true)
    fail('')
    control.pending(true)
    try {
      const result = await doc.select(next)
      if (!alive.current) return
      control.replace(result.file)
      set(result.range)
      save(result)
      control.pending(!result.file.text?.trim())
    } catch (err) {
      if (alive.current) {
        fail(safeError(err))
        control.pending(dirty || !current.file.text?.trim())
      }
    } finally {
      if (alive.current) wait(false)
    }
  }
  const lock = control.busy || busy
  const step = Math.min(doc.length, current.range.to - current.range.from + 1)
  return (
    <section className="ly-at-code-range ly-at-document" aria-label="项目资料范围">
      <div className="ly-at-code-heading">
        <span title={path} dir="ltr">
          {path}
        </span>
        <small>
          {size} {unit}
        </small>
      </div>
      {sheets && (
        <div className="ly-doc-select">
          <select
            aria-label="工作表"
            disabled={lock}
            value={range.sheet}
            onChange={(e) => {
              const sheet = Number(e.target.value)
              change({ sheet, from: 1, to: Math.min(doc.count(sheet), doc.length), header: false })
            }}
          >
            {sheets.map((name, i) => (
              <option key={i} value={i} disabled={!doc.count(i)}>
                {name}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              disabled={lock || range.from <= 1}
              checked={range.header && range.from > 1}
              onChange={(e) => change({ ...range, header: e.target.checked })}
            />
            附带首行
          </label>
        </div>
      )}
      {!!doc.fields?.[range.sheet]?.length && (
        <ColumnPick
          key={range.sheet}
          fields={doc.fields[range.sheet]}
          disabled={lock}
          selected={range.columns}
          change={(columns) => change({ ...range, columns })}
        />
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (dirty) void apply(range)
        }}
      >
        <label>
          从
          <input
            aria-label={'起始' + unit}
            type="number"
            min={1}
            max={size}
            value={range.from || ''}
            disabled={lock}
            onChange={(e) =>
              change({
                ...range,
                from: Number(e.target.value),
                header: Number(e.target.value) > 1 && range.header,
              })
            }
          />
        </label>
        <label>
          至
          <input
            aria-label={'结束' + unit}
            type="number"
            min={1}
            max={size}
            value={range.to || ''}
            disabled={lock}
            onChange={(e) => change({ ...range, to: Number(e.target.value) })}
          />
          {unit}
        </label>
        <button type="submit" className="btn sm" disabled={lock || !dirty}>
          {busy ? '读取中' : control.changed ? '替换并预览' : '更新预览'}
        </button>
        {dirty ? (
          <button className="text-btn" disabled={lock} type="button" onClick={() => change(current.range)}>
            取消调整
          </button>
        ) : (
          !control.changed && (
            <div>
              <IconButton
                icon={ChevronLeft}
                size={15}
                label="上一段"
                disabled={lock || range.from <= 1}
                onClick={() =>
                  void apply({ ...range, from: Math.max(1, range.from - step), to: range.from - 1 })
                }
              />
              <IconButton
                icon={ChevronRight}
                size={15}
                label="下一段"
                disabled={lock || range.to >= size}
                onClick={() =>
                  void apply({ ...range, from: range.to + 1, to: Math.min(size, range.to + step) })
                }
              />
            </div>
          )
        )}
      </form>
      {error || current.issue ? (
        <p className="footnote" role="status">
          {error || current.issue}
        </p>
      ) : null}
      <p className="footnote">
        只引用下方文字，原件不会发送。
        {sheets
          ? '请核对导入值与原表。'
          : /\.pptx$/iu.test(path)
            ? '不含讲者备注。'
            : unit === '段'
              ? '按提取后的非空行分段。'
              : '扫描页请先在本机识字。'}
      </p>
    </section>
  )
}

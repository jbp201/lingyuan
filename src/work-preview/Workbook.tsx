import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, FilePlus2, Maximize2 } from 'lucide-react'
import type { Workbook } from '../studio/model'
import { calculator, displayCell } from '../studio/sheets/formula'
import { columnName, delimited } from '../studio/sheets/delimited'
import { parseRange, rangeName, rectangle, cellsIn, type Range } from '../studio/sheets/ranges'
import { IconButton } from '../ui/primitives'
import type { ViewActions } from './model'

const height = 40,
  width = 12
function windowAt(area: Range) {
  const offset = (first: number, last: number, size: number) =>
    Math.max(0, Math.min(first - 1, last - size + 1))
  return [offset(area.top, area.bottom, height), offset(area.left, area.right, width)]
}
function revealPicked(parent: HTMLDivElement) {
  const focus = parent.querySelector<HTMLTableCellElement>('td[data-focus="true"]')
  if (!focus) {
    parent.scrollTo(0, 0)
    return
  }
  const selected = parent.querySelectorAll<HTMLTableCellElement>('td[data-picked="true"]')
  const last = selected[selected.length - 1] ?? focus
  const bounds = parent.getBoundingClientRect()
  const start = focus.getBoundingClientRect(),
    end = last.getBoundingClientRect()
  const margin = parent.querySelector('thead th')?.getBoundingClientRect()
  function offset(first: number, last: number, head: number, available: number) {
    return Math.max(0, Math.min(first - head - 4, last - available + 4))
  }
  parent.scrollTo({
    left: offset(
      start.left - bounds.left + parent.scrollLeft,
      end.right - bounds.left + parent.scrollLeft,
      margin?.width ?? 42,
      parent.clientWidth,
    ),
    top: offset(
      start.top - bounds.top + parent.scrollTop,
      end.bottom - bounds.top + parent.scrollTop,
      margin?.height ?? 28,
      parent.clientHeight,
    ),
  })
}
export default function WorkbookPane({
  book,
  open,
  quote,
  revise,
  initial,
  remember,
}: ViewActions & { book: Workbook }) {
  const [active, pick] = useState(initial?.sheet ?? book.active)
  const position = Math.max(0, Math.min(active, book.sheets.length - 1))
  const sheet = book.sheets[position]
  const [area, choose] = useState<Range>(() => parseRange(initial?.range ?? '') ?? rectangle(0, 0))
  const [current, focus] = useState<[number, number]>([area.top, area.left])
  const saved = rangeName(area)
  const [address, edit] = useState(saved)
  const [origin, start] = useState(() => windowAt(area))
  const [extend, selectEnd] = useState(false)
  const [raw, formula] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const first = useRef<[number, number]>([area.top, area.left])
  const evaluate = useMemo(() => calculator(book), [book])
  const cols = useMemo(() => Math.max(1, ...(sheet?.rows ?? []).map((r) => r.length)), [sheet])
  const rows = Math.max(sheet?.rows.length ?? 0, 1)
  const vy = Math.max(0, Math.min(origin[0], rows - 1))
  const vx = Math.max(0, Math.min(origin[1], cols - 1))
  const yCount = Math.min(height, rows - vy),
    xCount = Math.min(width, cols - vx)
  const dirty = saved !== address.trim().toUpperCase()
  const inside = area.bottom < rows && area.right < cols
  const [issue, fail] = useState('')
  useEffect(() => {
    const parent = view.current
    if (!parent) return
    revealPicked(parent)
  }, [origin, position])
  if (!sheet) return <p className="footnote">没有工作表。</p>
  const setArea = (r: Range, index = position) => {
    choose(r)
    edit(rangeName(r))
    remember({ sheet: index, range: rangeName(r) })
    fail('')
    selectEnd(false)
  }
  function jump() {
    const next = parseRange(address.trim().toUpperCase())
    if (!next || next.bottom >= rows || next.right >= cols) {
      fail('请选择当前表内的区域，例如 A1 或 A1:D3。')
      return
    }
    setArea(next)
    first.current = [next.top, next.left]
    focus(first.current)
    start(windowAt(next))
  }
  function locate(y: number, x: number, more = false) {
    if (more || extend) setArea(rectangle(first.current[0], first.current[1], y, x))
    else {
      first.current = [y, x]
      setArea(rectangle(y, x))
    }
    focus([y, x])
  }
  function valueAt(y: number, x: number) {
    const cell = evaluate(y, x, position)
    const original = sheet.rows[y]?.[x] ?? ''
    return { original, text: original ? displayCell(sheet, y, x, cell.value) : '', error: cell.error }
  }
  function include() {
    if (!inside || dirty) return
    if (cellsIn(area) > 1600) {
      fail('一次最多选取 1,600 格，请缩小范围。')
      return
    }
    const table = [
      ['行号', ...Array.from({ length: area.right - area.left + 1 }, (_, n) => columnName(area.left + n))],
    ]
    let used = false,
      chars = 0
    for (let y = area.top; y <= area.bottom; y++) {
      const row = [String(y + 1)]
      for (let x = area.left; x <= area.right; x++) {
        const cell = valueAt(y, x)
        const value = raw ? cell.original : cell.text
        if (value.trim()) used = true
        chars += value.length
        if (chars > 24000) {
          fail('文字超过 24,000 字符，请缩小范围。')
          return
        }
        row.push(value)
      }
      table.push(row)
    }
    if (!used) {
      fail('这段范围没有可引用内容。')
      return
    }
    quote({
      label: sheet.name + ' · ' + saved + (raw ? ' · 单元格原文' : ' · 显示值'),
      text: delimited(table, '\t'),
    })
  }
  const sample = valueAt(current[0], current[1])
  return (
    <>
      <div className="ly-grid-bar">
        <select
          aria-label="预览工作表"
          value={position}
          onChange={(e) => {
            const index = Number(e.target.value)
            pick(index)
            start([0, 0])
            first.current = [0, 0]
            focus([0, 0])
            setArea(rectangle(0, 0), index)
            formula(false)
          }}
        >
          {book.sheets.map((tab, i) => (
            <option key={i} value={i}>
              {tab.name}
            </option>
          ))}
        </select>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            jump()
          }}
        >
          <input
            aria-label="引用区域"
            value={address}
            placeholder="A1:C5"
            onChange={(e) => {
              edit(e.target.value)
              fail('')
            }}
          />
          <button className="text-btn" type="submit">
            定位
          </button>
        </form>
      </div>
      <div className="ly-grid-current">
        <button
          className="text-btn"
          aria-pressed={extend}
          title="先选起点，再点另一个单元格作为终点"
          onClick={() => selectEnd(!extend)}
        >
          <Maximize2 size={14} />
          {extend ? '点终点' : '扩选'}
        </button>
        <b>
          {columnName(current[1])}
          {current[0] + 1}
        </b>
        <span title={sample.original} dir="auto">
          {sample.original || '空白'}
        </span>
        {sample.error && <small>{sample.error}</small>}
      </div>
      <div className="ly-side-grid" ref={view}>
        <table aria-label="工作簿预览">
          <thead>
            <tr>
              <th aria-label="行号" />
              {Array.from({ length: xCount }, (_, n) => (
                <th key={n} scope="col">
                  {columnName(vx + n)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: yCount }, (_, n) => {
              const y = vy + n
              return (
                <tr key={y}>
                  <th scope="row">{y + 1}</th>
                  {Array.from({ length: xCount }, (_, i) => {
                    const x = i + vx
                    const selected = y >= area.top && y <= area.bottom && x >= area.left && x <= area.right
                    const cell = valueAt(y, x)
                    const text = raw ? cell.original : cell.text
                    return (
                      <td
                        key={x}
                        data-picked={selected}
                        data-focus={current[0] === y && current[1] === x}
                        data-failure={!!cell.error}
                      >
                        <button
                          type="button"
                          aria-pressed={selected}
                          aria-label={columnName(x) + (y + 1) + ' ' + (text || '空白')}
                          title={cell.error || text}
                          onClick={(event) => locate(y, x, event.shiftKey)}
                          onKeyDown={(event) => {
                            if (event.ctrlKey || event.altKey || event.metaKey) return
                            const dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
                            const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                            if (!dy && !dx) return
                            event.preventDefault()
                            const ny = y + dy,
                              nx = x + dx
                            if (ny < 0 || nx < 0 || ny >= rows || nx >= cols) return
                            locate(ny, nx, event.shiftKey)
                            if (ny < vy || ny >= vy + yCount || nx < vx || nx >= vx + xCount)
                              start([
                                Math.min(ny, Math.max(vy, ny - height + 1)),
                                Math.min(nx, Math.max(vx, nx - width + 1)),
                              ])
                            requestAnimationFrame(() => {
                              const btn = view.current?.querySelector<HTMLButtonElement>(
                                'td[data-focus="true"] button',
                              )
                              btn?.focus({ preventScroll: true })
                              btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                            })
                          }}
                        >
                          {text}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="ly-grid-paging">
        <span>
          <IconButton
            icon={ChevronLeft}
            label="上一组行"
            size={14}
            disabled={vy === 0}
            onClick={() => start([Math.max(0, vy - height), vx])}
          />
          {vy + 1}–{vy + yCount} / {rows} 行
          <IconButton
            icon={ChevronRight}
            label="下一组行"
            size={14}
            disabled={vy + yCount >= rows}
            onClick={() => start([vy + height, vx])}
          />
        </span>
        <span>
          <IconButton
            icon={ChevronLeft}
            label="上一组列"
            size={14}
            disabled={vx === 0}
            onClick={() => start([vy, Math.max(0, vx - width)])}
          />
          {columnName(vx)}–{columnName(vx + xCount - 1)}
          <IconButton
            icon={ChevronRight}
            label="下一组列"
            size={14}
            disabled={vx + xCount >= cols}
            onClick={() => start([vy, vx + width])}
          />
        </span>
      </div>
      <div className="ly-grid-method">
        <label>
          <input type="checkbox" checked={raw} onChange={(e) => formula(e.target.checked)} />
          使用公式原文
        </label>
        <small>
          {raw ? '引用前检查常量与其他单元格的地址。' : '按表内显示精度引用，可用 Shift 或扩选选择区域。'}
        </small>
      </div>
      {(issue || dirty || !inside) && (
        <p className="ly-side-problem" role="status">
          {issue || (dirty ? '先点「定位」更新选区。' : '原选区已变化，请重新选择。')}
        </p>
      )}
      <div className="ly-side-actions">
        <button className="text-btn" onClick={() => open({ sheet: position + 1, row: current[0] + 1 })}>
          完整编辑
          <ArrowUpRight size={15} />
        </button>
        <button
          className="text-btn"
          disabled={dirty || !inside}
          onClick={() => revise({ kind: 'sheet', sheet: position, range: saved })}
        >
          只改选区
        </button>
        <button className="btn sm" disabled={dirty || !inside} onClick={include}>
          <FilePlus2 size={15} />
          引用 {saved}
        </button>
      </div>
    </>
  )
}

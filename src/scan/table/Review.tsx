import { useEffect, useId, useRef } from 'react'
import { Check, ChevronLeft, ChevronRight, LockKeyhole, RotateCcw, ScanText } from 'lucide-react'
import { address, columnName } from '../../studio/sheets/delimited'
import { IconButton } from '../../ui/primitives'
import { bounds, cellId, type Cell, type Position } from './grid'
import type { Grid } from './rulings'

export type ReviewCell = Cell & { checked: boolean; changed: boolean }
type Props = {
  visible: boolean
  url: string
  aspect: number
  grid: Grid
  cells: ReviewCell[][]
  header: number
  setHeader: (row: number) => void
  position: Position
  choose: (value: Position) => void
  update: (text: string | undefined) => void
  approve: () => void
  retry: () => void
  pending: Position[]
  next: () => void
}

export function Review({
  visible,
  url,
  aspect,
  grid,
  cells,
  header,
  setHeader,
  position,
  choose,
  update,
  approve,
  retry,
  pending,
  next,
}: Props) {
  const table = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const clip = useId()
  const { row, col } = position
  const current = cells[row][col]
  const selected = address(row, col)
  const box = bounds(grid, position)
  const columns = cells[0].length
  const index = row * columns + col
  const select = (offset: number) => choose({ row: Math.floor(offset / columns), col: offset % columns })
  const jump = (offset: number) => {
    select(offset)
    requestAnimationFrame(() =>
      table.current
        ?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
        ?.focus({ preventScroll: true }),
    )
  }
  useEffect(() => {
    const root = table.current
    if (!root) return
    const target = root.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
    if (!target) return
    const a = target.getBoundingClientRect(),
      b = root.getBoundingClientRect()
    if (a.left < b.left + 42 || a.right > b.right)
      root.scrollLeft += (a.left + a.right - b.left - b.right) / 2 - 20
    if (a.top < b.top + 35 || a.bottom > b.bottom)
      root.scrollTop += (a.top + a.bottom - b.top - b.bottom) / 2 - 18
  }, [row, col, cells.length, columns, visible])
  return (
    <section className="lyst-review" aria-label="校对表格内容">
      <div className="lyst-bar">
        <label>
          表头
          <select
            aria-label="选择表头"
            value={header}
            onChange={(e) => setHeader(Number(e.currentTarget.value))}
          >
            <option value={-1}>无表头</option>
            {cells.map((_, i) => (
              <option key={i} value={i}>
                第 {i + 1} 行
              </option>
            ))}
          </select>
        </label>
        <span className="lyst-grow" />
        <button
          className="btn sm"
          type="button"
          data-pending={pending.length > 0}
          disabled={!pending.length}
          onClick={next}
        >
          {pending.length ? '待核对 ' + pending.length : '没有待核对项'}
          {pending.length > 0 && <ChevronRight size={15} />}
        </button>
      </div>
      {header > 0 && (
        <p className="lyst-note">
          将从第 {header + 1} 行开始，跳过上方 {header} 行。
        </p>
      )}
      <div className="lyst-scroll" ref={table}>
        <table aria-label="识别结果">
          <thead>
            <tr>
              <th scope="col" aria-label="行号" />
              {cells[0].map((_, i) => (
                <th scope="col" key={i}>
                  {columnName(i)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cells.map((line, r) => (
              <tr key={r} data-head={r === header} data-skip={r < header}>
                <th scope="row">{r + 1}</th>
                {line.map((item, c) => {
                  const picked = r === row && c === col
                  const pending = !!item.issue && !item.checked && r >= header
                  const description = item.masked ? '已遮挡' : item.text || '空白'
                  const tip = address(r, c) + ' ' + description + (pending ? ' · ' + item.issue : '')
                  return (
                    <td key={c}>
                      <button
                        type="button"
                        title={tip}
                        aria-label={tip}
                        data-cell={address(r, c)}
                        data-warn={pending}
                        data-edited={item.changed}
                        onClick={() => choose({ row: r, col: c })}
                        aria-pressed={picked}
                        tabIndex={picked ? 0 : -1}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            field.current?.focus()
                            return
                          }
                          const delta =
                            e.key === 'ArrowRight'
                              ? 1
                              : e.key === 'ArrowLeft'
                                ? -1
                                : e.key === 'ArrowDown'
                                  ? columns
                                  : e.key === 'ArrowUp'
                                    ? -columns
                                    : 0
                          if (!delta) return
                          e.preventDefault()
                          const dest = r * columns + c + delta
                          if (dest >= 0 && dest < cells.length * columns) jump(dest)
                        }}
                      >
                        {item.masked ? (
                          <span className="lyst-lock">
                            <LockKeyhole size={13} />
                            遮挡
                          </span>
                        ) : (
                          <span>{item.text || '—'}</span>
                        )}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lyst-edit">
        <div className="lyst-bar">
          <strong>{selected}</strong>
          <span className="lyst-issue" role="status">
            {current.masked
              ? '此格与遮挡重叠，导出时留空'
              : current.changed
                ? '已修改'
                : current.checked
                  ? '已核对'
                  : current.issue || '请对照原图'}
          </span>
          <span className="lyst-grow" />
          <IconButton
            label="上一格"
            icon={ChevronLeft}
            disabled={!index}
            onClick={() => select(index - 1)}
          />
          <IconButton
            label="下一格"
            icon={ChevronRight}
            disabled={index + 1 >= cells.length * columns}
            onClick={() => select(index + 1)}
          />
        </div>
        <div className="lyst-compare">
          <svg
            className="lyst-crop"
            role="img"
            aria-label={selected + ' 扫描原格'}
            viewBox={[box.x0, box.y0 * aspect, box.x1 - box.x0, (box.y1 - box.y0) * aspect].join(' ')}
          >
            <defs>
              <clipPath id={clip}>
                <rect
                  x={box.x0}
                  y={box.y0 * aspect}
                  width={box.x1 - box.x0}
                  height={(box.y1 - box.y0) * aspect}
                />
              </clipPath>
            </defs>
            <image
              href={url}
              width="1"
              height={aspect}
              preserveAspectRatio="none"
              clipPath={'url(#' + clip + ')'}
            />
          </svg>
          <textarea
            aria-label={'校对单元格 ' + selected}
            ref={field}
            key={cellId(position)}
            spellCheck={false}
            rows={2}
            value={current.text}
            disabled={current.masked}
            placeholder={current.masked ? '已遮挡' : '在此补充内容'}
            onChange={(e) => update(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                approve()
              }
            }}
          />
        </div>
        <div className="lyst-bar">
          <button className="text-btn" type="button" disabled={current.masked} onClick={retry}>
            <ScanText size={15} />
            重识此格
          </button>
          <button
            className="text-btn"
            type="button"
            disabled={!current.changed}
            onClick={() => update(undefined)}
          >
            <RotateCcw size={14} />
            还原识别值
          </button>
          <span className="lyst-grow" />
          <button
            className="btn sm"
            type="button"
            disabled={current.masked || row < header}
            onClick={approve}
          >
            <Check size={15} />
            确认此格
          </button>
        </div>
      </div>
    </section>
  )
}

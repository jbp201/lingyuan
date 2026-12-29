import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  RotateCw,
  ScanLine,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { IconButton } from '../../ui/primitives'
import { band, bounds, merge, move, split, type Divider, type Position } from './grid'
import { limits, type Axis, type Grid } from './rulings'

type Props = {
  visible: boolean
  url: string
  grid: Grid
  position: Position
  choose: (cell: Position) => void
  change: (grid: Grid) => void
  reset: () => void
  undo?: () => void
  rotate: () => void
  outside: number
}

function guideName(axis: Axis, index: number, end: number) {
  if (index === 0) return axis === 'x' ? '左边界' : '上边界'
  if (index === end) return axis === 'x' ? '右边界' : '下边界'
  return '第 ' + index + (axis === 'x' ? ' 列后' : ' 行后')
}
const percent = (value: number) => value * 100 + '%'

export function SourcePanel({
  visible,
  url,
  grid,
  position,
  choose,
  change,
  reset,
  undo,
  rotate,
  outside,
}: Props) {
  const [focus, select] = useState<Divider>({ axis: 'x', index: 1 })
  const [zoom, scale] = useState(1)
  const [drag, preview] = useState<Grid>()
  const figure = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLSpanElement>(null)
  const line = useRef<{ id: number; guide: Divider } | undefined>(undefined)
  const { axis } = focus
  const current = drag ?? grid
  const end = grid[axis].length - 1
  const index = Math.min(end, focus.index)
  const vertical = axis === 'x'
  const at = vertical ? position.col : position.row
  const selected = bounds(current, position)
  const unit = vertical ? '列' : '行'

  useEffect(() => {
    const box = active.current?.getBoundingClientRect()
    const node = figure.current?.parentElement
    if (!node || !box) return
    const view = node.getBoundingClientRect()
    if (box.left < view.left || box.right > view.right)
      node.scrollLeft += (box.left + box.right - view.left - view.right) / 2
    if (box.top < view.top || box.bottom > view.bottom)
      node.scrollTop += (box.top + box.bottom - view.top - view.bottom) / 2
  }, [position.row, position.col, zoom, visible])

  useEffect(() => {
    const after = at + 1
    select({ axis, index: after === end && end > 1 ? after - 1 : after })
  }, [axis, at])

  const point = (e: { clientX: number; clientY: number }) => {
    const rect = figure.current!.getBoundingClientRect()
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height }
  }
  const finish = (event: PointerEvent<HTMLButtonElement>) => {
    if (line.current?.id !== event.pointerId) return
    const guide = line.current.guide
    line.current = undefined
    preview(undefined)
    if (event.type === 'pointerup' && drag) change(move(grid, guide, point(event)[guide.axis]))
  }
  const nudge = (delta: number) => change(move(grid, { axis, index }, grid[axis][index] + delta))
  const setAxis = (axis: Axis) => {
    const selected = axis === 'x' ? position.col : position.row
    select({ axis, index: Math.min(selected + 1, grid[axis].length - 1) })
  }
  return (
    <section className="lyst-source" aria-label="校正表格网格">
      <div className="lyst-bar">
        <div className="lyst-toggle" role="group" aria-label="分隔方向">
          <button type="button" aria-pressed={vertical} onClick={() => setAxis('x')}>
            列线
          </button>
          <button type="button" aria-pressed={!vertical} onClick={() => setAxis('y')}>
            行线
          </button>
        </div>
        <button
          type="button"
          className="btn sm"
          aria-label={'拆分当前' + unit}
          disabled={end >= limits[axis] || grid[axis][at + 1] - grid[axis][at] < 0.004}
          onClick={() => {
            change(split(grid, axis, at))
            select({ axis, index: at + 1 })
          }}
        >
          <Plus size={15} />拆{unit}
        </button>
        <button
          type="button"
          className="btn sm"
          aria-label={'删除选中的' + unit + '分隔线'}
          disabled={index === 0 || index === end}
          onClick={() => change(merge(grid, { axis, index }))}
        >
          <Minus size={15} />并{unit}
        </button>
        <span className="lyst-grow" />
        <IconButton label="撤销调整" icon={Undo2} disabled={!undo} onClick={() => undo?.()} />
        <IconButton label="恢复自动网格" icon={ScanLine} onClick={reset} />
        <IconButton label="顺时针旋转识表副本" icon={RotateCw} onClick={rotate} />
      </div>
      <div className="lyst-scan">
        <div className="lyst-paper" ref={figure} style={{ width: percent(zoom) }}>
          <img
            src={url}
            alt="校正并应用标记后的扫描页"
            draggable={false}
            onClick={(e) => {
              const { x, y } = point(e)
              const row = band(grid.y, y),
                col = band(grid.x, x)
              if (row < 0 || col < 0) return
              choose({ row, col })
            }}
          />
          <span
            className="lyst-box"
            ref={active}
            style={{
              left: percent(selected.x0),
              top: percent(selected.y0),
              width: percent(selected.x1 - selected.x0),
              height: percent(selected.y1 - selected.y0),
            }}
          />
          {(['x', 'y'] as const).map((direction) =>
            current[direction].map((value, i) => {
              const attr = direction === 'x' ? 'left' : 'top'
              if (direction !== axis)
                return <i key={direction + i} data-axis={direction} style={{ [attr]: percent(value) }} />
              const label = guideName(axis, i, end)
              const chosen = i === index
              return (
                <button
                  key={axis + i}
                  type="button"
                  className="lyst-guide"
                  role="slider"
                  data-axis={axis}
                  data-chosen={chosen}
                  tabIndex={chosen ? 0 : -1}
                  aria-label={label + '分隔线'}
                  title={label + ' · 拖动调整'}
                  aria-valuenow={Math.round(value * 1000) / 10}
                  aria-valuetext={(value * 100).toFixed(1) + '%'}
                  aria-orientation={vertical ? 'horizontal' : 'vertical'}
                  style={{ [attr]: percent(value) }}
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0) return
                    const guide = { axis, index: i }
                    e.currentTarget.setPointerCapture(e.pointerId)
                    line.current = { id: e.pointerId, guide }
                    select(guide)
                  }}
                  onPointerMove={(e) => {
                    if (line.current?.id === e.pointerId)
                      preview(move(grid, line.current.guide, point(e)[axis]))
                  }}
                  onPointerUp={finish}
                  onPointerCancel={finish}
                  onLostPointerCapture={finish}
                  onKeyDown={(e) => {
                    const delta =
                      e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                        ? -1
                        : e.key === 'ArrowDown' || e.key === 'ArrowRight'
                          ? 1
                          : 0
                    if (!delta) return
                    e.preventDefault()
                    nudge(delta * (e.shiftKey ? 0.001 : 0.005))
                  }}
                />
              )
            }),
          )}
        </div>
      </div>
      <div className="lyst-bar">
        <IconButton
          label={vertical ? '左移列线' : '上移行线'}
          icon={ChevronLeft}
          onClick={() => nudge(-0.002)}
        />
        <select
          aria-label="选择分隔线"
          value={index}
          onChange={(e) => select({ axis, index: Number(e.currentTarget.value) })}
        >
          {grid[axis].map((_, i) => (
            <option key={i} value={i}>
              {guideName(axis, i, end)}
            </option>
          ))}
        </select>
        <IconButton
          label={vertical ? '右移列线' : '下移行线'}
          icon={ChevronRight}
          onClick={() => nudge(0.002)}
        />
        <span className="lyst-grow" />
        <IconButton
          label="缩小扫描图"
          icon={ZoomOut}
          disabled={zoom === 1}
          onClick={() => scale(zoom - 0.5)}
        />
        <span className="lyst-scale">{Math.round(zoom * 100)}%</span>
        <IconButton
          label="放大扫描图"
          icon={ZoomIn}
          disabled={zoom >= 4}
          onClick={() => scale(zoom + 0.5)}
        />
      </div>
      <p className="lyst-note">
        {outside ? '边界外有文字，将不导出。' : ''}
        点选单元格可拆分，拖动分隔线调整位置。旋转只影响识表副本。
      </p>
    </section>
  )
}

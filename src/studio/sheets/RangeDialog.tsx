import { useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, Copy, Eraser, Grid2X2, ListFilter } from 'lucide-react'
import { Button, Dialog, Tabs, useCopy } from '../shared'
import type { Workbook, Worksheet } from '../model'
import { errorText } from '../model'
import { address, columnName, delimited, sheetName, widthOf } from './delimited'
import {
  cellsIn,
  editRange,
  parseRange,
  rangeData,
  rangeName,
  rectangle,
  sortedOrder,
  sortedSheet,
  type RangeAction,
  type SortMode,
} from './ranges'
import type { Calculate } from './analysis'

export function RangeDialog({
  book,
  evaluate,
  close,
  row,
  col,
  initial,
  write,
  highlight,
  append,
}: {
  book: Workbook
  evaluate: Calculate
  close: () => void
  row: number
  col: number
  initial: string
  write: (next: Worksheet) => void
  highlight: (top: number, left: number, bottom: number, right: number) => void
  append: (book: Workbook) => void
}) {
  const sheet = book.sheets[book.active]
  const [target, setTarget] = useState(initial)
  const [action, setAction] = useState<RangeAction>('down')
  const [panel, setPanel] = useState<'edit' | 'sort'>('edit')
  const [sort, setSort] = useState<SortMode>('ascending')
  const [column, setColumn] = useState(0)
  const [header, setHeader] = useState(true)
  const [unique, setUnique] = useState(false)
  const [error, setError] = useState('')
  const copy = useCopy()
  const r = useMemo(() => parseRange(target), [target])
  const lastRow = Math.max(0, sheet.rows.length - 1),
    lastCol = Math.max(0, widthOf(sheet.rows) - 1)
  const valid = !!r && cellsIn(r) <= 50000
  const data = useMemo(
    () => (r && valid ? rangeData(r, sheet, evaluate, 'display') : []),
    [r, valid, sheet, evaluate],
  )
  const needsValues = panel === 'sort' || action === 'values'
  const cells = useMemo(
    () => (r && valid ? rangeData(r, sheet, evaluate, needsValues ? 'values' : 'source') : []),
    [r, valid, sheet, evaluate, needsValues],
  )
  const width = data[0]?.length ?? 0
  const by = Math.min(column, Math.max(0, width - 1))
  const order = useMemo(
    () => (panel === 'sort' ? sortedOrder(cells, by, sort, header, unique) : undefined),
    [cells, panel, by, sort, header, unique],
  )
  const sorted = order ? order.map((i) => data[i]) : data
  const apply = () => {
    if (!r || !valid) return
    try {
      if (order) {
        if (book.sheets.length >= 48) throw new Error('当前工作簿已达到 48 张表上限。')
        const size = book.sheets.reduce(
          (total, s) => total + s.rows.reduce((n, cells) => n + cells.length, 0),
          0,
        )
        if (size + sorted.length * width > 250000) throw new Error('新表会超出 25 万格上限。')
        const name = sheetName('整理结果', book.sheets)
        const next = sortedSheet(name, sheet, r, cells, order)
        append({ ...book, active: book.sheets.length, sheets: [...book.sheets, next] })
      } else {
        write(editRange(sheet, r, cells, action))
        highlight(r.top, r.left, r.bottom, r.right)
      }
      close()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const actions = [
    ['down', '向下填充', ArrowDown],
    ['right', '向右填充', ArrowRight],
    ['values', '公式转值', Grid2X2],
    ['trim', '清理首尾空格', ListFilter],
    ['clear', '清空区域', Eraser],
  ] as const
  const noEffect =
    panel === 'edit' && ((action === 'down' && data.length < 2) || (action === 'right' && width < 2))
  return (
    <Dialog
      title="区域操作"
      wide
      onClose={close}
      footer={
        <>
          <Button disabled={!valid} icon={Copy} onClick={() => void copy(delimited(sorted, '\t', true))}>
            复制结果
          </Button>
          <Button
            disabled={!valid}
            tone="outline"
            onClick={() => {
              if (r) {
                highlight(r.top, r.left, r.bottom, r.right)
                close()
              }
            }}
          >
            选中
          </Button>
          <Button
            disabled={!valid || noEffect}
            tone={panel === 'edit' && action === 'clear' ? 'danger' : 'primary'}
            onClick={apply}
          >
            {panel === 'sort' ? '生成新表' : actions.find(([id]) => id === action)?.[1]}
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-wrap">
          <input
            className="lyx-flex"
            aria-label="区域地址"
            value={target}
            placeholder="例如 A2:C30"
            onChange={(e) => setTarget(e.target.value.toUpperCase())}
          />
          <Button tone="outline" onClick={() => setTarget(rangeName(rectangle(0, 0, lastRow, lastCol)))}>
            全部数据
          </Button>
          <Button
            tone="outline"
            onClick={() => setTarget(address(row, col) + ':' + address(Math.max(row, lastRow), col))}
          >
            本列向下
          </Button>
        </div>
        <Tabs<'edit' | 'sort'>
          label="区域功能"
          value={panel}
          onChange={setPanel}
          options={[
            ['edit', '编辑与填充'],
            ['sort', '排序去重'],
          ]}
        />
        {!valid ? (
          <p className="lyx-error">请使用 A1:B10 形式，单次最多 5 万格。</p>
        ) : (
          <>
            {panel === 'edit' ? (
              <>
                <div className="lyx-wrap">
                  {actions.map(([key, label, Icon]) => (
                    <Button
                      key={key}
                      icon={Icon}
                      tone={action === key ? 'soft' : 'outline'}
                      onClick={() => setAction(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <p className="lyx-muted">
                  填充以所选首行或首列为模板，自动移动相对引用，保留 $
                  绝对引用。确认后将改写当前区域，可撤销。
                </p>
              </>
            ) : (
              <>
                <div className="lyx-wrap">
                  <select
                    aria-label="排序列"
                    value={by}
                    onChange={(e) => setColumn(Number(e.target.value))}
                  >
                    {data[0].map((label, i) => (
                      <option key={i} value={i}>
                        {columnName((r?.left ?? 0) + i)} {header ? label.slice(0, 35) : ''}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="排序方向"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortMode)}
                  >
                    <option value="original">原始顺序</option>
                    <option value="ascending">升序</option>
                    <option value="descending">降序</option>
                  </select>
                  <label className="lyx-check">
                    <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
                    首行是表头
                  </label>
                  <label className="lyx-check">
                    <input type="checkbox" checked={unique} onChange={(e) => setUnique(e.target.checked)} />
                    删除完全重复行
                  </label>
                </div>
                <p className="lyx-muted">
                  整理后的数值快照将写入独立新表，原表和公式保持不变。共去除 {data.length - sorted.length}{' '}
                  行。
                </p>
              </>
            )}
            <small>
              {panel === 'sort' ? '结果预览' : '操作前预览'}　{sorted.length} 行 × {width} 列
            </small>
            <div className="lyx-group-table">
              <table>
                <tbody>
                  {sorted.slice(0, 8).map((line, i) => (
                    <tr key={i}>
                      {line.slice(0, 14).map((cell, x) => (
                        <td key={x}>{cell.slice(0, 75) || '　'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="lyx-error">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

import { useState } from 'react'
import { Check, Plus, Undo2 } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { errorText } from '../model'
import { address, readDelimited, widthOf } from '../sheets/delimited'
import { gridText, readGrid, toChart } from '../slides/data'
import { isData, labels, limits, type Block } from './model'

interface Props {
  block: Block
  close: () => void
  save: (text: string) => void
}
function initial(raw: string) {
  if (raw.trim()) {
    const grid = readGrid(raw)
    const matrix = [grid.header, ...grid.rows]
    if (matrix.length > 19 || grid.header.length > 8)
      throw new Error('逐格编辑支持 8 列、18 行数据。请先缩小范围。')
    return matrix
  }
  return [
    ['', ''],
    ['', ''],
    ['', ''],
  ]
}
export function DataGrid({ block, close, save }: Props) {
  const [first] = useState(() => {
    try {
      return { rows: initial(block.body) }
    } catch (e) {
      return { error: errorText(e) }
    }
  })
  const [rows, edit] = useState(first.rows ?? [])
  const [previous, backup] = useState<string[][]>()
  const [[row, col], select] = useState([0, 0])
  const [error, fail] = useState('')
  function set(next: string[][], remember = true) {
    if (remember) backup(rows)
    fail('')
    edit(next)
    select([Math.min(row, next.length - 1), Math.min(col, next[0].length - 1)])
  }
  function paste(raw: string, y: number, x: number) {
    try {
      if (raw.length > limits.body) throw new Error('粘贴内容过长，请先选择较小的数据表。')
      const matrix = readDelimited(raw, '\t')
      const width = Math.max(rows[0].length, x + widthOf(matrix)),
        height = Math.max(y + matrix.length, rows.length)
      if (width > 8 || height > 19) throw new Error('粘贴范围超出 8 列、18 行数据。请缩小选择。')
      set(
        Array.from({ length: height }, (_, i) =>
          Array.from({ length: width }, (_, j) => matrix[i - y]?.[j - x] ?? rows[i]?.[j] ?? ''),
        ),
      )
    } catch (e) {
      fail(errorText(e))
    }
  }
  function apply() {
    try {
      const data = rows.filter((r, i) => !i || r.some((v) => v.trim()))
      const text = gridText({ header: data[0], rows: data.slice(1) })
      if (text.length > limits.body) throw new Error('数据过长，请先缩减内容。')
      if (!data[0].some((v) => v.trim())) throw new Error('请在首行填写列名。')
      const grid = readGrid(text)
      if (isData(block.kind) && block.kind !== 'table') toChart(grid, block.kind)
      save(text)
    } catch (e) {
      fail(errorText(e))
    }
  }
  const width = rows[0]?.length ?? 0
  return (
    <Dialog
      wide
      title={labels[block.kind] + ' · 逐格编辑'}
      onClose={close}
      footer={
        <>
          {error && (
            <p role="alert" className="lydf-error lyx-error">
              {error}
            </p>
          )}
          <Button onClick={close}>返回</Button>
          <Button icon={Check} tone="primary" disabled={!rows.length} onClick={apply}>
            采用数据
          </Button>
        </>
      }
    >
      {!rows.length ? (
        <p className="lyx-error">{first.error} 请先在区块的数据文本框里修正。</p>
      ) : (
        <div className="lydf-stack">
          <p className="lydf-tip">
            首行填列名，首列填类别。可在任意格粘贴多行多列的制表符数据，从该格开始覆盖。保留数值单位，空白行会略过。
          </p>
          <div className="lyx-wrap">
            <Button
              icon={Plus}
              tone="soft"
              disabled={rows.length >= 19}
              onClick={() => set([...rows, Array(width).fill('')])}
            >
              加一行
            </Button>
            <Button
              icon={Plus}
              tone="soft"
              disabled={width >= 8}
              onClick={() => set(rows.map((r) => [...r, '']))}
            >
              加一列
            </Button>
            <Button
              disabled={!row || rows.length <= 2}
              onClick={() => set(rows.filter((_, i) => i !== row))}
            >
              删本行
            </Button>
            <Button
              disabled={!col || width <= 2}
              onClick={() => set(rows.map((r) => r.filter((_, j) => j !== col)))}
            >
              删本列
            </Button>
            <Button
              label="撤销行列操作或粘贴"
              icon={Undo2}
              disabled={!previous}
              onClick={() => {
                if (previous) set(previous, false)
                backup(undefined)
              }}
            />
          </div>
          <div className="lypo-grid-scroll">
            <table className="lypo-grid" aria-label="海报图表数据">
              <tbody>
                {rows.map((values, i) => (
                  <tr key={i}>
                    {values.map((value, j) => (
                      <td key={j}>
                        <input
                          aria-label={address(i, j)}
                          placeholder={i ? (j ? '数值' : '类别') : j ? '系列名' : '类别名'}
                          value={value}
                          maxLength={limits.body}
                          onFocus={() => select([i, j])}
                          onChange={(e) =>
                            set(
                              rows.map((r, y) =>
                                y === i ? r.map((v, x) => (j === x ? e.target.value : v)) : r,
                              ),
                              false,
                            )
                          }
                          onPaste={(e) => {
                            const raw = e.clipboardData.getData('text/plain')
                            if (!/[\r\n\t]/.test(raw)) {
                              const { selectionStart: a, selectionEnd: b } = e.currentTarget
                              if (value.length + raw.length - ((b ?? 0) - (a ?? 0)) > limits.body) {
                                e.preventDefault()
                                fail('单元格内容过长，本次没有粘贴。')
                              }
                              return
                            }
                            e.preventDefault()
                            paste(raw, i, j)
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            当前格 {address(row, col)} · {width} 列，{rows.length - 1} 行数据。图表使用 1 至 4
            组数值，同一轴上的百分比请统一带 %。
          </small>
        </div>
      )}
    </Dialog>
  )
}

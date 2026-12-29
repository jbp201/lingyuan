import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { columnName } from './delimited'
import { sideName, type Side, type Source } from './match-model'
import { reader } from './match-values'
import { rangeName, type Range } from './ranges'

const pageSize = 10
const columnPage = 8
/** View only a bounded part of an explicitly selected local sheet. Never
 * commit an edit to the source when adjusting the range. */
export function MatchArea({
  side,
  source,
  choose,
  close,
}: {
  side: Side
  source: Source
  choose: (range: Range) => void
  close: () => void
}) {
  const { book, index, range } = source
  const sheet = book.sheets[index]
  const first = Math.max(0, range.top - 2)
  const [start, move] = useState(first)
  const [row, pick] = useState(range.top)
  const [target, edit] = useState(String(range.top + 1))
  const [left, show] = useState(range.left)
  const frame = useRef<HTMLDivElement>(null)
  const read = useMemo(() => reader(book, index, source.widths), [book, index, source.widths])
  const end = Math.min(sheet.rows.length, start + pageSize)
  const right = Math.min(range.right, left + columnPage - 1)
  const columns = Array.from({ length: right - left + 1 }, (_, i) => i + left)
  const valid = /^[1-9]\d{0,4}$/.test(target) && Number(target) <= sheet.rows.length
  function select(n: number) {
    edit(String(n + 1))
    pick(n)
  }
  function jump(n: number) {
    select(n)
    move(Math.min(n, Math.max(0, sheet.rows.length - pageSize)))
    frame.current?.scrollTo(0, 0)
  }
  function shift(column: number) {
    show(column)
    frame.current?.scrollTo(0, 0)
  }
  const header = { ...range, top: row, bottom: row > range.bottom ? sheet.rows.length - 1 : range.bottom }
  const last = { ...range, bottom: row }
  return (
    <Dialog
      title={sideName[side] + '原行 · ' + sheet.name}
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>返回</Button>
          <Button
            tone="outline"
            disabled={row < range.top}
            title={row >= range.top ? rangeName(last) : '末行不能在表头之前'}
            onClick={() => choose(last)}
          >
            设为末行
          </Button>
          <Button tone="primary" title={rangeName(header)} onClick={() => choose(header)}>
            设为表头
          </Button>
        </>
      }
    >
      <div className="lym-dialog lym-area">
        <small>当前区域 {rangeName(range)}。点行号选中一行，再指定它作为表头或最后一行。</small>
        <form
          className="lym-row"
          onSubmit={(event) => {
            event.preventDefault()
            if (valid) jump(Number(target) - 1)
          }}
        >
          <input
            value={target}
            aria-label="预览行号"
            inputMode="numeric"
            maxLength={5}
            aria-invalid={!valid}
            onChange={(e) => edit(e.target.value)}
          />
          <Button type="submit" tone="soft" disabled={!valid}>
            跳到此行
          </Button>
          <small>共 {sheet.rows.length} 行</small>
        </form>
        {range.right - range.left + 1 > columnPage && (
          <div className="lym-page">
            <Button
              icon={ArrowLeft}
              label="前一组列"
              disabled={left === range.left}
              onClick={() => shift(left - columnPage)}
            />
            <small>
              查看 {columnName(left)}–{columnName(right)} 列
            </small>
            <Button
              icon={ArrowRight}
              label="后一组列"
              disabled={right === range.right}
              onClick={() => shift(left + columnPage)}
            />
          </div>
        )}
        <div className="lym-region" ref={frame}>
          <table aria-label={sideName[side] + '源数据预览'}>
            <thead>
              <tr>
                <th scope="col">原行</th>
                {columns.map((col) => (
                  <th key={col} scope="col">
                    {columnName(col)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: end - start }, (_, i) => {
                const y = start + i
                return (
                  <tr key={y} data-chosen={y === row} data-header={y === range.top}>
                    <th scope="row">
                      <button
                        type="button"
                        aria-label={'选择第 ' + (y + 1) + ' 行'}
                        aria-pressed={y === row}
                        onClick={() => select(y)}
                      >
                        {y + 1}
                      </button>
                    </th>
                    {columns.map((col) => {
                      const cell = read(y, col)
                      return (
                        <td key={col} data-issue={!!cell.error} title={cell.text}>
                          {cell.text.slice(0, 160)}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="lym-page">
          <Button disabled={!start} onClick={() => jump(Math.max(0, start - pageSize))}>
            上一组
          </Button>
          <span>
            已选第 <b>{row + 1}</b> 行
          </span>
          <Button disabled={end >= sheet.rows.length} onClick={() => jump(end)}>
            下一组
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

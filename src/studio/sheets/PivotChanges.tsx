import { useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import type { Worksheet } from '../model'
import { Button, Dialog, Empty, Tabs } from '../shared'
import { address, columnName, maxCols } from './delimited'
import { displayCell, rawAtom } from './formula'
import { pivotChanges } from './pivot-changes'
import type { PivotResult } from './pivot'
import type { Position } from './PivotPreview'

const lineName = (line: string[] | undefined, n: number) =>
  line
    ?.slice(0, n)
    .map((value) => String(rawAtom(value) ?? ''))
    .filter(Boolean)
    .join(' / ') || '无标签'
const header = (line: string[] | undefined, col: number) =>
  String(rawAtom(line?.[col] ?? '') || columnName(col) + ' 列')
const size = 32

export function PivotChanges({
  previous,
  result,
  close,
  inspect,
}: {
  previous: Worksheet
  result: PivotResult
  close: () => void
  inspect: (position: Position) => void
}) {
  const diff = useMemo(() => pivotChanges(previous, result), [previous, result])
  const rows = diff.rows.add.length + diff.rows.remove.length
  const columns = diff.columns.add.length + diff.columns.remove.length
  type Mode = 'values' | 'rows' | 'columns'
  const [mode, switchTo] = useState<Mode>(diff.values.length ? 'values' : rows ? 'rows' : 'columns')
  const [page, move] = useState(0)
  const [query, search] = useState('')
  const next = result.rows,
    old = previous.rows
  const dimensions = previous.pivot!.recipe.rows.length
  const term = query.toLowerCase().trim()
  const changes = useMemo(() => {
    if (mode !== 'values' || !term) return diff.values
    const matchHeader = next[0].map((text) => text.toLowerCase().includes(term))
    const matchRow = next.map((line) => lineName(line, result.dimensions).toLowerCase().includes(term))
    return diff.values.filter(
      (index) => matchHeader[index % maxCols] || matchRow[Math.floor(index / maxCols)],
    )
  }, [diff, term, mode, next, result.dimensions])
  const current = mode === 'values' ? changes.length : mode === 'rows' ? rows : columns
  const pages = Math.ceil(current / size)
  function fieldChange(index: number) {
    const line = mode === 'rows'
    const group = line ? diff.rows : diff.columns
    const added = index < group.add.length
    const at = added ? group.add[index] : group.remove[index - group.add.length]
    const matrix = added ? next : old
    return (
      <div className="lyx-pv-change" key={index} data-direction={added ? 'add' : 'remove'}>
        <span>
          {added ? '新增' : '移除'}
          {line ? '行' : '列'}
        </span>
        <b>{line ? lineName(matrix[at], added ? result.dimensions : dimensions) : header(matrix[0], at)}</b>
        <small>{line ? '第 ' + (at + 1) + ' 行' : columnName(at) + ' 列'}</small>
      </div>
    )
  }
  function existing(offset: number) {
    const row = Math.floor(offset / maxCols),
      col = offset % maxCols
    const y = diff.rows.previous[row],
      x = diff.columns.previous[col]
    const before = old[y]?.[x] ?? ''
    const after = next[row][col]
    const prior = displayCell(previous, y, x, rawAtom(before))
    const updated = displayCell(
      { name: '', rows: next, percentFormats: result.percentFormats },
      row,
      col,
      rawAtom(after),
    )
    const same = prior === updated
    return (
      <div key={offset} className="lyx-pv-change-value">
        <div>
          <strong>{lineName(next[row], result.dimensions)}</strong>
          <small>
            {header(next[0], col)} · {address(y, x)} → {address(row, col)}
          </small>
          <p>
            <del>{(same ? before : prior) || '空白'}</del>
            <ArrowRight size={14} />
            <ins>{(same ? after : updated) || '空白'}</ins>
            {same && before === after && <small>格式变化</small>}
          </p>
        </div>
        <Button
          label={'查看更新后 ' + address(row, col) + ' 的明细'}
          icon={Search}
          onClick={() => {
            close()
            inspect({ row, col })
          }}
        >
          明细
        </Button>
      </div>
    )
  }
  return (
    <Dialog
      title="对比原报表"
      onClose={close}
      wide
      footer={
        <>
          {pages > 1 && (
            <div className="lyx-pv-line lyx-pv-pages">
              <Button
                icon={ChevronLeft}
                label="上一页变化"
                disabled={!page}
                onClick={() => move(page - 1)}
              />
              <small>
                {page + 1} / {pages} 页
              </small>
              <Button
                icon={ChevronRight}
                label="下一页变化"
                disabled={page + 1 >= pages}
                onClick={() => move(page + 1)}
              />
            </div>
          )}
          <Button onClick={close}>返回预览</Button>
        </>
      }
    >
      <div className="lyx-pv-changes">
        <p>
          将「{previous.name}
          」当前内容与本次预览按同名分组和表头对齐。新增或移除的行列单独列出，包含小计和总计。
        </p>
        {diff.values.length + rows + columns === 0 ? (
          <Empty title="汇总内容一致" icon={Check}>
            <p>仍可更新报表设置、顺序和数据关联。</p>
          </Empty>
        ) : (
          <>
            <Tabs
              label="查看变化"
              value={mode}
              onChange={(tab) => {
                move(0)
                switchTo(tab)
              }}
              options={[
                ['values', '数值 ' + diff.values.length],
                ['rows', '行 ' + rows],
                ['columns', '列 ' + columns],
              ]}
            />
            {mode === 'values' && diff.values.length > 8 && (
              <label className="lyx-pv-search">
                <Search size={15} />
                <input
                  aria-label="查找汇总变化"
                  placeholder="按行分组或表头查找"
                  value={query}
                  onChange={(e) => {
                    search(e.currentTarget.value)
                    move(0)
                  }}
                />
              </label>
            )}
            <div className="lyx-pv-detail-list" key={mode + page + query}>
              {!current && <p className="lyx-pv-empty">此处没有匹配的变化。</p>}
              {Array.from({ length: Math.max(0, Math.min(size, current - page * size)) }, (_, i) => {
                const at = page * size + i
                return mode === 'values' ? existing(changes[at]) : fieldChange(at)
              })}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}

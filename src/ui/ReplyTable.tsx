import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Copy, Download, Files, Table2 } from 'lucide-react'
import { warn } from '../core/app'
import { tablesInReply, applyTable, type TableAction } from './reply-table'
import './reply-table.css'

export function ReplyTable({
  thread,
  entry,
  children,
}: {
  thread: string
  entry: string
  children: ReactNode
}) {
  const table = useRef<HTMLTableElement>(null)
  const [layout, measure] = useState({ rows: 0, cols: 0, tables: 0, index: 0 })
  const [saving, set] = useState<TableAction>()
  const working = useRef(false)
  useLayoutEffect(() => {
    const target = table.current
    if (!target) return
    const tables = tablesInReply(target)
    measure({
      rows: Math.max(0, target.rows.length - 1),
      cols: target.rows[0]?.cells.length || 0,
      tables: tables.length,
      index: tables.indexOf(target) + 1,
    })
  }, [entry])
  const run = async (action: TableAction) => {
    if (!table.current || working.current) return
    working.current = true
    set(action)
    try {
      await applyTable(table.current, { thread, entry }, action)
    } catch (e) {
      warn(e)
    } finally {
      set(undefined)
      working.current = false
    }
  }
  const actions: [TableAction, string, string, typeof Copy][] = [
    ['copy', '复制', '复制表格', Copy],
    ['excel', '存为 Excel', '将此表存为 Excel', Download],
    ['edit', '工作簿', '在灵元打开此表', Table2],
  ]
  return (
    <div className="ly-reply-table">
      <div className="table-scroll" tabIndex={0} role="region" aria-label={'表格 ' + layout.index}>
        <table data-ly-grid ref={table}>
          {children}
        </table>
      </div>
      <div
        className="ly-table-actions"
        role="group"
        aria-label={'表格 ' + layout.index + ' 的操作'}
        aria-busy={!!saving}
      >
        <span>
          {layout.rows} 行 · {layout.cols} 列
        </span>
        {actions.map(([id, name, label, Icon]) => (
          <button
            key={id}
            type="button"
            disabled={!!saving}
            aria-label={label}
            title={label}
            onClick={() => void run(id)}
          >
            <Icon size={14} />
            {saving === id ? '处理中' : name}
          </button>
        ))}
      </div>
      {layout.tables > 1 && layout.tables === layout.index && (
        <button type="button" className="ly-table-all" disabled={!!saving} onClick={() => void run('all')}>
          <Files size={14} />
          将这条回复的 {layout.tables} 张表合为工作簿
        </button>
      )}
    </div>
  )
}

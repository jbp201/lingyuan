import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChartNoAxesCombined,
  ChartSpline,
  ClipboardCheck,
  TableProperties,
  ListFilter,
  GitCompareArrows,
  Rows3,
  RefreshCw,
  Unlink,
  X,
  Grid2X2,
  Presentation,
  Check,
  ClipboardPaste,
  Copy,
  Mail,
  ContactRound,
  PenLine,
  Plus,
  Search,
  Sigma,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { Workbook, Worksheet } from '../model'
import { errorText, withoutFence } from '../model'
import { Button, Assistant, Dialog, useCopy, useStudio, Toolstrip, type EditorProps } from '../shared'
import {
  address,
  columnName,
  delimited,
  maxCols,
  maxRows,
  readDelimited,
  sheetName,
  widthOf,
  writeCells,
} from './delimited'
import { calculator, displayCell } from './formula'
import { totalLine } from './generated/types'
import { screenColumns } from './generated/screen'
import { refreshHeader } from './generated/compose'
import { DataAnalysis } from './DataAnalysis'
import type { PivotDraft } from './PivotReport'
import type { MatchDraft } from './MatchTables'
import { usePivotColumns } from './usePivotColumns'
import { metricTitle } from './pivot-fields'
import { MailMerge } from './SheetTools'
import { RangeDialog } from './RangeDialog'
import { parseRange, rangeData, rangeName, rectangle } from './ranges'
import {
  copyPage,
  detachPivot,
  editWorksheet,
  removeWorksheet,
  renamedSource,
  reportStatus,
  sourceIndex,
} from './pivot-workbook'
import './sheet.css'
const CreateDeck = lazy(() => import('../slides/CreateDeck'))
const Figures = lazy(() => import('./figures'))
const PivotReport = lazy(() => import('./PivotReport'))
const MatchTables = lazy(() => import('./MatchTables'))
const StackSheets = lazy(() => import('./stack'))
const Review = lazy(() => import('./generated/Review'))

type Tool =
  | 'review'
  | 'figures'
  | 'presentation'
  | 'analysis'
  | 'match'
  | 'stack'
  | 'pivot'
  | 'pivot-refresh'
  | 'pivot-detail'
  | 'pivot-resume'
  | 'pivot-detach'
  | 'message'
  | 'cards'
  | 'rename'
  | 'delete'
  | 'paste'
  | 'formula'
  | 'assistant'
  | 'search'
  | 'range'
const PrintCards = lazy(() => import('./print-cards'))
const pageSize = 50
const formulaRows = [
  ['合计', 'SUM(A2:A10)'],
  ['平均', 'AVERAGE(A2:A10)'],
  ['条件判断', 'IF(A2>=60,"通过","复核")'],
  ['条件计数', 'COUNTIF(A2:A10,">=60")'],
  ['条件求和', 'SUMIF(A2:A10,"已完成",B2:B10)'],
  ['查找', 'VLOOKUP(A2,B2:C10,2,FALSE)'],
  ['样本标准差', 'STDEV.S(A2:A10)'],
  ['相关系数', 'CORREL(A2:A10,B2:B10)'],
  ['中位数', 'MEDIAN(A2:A10)'],
  ['处理错误', 'IFERROR(B2/A2,0)'],
  ['正弦（输入度数）', 'SIN(RADIANS(A2))'],
  ['极角（度）', 'DEGREES(ATAN2(A2,B2))'],
] as const

export default function SheetEditor({ value: book, change, title, locator, id }: EditorProps<Workbook>) {
  const { notify } = useStudio()
  const copy = useCopy()
  const { sheets, active } = book
  const sheet = sheets[active]
  const { rows } = sheet
  const area = useRef<HTMLDivElement>(null)
  const selectedTab = useRef<HTMLButtonElement>(null)
  const bar = useRef<HTMLInputElement>(null)
  const [row, setRow] = useState(() => {
    const y = locator?.row ?? 1
    return Number.isSafeInteger(y) ? Math.max(0, Math.min(rows.length - 1, maxRows - 1, y - 1)) : 0
  })
  const [col, setColumn] = useState(() => {
    const x = locator?.column ?? 1
    return Number.isSafeInteger(x) && x > 0 && x <= Math.min(maxCols, widthOf(rows)) ? x - 1 : 0
  })
  const [expanded, setExpanded] = useState(0)
  const [tool, setTool] = useState<Tool>()
  const [pendingPivot, rememberPivot] = useState<PivotDraft>()
  const [pendingMatch, rememberMatch] = useState<MatchDraft>()
  const [editing, setEditing] = useState(false)
  const [field, setField] = useState('')
  const [go, setGo] = useState<string | null>(null)
  const [end, setEnd] = useState<[number, number]>()
  const range = rectangle(row, col, end?.[0], end?.[1])
  const rangeLabel = rangeName(range)
  const [query, setQuery] = useState('')
  const [problem, setProblem] = useState('')
  const firstRow = Math.floor(row / pageSize) * pageSize
  const lastRow = Math.min(maxRows, firstRow + pageSize)
  const columns = Math.min(maxCols, Math.max(12, col + 2, widthOf(rows) + 1, expanded))
  const cell = address(row, col)
  const raw = rows[row]?.[col] ?? ''
  const evaluate = useMemo(() => calculator(book), [book])
  const result = evaluate(row, col)
  const pivot = sheet.pivot
  const dimensions = pivot?.recipe.rows.length ?? 0
  usePivotColumns(area, dimensions, columns - dimensions)
  const generated = !!sheet.generated && !pivot
  const sized = useMemo(() => (generated ? screenColumns(sheet) : []), [sheet, generated])
  const repeatHeader = (dimensions > 0 || generated) && firstRow > 0
  function reportHeading(label: string, x: number) {
    if (!pivot?.modified && pivot?.recipe.columns && x >= dimensions) {
      const list = pivot.recipe.metrics
      const name = metricTitle(list[(x - dimensions) % list.length])
      const end = ' · ' + name
      if (label.endsWith(end))
        return (
          <span className="lyx-report-group">
            <small>{label.slice(0, -end.length)}</small>
            <b>{name}</b>
          </span>
        )
    }
    return <span className="lyx-report-heading">{label}</span>
  }
  const canResume =
    !!pendingPivot &&
    pendingPivot.source === active &&
    !pivot &&
    (pendingPivot.sheetId
      ? pendingPivot.sheetId === sheet.sheetId
      : !sheet.sheetId && pendingPivot.sourceName === sheet.name)
  useEffect(() => {
    if (pendingPivot && tool !== 'pivot-resume' && !canResume) rememberPivot(undefined)
  }, [pendingPivot, tool, canResume])
  const source = pivot ? sourceIndex(book, pivot) : -1
  const reports = useMemo(
    () =>
      sheet.sheetId
        ? sheets.flatMap((entry, index) =>
            entry.pivot?.dependencies.includes(sheet.sheetId!) ? [{ entry, index }] : [],
          )
        : [],
    [sheets, sheet.sheetId],
  )
  const subtotals = useMemo(() => new Set(pivot?.layout.subtotals), [pivot])
  const traceable =
    !!pivot &&
    !pivot.stale &&
    !pivot.modified &&
    source >= 0 &&
    row > 0 &&
    col >= pivot.recipe.rows.length &&
    col < (rows[row]?.length ?? 0)
  useEffect(() => {
    selectedTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, sheets.length])
  useLayoutEffect(() => {
    if (!locator || (!locator.row && locator.column === undefined)) return
    // The editor can already be mounted, possibly on a different page of
    // rows, when an export report sends a new absolute cell location.
    if (locator.column !== undefined && (locator.sheet === undefined || locator.sheet === active + 1)) {
      const y = locator.row ?? 1,
        x = locator.column
      if (
        Number.isSafeInteger(y) &&
        y >= 1 &&
        y <= Math.min(rows.length, maxRows) &&
        Number.isSafeInteger(x) &&
        x >= 1 &&
        x <= Math.min(widthOf(rows), maxCols)
      ) {
        setRow(y - 1)
        setColumn(x - 1)
        setEditing(false)
        setGo(null)
        setEnd(undefined)
      }
    }
    const frame = requestAnimationFrame(() => {
      const node = area.current?.querySelector<HTMLElement>('[data-selected="true"]')
      if (locator.column !== undefined) {
        const y = locator.row ?? 1,
          x = locator.column
        const requested =
          Number.isSafeInteger(x) && x > 0 && Number.isSafeInteger(y) && y > 0
            ? address(y - 1, x - 1)
            : undefined
        if (
          !requested ||
          node?.dataset.cell !== requested ||
          (locator.sheet !== undefined && locator.sheet !== active + 1)
        ) {
          notify(
            '无法定位「' + sheet.name + '」的 ' + (requested ?? '指定单元格') + '，请核对工作表与行列。',
            true,
          )
          return
        }
      }
      if (!node) return
      const viewport = area.current?.getBoundingClientRect()
      const bounds = node.getBoundingClientRect()
      const labels = node.closest('tr')?.querySelector('th')?.getBoundingClientRect().right
      // Do not hide the row labels and the first data columns by centring
      // a cell which is already readable. Still bring distant cells into view.
      const readable =
        viewport &&
        bounds.left >= Math.max(labels ?? viewport.left, viewport.left) - 1 &&
        bounds.right <= viewport.right - 2
      node.scrollIntoView({
        block: 'center',
        inline: locator.column === undefined || readable ? 'nearest' : 'center',
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [locator])
  const open = (item: Tool) => {
    setTool(item)
    setField(item === 'rename' ? sheet.name : '')
    setProblem('')
    setEditing(false)
  }
  const close = () => {
    if (tool === 'pivot-resume') rememberPivot(undefined)
    setTool(undefined)
  }
  function resumePivot() {
    if (!canResume || !pendingPivot) return
    const owner = pendingPivot.ownerId
      ? sheets.findIndex((page) => page.sheetId === pendingPivot.ownerId && page.pivot)
      : active
    if (owner < 0) {
      notify('原报表已不存在，请重新选择数据。', true)
      return
    }
    open('pivot-resume')
    if (active !== owner) change({ ...book, active: owner }, 'active-sheet')
  }

  function move(y: number, x: number, focus = true) {
    const nextRow = Math.max(0, Math.min(maxRows - 1, y))
    const nextCol = Math.max(0, Math.min(maxCols - 1, x))
    setRow(nextRow)
    setColumn(nextCol)
    setEditing(false)
    setGo(null)
    setEnd(undefined)
    requestAnimationFrame(() => {
      const target = area.current?.querySelector<HTMLTableCellElement>(
        '[data-cell="' + address(nextRow, nextCol) + '"]',
      )
      if (focus) target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (area.current?.dataset.generated === 'true') {
        if (nextCol === 0) area.current.scrollLeft = 0
        if (nextRow === 0) area.current.scrollTop = 0
      }
    })
  }

  function highlight(y: number, x: number, yEnd: number, xEnd: number) {
    move(y, x)
    if (y !== yEnd || x !== xEnd) setEnd([yEnd, xEnd])
  }
  function showSelection() {
    if (!end) return displayCell(sheet, row, col, result.value)
    try {
      return delimited(rangeData(range, sheet, evaluate, 'display'), '\t', true)
    } catch (e) {
      notify(errorText(e), true)
      return ''
    }
  }
  function replaceSheet(next: Worksheet, group?: string) {
    const size = sheets.reduce(
      (total, sheet, i) =>
        total + (i === active ? next : sheet).rows.reduce((n, line) => n + line.length, 0),
      0,
    )
    if (size > 250000) throw new Error('工作簿超过 25 万格，请拆分后导入。')
    change(editWorksheet(book, refreshHeader(sheet, next)), group)
  }
  function update(values: string[][], group?: string, y = row, x = col) {
    replaceSheet(writeCells(sheet, y, x, values), group)
  }
  function edit(text: string) {
    try {
      update([[text]], active + ':' + cell)
    } catch (e) {
      notify(errorText(e), true)
    }
  }
  function paste(text: string) {
    try {
      const values = text.includes('\t')
        ? readDelimited(text, '\t')
        : text.includes('\n')
          ? readDelimited(text)
          : [[text]]
      update(values)
      close()
      notify('已粘贴 ' + values.length + ' 行，可撤销')
    } catch (e) {
      if (tool) setProblem(errorText(e))
      else notify(errorText(e), true)
    }
  }
  function onKey(event: KeyboardEvent) {
    if (
      event.nativeEvent.isComposing ||
      (event.target instanceof Element && event.target.closest('button'))
    )
      return
    const delta = event.shiftKey ? -1 : 1
    const key = event.key
    if (key === 'Tab' || key === 'Enter') {
      event.preventDefault()
      if (key === 'Tab') move(row, col + delta)
      else move(row + delta, col)
      return
    }
    if (key === 'Escape') {
      event.preventDefault()
      move(row, col)
      return
    }
    if (editing || event.target === bar.current || event.ctrlKey || event.metaKey || event.altKey) return
    const offset: Record<string, [number, number]> = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    }
    if (offset[key]) {
      event.preventDefault()
      move(row + offset[key][0], col + offset[key][1])
      return
    }
    if (key === 'Backspace' || key === 'Delete') {
      event.preventDefault()
      if (end) {
        try {
          update(
            rangeData(range, sheet, evaluate, 'source').map((line) => line.map(() => '')),
            undefined,
            range.top,
            range.left,
          )
        } catch (e) {
          notify(errorText(e), true)
        }
      } else edit('')
      return
    }
    if (key === 'F2' || key.length === 1) {
      event.preventDefault()
      if (key !== 'F2') edit(key)
      setEditing(true)
    }
  }
  function switchSheet(i: number) {
    if (active !== i) change({ ...book, active: i }, 'active-sheet')
    setExpanded(0)
    move(0, 0, false)
  }
  function addSheet() {
    const name = sheetName('工作表 ' + (sheets.length + 1), sheets)
    change({ ...book, sheets: [...sheets, { name, rows: [] }], active: sheets.length })
    move(0, 0, false)
  }
  function duplicateSheet() {
    const size = (page: Worksheet) => page.rows.reduce((sum, line) => sum + line.length, 0)
    if (sheets.reduce((sum, page) => sum + size(page), size(sheet)) > 250000) {
      notify('复制后工作簿会超过 25 万格，请先缩小表格。', true)
      return
    }
    const duplicate = copyPage(sheet, sheets)
    change({ ...book, sheets: [...sheets, duplicate], active: sheets.length })
    move(0, 0, false)
  }
  function rename() {
    const name = field.trim()
    if (
      !name ||
      name !==
        sheetName(
          name,
          sheets.filter((_, i) => i !== active),
        )
    ) {
      setProblem('名称应唯一，不超过 31 字符，且不能包含 \\ / ? * : [ ]。')
      return
    }
    const next = sheets.map((page, i) => ({
      ...page,
      name: i === active ? name : page.name,
      pivot: renamedSource(page, sheet.sheetId, name),
      rows: page.rows.map((line) =>
        line.map((raw) =>
          !raw.startsWith('=')
            ? raw
            : raw.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'!|[\p{L}_$][\p{L}\p{N}_.$]*!/gu, (part) => {
                if (!part.endsWith('!')) return part
                const target = part.startsWith("'")
                  ? part.slice(1, -2).replaceAll("''", "'")
                  : part.slice(0, -1)
                return target.toLowerCase() === sheet.name.toLowerCase()
                  ? "'" + name.replaceAll("'", "''") + "'!"
                  : part
              }),
        ),
      ),
    }))
    change({ ...book, sheets: next })
    close()
  }
  function find() {
    const term = query.trim().toLowerCase()
    if (!term) return
    const cursor = row * maxCols + col
    let first = -1,
      next = -1
    for (let y = 0; y < rows.length && next === -1; y++)
      for (let x = 0; x < rows[y].length; x++) {
        if (
          !rows[y][x].toLowerCase().includes(term) &&
          !displayCell(sheet, y, x, evaluate(y, x).value).toLowerCase().includes(term)
        )
          continue
        const place = y * maxCols + x
        if (first === -1) first = place
        if (place > cursor) {
          next = place
          break
        }
      }
    const hit = next === -1 ? first : next
    if (hit < 0) {
      setProblem('当前工作表没有匹配项。')
      return
    }
    close()
    move(Math.floor(hit / maxCols), hit % maxCols)
  }
  const tools = { book, evaluate, close, title }
  return (
    <div className="lyx-surface lyx-spreadsheet">
      <Toolstrip>
        {sheets.some((s) => s.generated) && (
          <Button icon={ClipboardCheck} onClick={() => open('review')}>
            交付检查
          </Button>
        )}
        <Button icon={ChartNoAxesCombined} onClick={() => open('analysis')} tone="soft">
          分析
        </Button>
        <Button icon={ChartSpline} onClick={() => open('figures')} tone="soft">
          制图
        </Button>
        <Button icon={TableProperties} onClick={() => open('pivot')} tone="soft">
          透视报表
        </Button>
        <Button icon={GitCompareArrows} onClick={() => open('match')} tone="soft">
          {pendingMatch?.id === id ? '继续核对' : '双表核对'}
        </Button>
        {pendingMatch?.id === id && (
          <Button label="清除暂存核对" icon={X} onClick={() => rememberMatch(undefined)} />
        )}
        <Button icon={Rows3} onClick={() => open('stack')}>
          多表汇总
        </Button>
        <Button icon={Presentation} onClick={() => open('presentation')}>
          生成汇报
        </Button>
        <Button icon={Mail} onClick={() => open('message')}>
          批量通知
        </Button>
        <Button icon={ContactRound} onClick={() => open('cards')}>
          名单制卡
        </Button>
        <Button icon={Grid2X2} onClick={() => open('range')}>
          区域
        </Button>
        <Button icon={Sigma} onClick={() => open('formula')}>
          公式
        </Button>
        <Button icon={ClipboardPaste} onClick={() => open('paste')}>
          粘贴数据
        </Button>
        <Button label="查找" icon={Search} onClick={() => open('search')} />
        <Button label="复制选区结果" icon={Copy} onClick={() => void copy(showSelection())} />
        <Button label="清空当前单元格" icon={Trash2} onClick={() => edit('')} />
        <Button icon={Sparkles} className="lyx-tool-push" onClick={() => open('assistant')}>
          表格助手
        </Button>
      </Toolstrip>
      {pivot ? (
        <div className="lyx-pivot-bar" data-attention={pivot.modified || pivot.stale || source < 0}>
          <button
            type="button"
            className="lyx-pivot-source"
            title={source < 0 ? '重新指定来源' : '查看明细表 ' + sheets[source].name}
            onClick={() => (source < 0 ? open('pivot') : switchSheet(source))}
          >
            <strong>{source < 0 ? pivot.sourceName : sheets[source].name}</strong>
            <small>{reportStatus(book, pivot)}</small>
          </button>
          <Button
            icon={ListFilter}
            label="查看当前报表单元格明细"
            disabled={!traceable}
            title={traceable ? '查看此项包含的原始记录' : '请先刷新报表并选中数值区域'}
            onClick={() => open('pivot-detail')}
          >
            明细
          </Button>
          <Button icon={RefreshCw} label="刷新报表" tone="soft" onClick={() => open('pivot-refresh')}>
            刷新
          </Button>
          <Button icon={Unlink} label="转为普通表" onClick={() => open('pivot-detach')} />
        </div>
      ) : (
        (reports.length > 0 || canResume) && (
          <div className="lyx-pivot-links">
            {canResume && (
              <>
                <button type="button" onClick={resumePivot}>
                  返回透视预览
                </button>
                <Button icon={X} label="清除临时报表设置" onClick={() => rememberPivot(undefined)} />
              </>
            )}
            {!!reports.length && <small>关联报表</small>}
            {reports.map(({ entry, index }) => (
              <button key={entry.sheetId} type="button" onClick={() => switchSheet(index)}>
                {entry.name}
                {entry.pivot?.stale ? ' · 待刷新' : ''}
              </button>
            ))}
          </div>
        )
      )}
      <div className="lyx-formula">
        <input
          aria-label="单元格地址或区域"
          title={rangeLabel}
          value={go ?? rangeLabel}
          onFocus={(e) => e.target.select()}
          onBlur={() => setGo(null)}
          onChange={(e) => setGo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const point = parseRange(go ?? rangeLabel)
              if (point) highlight(point.top, point.left, point.bottom, point.right)
              else notify('请输入 A1 或 A1:B10 形式的地址。', true)
            }
          }}
        />
        <span>ƒx</span>
        <input
          ref={bar}
          aria-label="公式与单元格内容"
          value={raw}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={onKey}
          placeholder="输入数值、文本或 =SUM(A2:A10)"
          onPaste={(e) => {
            const text = e.clipboardData.getData('text/plain')
            if (/[\n\t]/.test(text)) {
              e.preventDefault()
              paste(text)
            }
          }}
        />
        <Button icon={Check} label="确认并下移" onClick={() => move(row + 1, col)} />
      </div>
      {result.error && (
        <div role="status" className="lyx-grid-error">
          {cell}　{result.value}　{result.error}
        </div>
      )}
      <div
        className="lyx-grid-scroll"
        data-generated={generated || undefined}
        ref={area}
        onKeyDown={onKey}
        onCopy={(e) => {
          if (!editing) {
            e.preventDefault()
            e.clipboardData.setData('text/plain', showSelection())
          }
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text/plain')
          if (!editing || /[\n\t]/.test(text)) {
            e.preventDefault()
            paste(text)
          }
        }}
      >
        <table
          className="lyx-cells"
          aria-label={sheet.name}
          data-report-axes={dimensions || (generated ? '0' : undefined)}
          data-generated={generated || undefined}
        >
          <thead>
            <tr>
              <th data-pinned={dimensions ? true : undefined}>行</th>
              {Array.from({ length: columns }, (_, x) => (
                <th
                  key={x}
                  style={sized[x]}
                  data-active={x === col}
                  data-report-axis={x < dimensions ? x : undefined}
                  data-pinned={x < dimensions ? true : undefined}
                >
                  {columnName(x)}
                </th>
              ))}
              <th>
                <Button
                  icon={Plus}
                  disabled={columns >= maxCols}
                  label="显示更多列"
                  onClick={() => setExpanded(columns + 8)}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: lastRow - firstRow + Number(repeatHeader) }, (_, i) => {
              const y = repeatHeader && i === 0 ? 0 : firstRow + i - Number(repeatHeader)
              return (
                <tr
                  key={y}
                  data-report-header={(dimensions || generated) && y === 0 ? 'true' : undefined}
                  data-generated-total={(generated && y > 0 && rows[y] && totalLine(rows[y])) || undefined}
                  data-report-row={
                    pivot && !pivot.modified
                      ? y === pivot.layout.totalRow
                        ? 'total'
                        : subtotals.has(y)
                          ? 'subtotal'
                          : undefined
                      : undefined
                  }
                >
                  <th scope="row" data-active={row === y}>
                    {y + 1}
                  </th>
                  {Array.from({ length: columns }, (_, x) => {
                    const name = address(y, x),
                      selected = row === y && col === x
                    const computed = evaluate(y, x)
                    const label = displayCell(sheet, y, x, computed.value)
                    return (
                      <td
                        key={x}
                        data-cell={name}
                        style={sized[x]}
                        data-generated-entry={sized[x] ? 'true' : undefined}
                        data-report-axis={x < dimensions ? x : undefined}
                        data-report-side={
                          pivot &&
                          !pivot.modified &&
                          pivot.layout.totalColumn !== undefined &&
                          x >= pivot.layout.totalColumn &&
                          x < (rows[0]?.length ?? 0)
                            ? 'true'
                            : undefined
                        }
                        tabIndex={selected ? 0 : -1}
                        data-selected={selected}
                        data-range={
                          end && y >= range.top && y <= range.bottom && x >= range.left && x <= range.right
                            ? 'true'
                            : undefined
                        }
                        data-head={y === 0 && rows[0]?.some(Boolean) ? 'true' : undefined}
                        data-error={computed.error ? 'true' : undefined}
                        data-number={typeof computed.value === 'number'}
                        title={computed.error || label}
                        aria-label={name + ' ' + label}
                        onClick={(event) => {
                          if (event.shiftKey) {
                            setEnd([y, x])
                            setEditing(false)
                            return
                          }
                          if (selected) {
                            setEnd(undefined)
                            setEditing(true)
                          } else move(y, x)
                        }}
                        onDoubleClick={() => {
                          setRow(y)
                          setColumn(x)
                          setEditing(true)
                        }}
                      >
                        {selected && editing ? (
                          <input
                            autoFocus
                            aria-label={'编辑 ' + name}
                            value={raw}
                            onChange={(e) => edit(e.target.value)}
                            onBlur={() => setEditing(false)}
                          />
                        ) : dimensions && y === 0 ? (
                          reportHeading(label, x)
                        ) : (
                          label
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="lyx-sheet-bottom">
        <div className="lyx-sheet-tabs">
          {sheets.map((page, index) => (
            <button
              type="button"
              key={index}
              ref={index === active ? selectedTab : undefined}
              aria-pressed={index === active}
              onClick={() => switchSheet(index)}
              onDoubleClick={() => open('rename')}
            >
              {page.name}
            </button>
          ))}
          <Button icon={Plus} label="添加工作表" disabled={sheets.length >= 48} onClick={addSheet} />
          <Button icon={Copy} label="复制工作表" disabled={sheets.length >= 48} onClick={duplicateSheet} />
          <Button icon={PenLine} label="重命名工作表" onClick={() => open('rename')} />
          <Button
            icon={Trash2}
            label="删除工作表"
            disabled={sheets.length === 1}
            onClick={() => open('delete')}
          />
        </div>
        <div className="lyx-inline">
          <Button
            icon={ArrowLeft}
            label="上一组行"
            disabled={firstRow === 0}
            onClick={() => move(firstRow - 50, col)}
          />
          <small>
            {firstRow + 1}–{lastRow}
          </small>
          <Button
            icon={ArrowRight}
            label="下一组行"
            disabled={lastRow >= maxRows}
            onClick={() => move(lastRow, col)}
          />
        </div>
      </div>
      {tool === 'review' && (
        <Suspense fallback={null}>
          <Review
            book={book}
            close={close}
            go={(at) => {
              close()
              if (at.sheet !== active) change({ ...book, active: at.sheet }, 'active-sheet')
              setExpanded(0)
              move(at.row, at.column)
            }}
          />
        </Suspense>
      )}
      {tool === 'presentation' && (
        <Suspense fallback={null}>
          <CreateDeck title={title} book={book} area={end ? rangeLabel : undefined} close={close} />
        </Suspense>
      )}
      {tool === 'figures' && (
        <Suspense fallback={null}>
          <Figures
            book={book}
            evaluate={evaluate}
            selection={end ? range : undefined}
            close={close}
            locate={(y, x) => {
              close()
              highlight(y, x, y, x)
            }}
          />
        </Suspense>
      )}
      {tool === 'range' && (
        <RangeDialog
          {...tools}
          row={row}
          col={col}
          initial={rangeLabel}
          write={replaceSheet}
          highlight={highlight}
          append={(next) => {
            change(next)
            move(0, 0, false)
          }}
        />
      )}
      {tool === 'analysis' && (
        <DataAnalysis
          {...tools}
          col={col}
          append={(next) => {
            change(next)
            move(0, 0, false)
          }}
        />
      )}
      {tool === 'stack' && (
        <Suspense fallback={null}>
          <StackSheets
            book={book}
            id={id}
            title={title}
            selection={end ? range : undefined}
            close={close}
          />
        </Suspense>
      )}
      {tool === 'match' && (
        <Suspense fallback={null}>
          <MatchTables
            book={book}
            title={title}
            id={id}
            selection={end ? range : undefined}
            resume={pendingMatch}
            close={() => {
              rememberMatch(undefined)
              close()
            }}
            locate={(index, y, x, draft) => {
              if (index !== active) change({ ...book, active: index }, 'active-sheet')
              rememberMatch(draft)
              close()
              move(y, x)
            }}
          />
        </Suspense>
      )}
      {(tool === 'pivot' ||
        tool === 'pivot-refresh' ||
        tool === 'pivot-detail' ||
        tool === 'pivot-resume') && (
        <Suspense fallback={null}>
          <PivotReport
            workId={id}
            resume={tool === 'pivot-resume' ? pendingPivot : undefined}
            book={book}
            selection={end ? range : undefined}
            close={close}
            mode={tool === 'pivot' ? 'edit' : tool === 'pivot-detail' ? 'detail' : 'refresh'}
            initial={{ row, col }}
            apply={(next) => {
              rememberPivot(undefined)
              change(next)
              close()
              setExpanded(0)
              move(0, 0, false)
            }}
            locate={(index, sourceRow, column, draft) => {
              if (index !== active) change({ ...book, active: index }, 'active-sheet')
              close()
              rememberPivot(draft)
              move(sourceRow, column)
            }}
          />
        </Suspense>
      )}
      {tool === 'pivot-detach' && pivot && (
        <Dialog
          title="转为普通表"
          onClose={close}
          footer={
            <>
              <Button onClick={close}>取消</Button>
              <Button
                tone="primary"
                onClick={() => {
                  change(detachPivot(book))
                  close()
                }}
              >
                保留结果并解除关联
              </Button>
            </>
          }
        >
          <p>
            保留「{sheet.name}
            」当前单元格和手动修改，移除透视配置。转换后不再跟随明细刷新，本次编辑会话内可以撤销。
          </p>
        </Dialog>
      )}
      {tool === 'cards' && (
        <Suspense fallback={null}>
          <PrintCards
            book={book}
            evaluate={evaluate}
            selection={end ? range : undefined}
            close={close}
            locate={(y, x) => {
              close()
              highlight(y, x, y, x)
            }}
          />
        </Suspense>
      )}
      {tool === 'message' && (
        <MailMerge
          {...tools}
          selection={end ? range : undefined}
          onChange={(message) =>
            change(
              { ...book, sheets: sheets.map((page, i) => (i === active ? { ...page, message } : page)) },
              'message',
            )
          }
        />
      )}
      {tool === 'delete' && (
        <Dialog
          title="删除工作表"
          onClose={close}
          footer={
            <>
              <Button onClick={close}>取消</Button>
              <Button
                tone="danger"
                onClick={() => {
                  change(removeWorksheet(book))
                  close()
                  move(0, 0, false)
                }}
              >
                删除
              </Button>
            </>
          }
        >
          <p>删除「{sheet.name}」会使其他表中引用它的公式失效。可以在当前编辑会话内撤销。</p>
          {!!reports.length && (
            <p>
              受影响的报表会保留上次结果。刷新前需要核对或重新绑定数据来源。涉及{' '}
              {reports.map((item) => item.entry.name).join('、')}。
            </p>
          )}
        </Dialog>
      )}
      {tool === 'rename' && (
        <Dialog
          title="重命名工作表"
          onClose={close}
          footer={
            <Button tone="primary" onClick={rename}>
              保存
            </Button>
          }
        >
          <label className="lyx-field">
            名称
            <input autoFocus value={field} onChange={(e) => setField(e.target.value)} />
          </label>
          {problem && <p className="lyx-error">{problem}</p>}
        </Dialog>
      )}
      {tool === 'paste' && (
        <Dialog
          title={'从 ' + cell + ' 开始粘贴'}
          onClose={close}
          footer={
            <Button disabled={!field} tone="primary" onClick={() => paste(field)}>
              填入工作表
            </Button>
          }
        >
          <label className="lyx-field">
            粘贴 Excel 区域或多行 CSV，会覆盖对应区域
            <textarea autoFocus rows={8} value={field} onChange={(e) => setField(e.target.value)} />
          </label>
          {problem && <p className="lyx-error">{problem}</p>}
        </Dialog>
      )}
      {tool === 'search' && (
        <Dialog
          title="查找值或公式"
          onClose={close}
          footer={
            <Button tone="primary" disabled={!query.trim()} onClick={find}>
              下一处
            </Button>
          }
        >
          <label className="lyx-field">
            当前工作表
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') find()
              }}
            />
          </label>
          {problem && <p className="lyx-error">{problem}</p>}
        </Dialog>
      )}
      {tool === 'formula' && (
        <Dialog title={'向 ' + cell + ' 插入公式'} onClose={close}>
          <p className="lyx-muted">可在公式栏修改引用范围。请避免引用当前单元格。</p>
          <div className="lyx-formula-list">
            {formulaRows.map(([name, example]) => (
              <button
                key={name}
                onClick={() => {
                  edit('=' + example)
                  close()
                  requestAnimationFrame(() => bar.current?.focus())
                }}
              >
                <strong>{name}</strong>
                <code>={example}</code>
              </button>
            ))}
          </div>
          <p className="lyx-muted">
            支持跨表引用、四则运算、幂、百分比和常用函数。三角函数用弧度，ATAN2(x,y)
            先横坐标后纵坐标。无法识别的公式保留为文本，不会执行外部命令。
          </p>
        </Dialog>
      )}
      {tool === 'assistant' && (
        <Assistant
          title={'工作表助手 · ' + cell}
          onClose={close}
          excerpt={
            '工作表 ' +
            sheet.name +
            '，目标单元格 ' +
            cell +
            '。首行与前 20 行样本：\n' +
            delimited(rows.slice(0, 21), '\t')
          }
          choices={[
            '只输出目标单元格的 Excel 公式，以等号开头，无需解释',
            '查找样本中可能的缺失值和异常值',
            '制作一份简短的数据解读报告',
          ]}
          applyLabel={'填入 ' + cell}
          onApply={(reply) => edit(withoutFence(reply))}
        />
      )}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Copy, Download, FileSpreadsheet } from 'lucide-react'
import { safeError, scope } from '../../core/app'
import { copyText } from '../../core/clipboard'
import { platform } from '../../platform'
import { address } from '../../studio/sheets/delimited'
import { Confirm, Modal, Spinner } from '../../ui/primitives'
import type { Rotation, ScanBook, ScanPage, ScanProps } from '../contract'
import { imageVersion } from '../geometry'
import type { Archive } from '../library'
import { outputTitle } from '../marks'
import { arrange, asTsv, bounds, cellId, type Position } from './grid'
import { readCell, readTable, type TablePage } from './read'
import { Review } from './Review'
import type { Grid } from './rulings'
import { SourcePanel } from './SourcePanel'
import './table.css'

interface Props {
  page: ScanPage
  book: ScanBook
  archive: Archive
  openStudio: ScanProps['openStudio']
  close: () => void
}

function current({ archive, book, page }: Props) {
  if (scope() !== archive.scope) return false
  const shelf = archive.snapshot().shelf
  const active = shelf?.books.find((b) => b.id === book.id)?.pages.find((p) => p.id === page.id)
  return (
    !!active && active.maskRevision === page.maskRevision && imageVersion(active) === imageVersion(page)
  )
}

export default function TableDialog(props: Props) {
  const task = useRef<AbortController | null>(null)
  const [source, read] = useState<TablePage>()
  const [status, progress] = useState('')
  const [error, warn] = useState('')
  function cancel() {
    task.current?.abort()
    task.current = null
    progress('')
  }
  async function start(turns: Rotation) {
    if (task.current) return
    const controller = new AbortController()
    const { signal } = controller
    task.current = controller
    warn('')
    try {
      if (!current(props)) throw new Error('扫描页已经变化，请重新打开。')
      const result = await readTable(props.archive.scope, props.page, turns, signal, progress)
      signal.throwIfAborted()
      if (!current(props)) throw new Error('扫描页已经变化，请重新打开。')
      read(result)
    } catch (problem) {
      if (!signal.aborted) warn(safeError(problem))
    } finally {
      if (task.current === controller) {
        task.current = null
        progress('')
      }
    }
  }
  useEffect(() => {
    const leave = () => {
      task.current?.abort()
      props.close()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    void start(0)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', leave)
      task.current?.abort()
      task.current = null
    }
  }, [])
  if (!source)
    return (
      <Modal
        title="识别表格"
        small
        hint="在本机处理当前页，不调用模型。"
        close={() => {
          cancel()
          props.close()
        }}
        foot={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                cancel()
                props.close()
              }}
            >
              {status ? '停止处理' : '返回扫描'}
            </button>
            {!!error && (
              <button type="button" className="btn primary" onClick={() => void start(0)}>
                重试
              </button>
            )}
          </>
        }
      >
        {error ? (
          <p className="lyst-error" role="alert">
            {error}
          </p>
        ) : (
          <p className="lyst-reading" role="status">
            <Spinner />
            {status || '正在准备'}
          </p>
        )}
      </Modal>
    )
  return (
    <Editor
      key={source.rotation}
      {...props}
      source={source}
      rotate={() => void start(((source.rotation + 1) % 4) as Rotation)}
      status={status}
      cancel={cancel}
      error={error}
    />
  )
}

type Draft = { grid: Grid; edits: Map<string, string>; confirmed: Set<string>; header: number }
type Question = { title: string; message: ReactNode; action: string; accept: () => void }
function fresh(grid: Grid, header = 0): Draft {
  return { grid, edits: new Map(), confirmed: new Set(), header: Math.min(header, grid.y.length - 2) }
}
type EditorProps = Props & {
  source: TablePage
  rotate: () => void
  status: string
  error: string
  cancel: () => void
}

function Editor(props: EditorProps) {
  const { source, book, page, error } = props
  const probe = useRef<AbortController | null>(null)
  const [retrying, retryStatus] = useState('')
  const status = props.status || retrying
  useEffect(() => () => probe.current?.abort(), [])
  const [url, setUrl] = useState('')
  useEffect(() => {
    const link = URL.createObjectURL(source.image)
    setUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [source.image])
  const [draft, replace] = useState(() => fresh(source.grid))
  const previous = useRef<Draft[]>([])
  const saved = useRef<Draft | null>(null)
  const { grid, edits, confirmed, header } = draft
  const [at, select] = useState<Position>({ row: 0, col: 0 })
  const [tab, switchTo] = useState<'grid' | 'review'>('grid')
  const [question, ask] = useState<Question>()
  const [busy, save] = useState(false)
  const [feedback, tell] = useState('')
  const [problem, fail] = useState('')
  const { cells: raw, outside } = useMemo(() => arrange(source.source, grid), [source, grid])
  const rows = raw.length,
    cols = raw[0].length
  const position = { row: Math.min(at.row, rows - 1), col: Math.min(at.col, cols - 1) }
  const selected = cellId(position)
  const cells = useMemo(
    () =>
      raw.map((row, r) =>
        row.map((item, c) => {
          const id = cellId({ row: r, col: c })
          return {
            ...item,
            text: item.masked ? '' : (edits.get(id) ?? item.text),
            changed: edits.has(id),
            checked: confirmed.has(id),
          }
        }),
      ),
    [raw, edits, confirmed],
  )
  const pending: Position[] = []
  let hidden = 0
  const output = cells.slice(Math.max(0, header)).map((row, i) =>
    row.map((item, col) => {
      if (item.masked) {
        hidden++
        return ''
      }
      if (item.issue && !item.checked) pending.push({ row: i + Math.max(0, header), col })
      return item.text
    }),
  )
  const empty = !output.some((line) => line.some((s) => s.trim()))
  const acknowledge = () => {
    tell('')
    fail('')
  }
  function change(next: Draft) {
    acknowledge()
    replace(next)
  }
  function relocate(item: Position) {
    select(item)
    acknowledge()
  }
  function update(text?: string) {
    if (cells[position.row][position.col].masked) return
    const next = new Map(edits),
      seen = new Set(confirmed)
    if (text === undefined) {
      next.delete(selected)
      seen.delete(selected)
    } else {
      next.set(selected, text)
      seen.add(selected)
    }
    change({ ...draft, edits: next, confirmed: seen })
  }
  const index = position.row * cols + position.col
  function nextPending() {
    const next =
      pending.find((p) => p.row * cols + p.col > index) ??
      pending.find((p) => cellId(p) !== selected) ??
      pending[0]
    if (next) relocate(next)
  }
  function approve() {
    if (cells[position.row][position.col].masked || position.row < header) return
    change({ ...draft, confirmed: new Set(confirmed).add(selected) })
    if (pending.some((p) => cellId(p) !== selected)) nextPending()
    else if (index + 1 < rows * cols)
      relocate({ row: Math.floor((index + 1) / cols), col: (index + 1) % cols })
  }

  function stopReading() {
    if (!probe.current) return props.cancel()
    probe.current.abort()
    probe.current = null
    retryStatus('')
  }
  async function retry() {
    const item = cells[position.row][position.col]
    if (probe.current || status || item.masked || !current(props)) return
    acknowledge()
    const controller = new AbortController()
    probe.current = controller
    const name = address(position.row, position.col)
    retryStatus('正在本机单独识别 ' + name)
    try {
      const text = await readCell(source, bounds(grid, position), controller.signal)
      if (!current(props) || controller.signal.aborted) return
      if (!text.trim()) tell('此格没有读到文字，可对照原图手动填写。')
      else if (text === item.text) tell('两次结果相同，仍请对照原图核对。')
      else
        ask({
          title: '核对 ' + name + ' 的新结果',
          action: '采用新结果',
          message: (
            <>
              <p>当前内容</p>
              <pre className="lyst-result">{item.text || '（空白）'}</pre>
              <p>单独识别</p>
              <pre className="lyst-result">{text}</pre>
            </>
          ),
          accept: () => update(text),
        })
    } catch (e) {
      if (!controller.signal.aborted) fail(safeError(e))
    } finally {
      if (probe.current === controller) {
        probe.current = null
        retryStatus('')
      }
    }
  }

  function reflow(action: string, accept: () => void) {
    if (edits.size > 0 || confirmed.size > 0) {
      ask({
        title: '重新划分单元格？',
        message: '将重新分配本页文字，当前校对会被重置。原扫描页和已导出的文件保持不变。',
        action,
        accept,
      })
    } else accept()
  }
  function adjust(next: Grid) {
    if (JSON.stringify(next) === JSON.stringify(grid)) return
    reflow('调整网格', () => {
      previous.current = [...previous.current.slice(-11), draft]
      change(fresh(next, header))
    })
  }
  function close() {
    if (status) {
      stopReading()
      return
    }
    if (busy) return
    if (saved.current !== draft && (edits.size || draft.grid !== source.grid || header !== 0)) {
      ask({
        title: '关闭识表？',
        message: '当前校对仅在这里保留。要继续编辑，请先创建工作簿或保存 TSV。',
        action: '放弃并关闭',
        accept: props.close,
      })
    } else props.close()
  }
  async function deliver(kind: 'sheet' | 'copy' | 'save') {
    if (busy || status || empty) return
    acknowledge()
    save(true)
    try {
      if (!current(props)) throw new Error('扫描页或资料空间已经变化，请重新识表。')
      const title =
        outputTitle(book) + ' · 第 ' + (book.pages.findIndex((p) => p.id === page.id) + 1) + ' 页表格'
      const name = title.replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').slice(0, 118) + '.tsv'
      const content = asTsv(output, kind === 'sheet')
      if (kind === 'copy') {
        await copyText(content)
        tell('已复制 ' + output.length + ' 行表格，可粘贴到表格软件。')
      } else {
        const bytes = new TextEncoder().encode('\uFEFF' + content)
        if (kind === 'save') {
          await platform.saveFile(name, 'text/tab-separated-values;charset=utf-8', bytes)
          saved.current = draft
          tell('已保存 ' + output.length + ' 行表格。')
        } else {
          await props.archive.flush()
          if (!current(props)) throw new Error('扫描页或资料空间已经变化，请重新识表。')
          props.openStudio({ kind: 'sheet', title, file: { name, bytes } })
          props.close()
        }
      }
    } catch (e) {
      if ((e as { code?: string })?.code !== 'CANCELLED') fail(safeError(e))
    } finally {
      save(false)
    }
  }
  const locked = busy || !!status
  const summary = output.length + ' 行 × ' + cols + ' 列'
  const prompt = hidden
    ? hidden + ' 格与遮挡重叠，导出时留空。'
    : !source.source.tokens.length
      ? '没有读到文字，请旋转、重新裁切或手动填写。'
      : cols === 1
        ? '只检测到一列，可点“拆列”添加分隔线。'
        : '请核对数字和空白格，公式按文字处理。'
  return (
    <>
      <Modal
        title="识别表格"
        extra="lyst-modal"
        wide
        close={close}
        hint={summary + ' · ' + (source.ruled ? '已检测到表格线' : '按文字位置排格')}
        foot={
          <>
            <div role="status" className={'lyst-status' + (problem || error ? ' lyst-error' : '')}>
              {problem || error || feedback || prompt}
            </div>
            <button
              type="button"
              className="btn"
              disabled={empty || locked}
              onClick={() => void deliver('copy')}
            >
              <Copy size={16} />
              复制 TSV
            </button>
            <button
              type="button"
              className="btn"
              disabled={empty || locked}
              onClick={() => void deliver('save')}
            >
              <Download size={16} />
              保存 TSV
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={empty || locked}
              onClick={() => void deliver('sheet')}
            >
              <FileSpreadsheet size={17} />
              创建工作簿
            </button>
          </>
        }
      >
        {!!status && (
          <div className="lyst-reading" role="status">
            <Spinner />
            {status}
            <button type="button" className="text-btn" onClick={stopReading}>
              停止处理
            </button>
          </div>
        )}
        <div className="lyst-tabs" role="group" aria-label="表格校正方式">
          <button type="button" aria-pressed={tab === 'grid'} onClick={() => switchTo('grid')}>
            校正网格
          </button>
          <button type="button" aria-pressed={tab === 'review'} onClick={() => switchTo('review')}>
            逐格核对{pending.length ? ' · ' + pending.length : ''}
          </button>
        </div>
        {url && (
          <div className="lyst-panels" data-tab={tab} inert={locked}>
            <SourcePanel
              visible={tab === 'grid'}
              url={url}
              grid={grid}
              position={position}
              choose={relocate}
              change={adjust}
              outside={outside}
              reset={() => adjust(source.grid)}
              undo={
                previous.current.length
                  ? () => reflow('撤销调整', () => change(previous.current.pop()!))
                  : undefined
              }
              rotate={() => reflow('旋转副本', props.rotate)}
            />
            <Review
              visible={tab === 'review'}
              url={url}
              aspect={source.source.aspect}
              cells={cells}
              grid={grid}
              position={position}
              choose={relocate}
              header={header}
              setHeader={(header) => change({ ...draft, header })}
              pending={pending}
              next={nextPending}
              approve={approve}
              retry={() => void retry()}
              update={update}
            />
          </div>
        )}
      </Modal>
      {question && (
        <Confirm
          title={question.title}
          action={question.action}
          close={() => ask(undefined)}
          confirm={question.accept}
        >
          {question.message}
        </Confirm>
      )}
    </>
  )
}

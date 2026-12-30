import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  File,
  FileText,
  ListStart,
  MessageSquareText,
  Presentation,
  Search,
  Table2,
  X,
} from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import {
  matching,
  Projection,
  stateName,
  type Destination,
  type Filter,
  type OutlineProps,
  type Turn,
} from './model'
import { positionDialog } from './position'

type Props = {
  entries: OutlineProps['entries']
  frame: HTMLDivElement
  here?: string
  visit: (where: Destination) => void
  back?: () => void
  latest: () => void
  close: () => void
}
type RowProps = { item: Turn; current: boolean; visit: Props['visit']; term: string }
const timeOf = (at: number) => {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime())) return ''
  return (
    d.getMonth() +
    1 +
    '/' +
    d.getDate() +
    ' ' +
    String(d.getHours()).padStart(2, '0') +
    ':' +
    String(d.getMinutes()).padStart(2, '0')
  )
}
const pageSize = (n: number) => Math.ceil(n / Math.max(1, Math.ceil(n / 20))) || 1
const heading = (item: Turn): Destination => ({ id: item.question, part: 'question' })

const Item = memo(function Item({ item, current, visit, term }: RowProps) {
  const reply = item.answer
  const state = item.state
  const live = state === 'running' || state === 'review'
  const problem = state === 'failed' || state === 'stopped'
  const jumpAnswer = () => {
    if (reply) visit({ id: reply, part: problem ? 'problem' : 'answer' })
  }
  return (
    <li className="lyto-item" data-current={current} data-state={state}>
      <button
        type="button"
        className="lyto-heading"
        data-lyto-order={item.order}
        aria-current={current ? 'location' : undefined}
        aria-label={'第 ' + item.order + ' 轮，定位提问，' + item.title}
        onClick={() => visit(heading(item))}
      >
        <span className="lyto-number">{item.order}</span>
        <b>{item.title}</b>
        {current ? <span className="lyto-reading">阅读处</span> : <time>{timeOf(item.time)}</time>}
      </button>
      {state === 'done' && reply ? (
        <button
          type="button"
          className="lyto-reply"
          onClick={jumpAnswer}
          aria-label={'定位第 ' + item.order + ' 轮回答'}
        >
          <span>{item.reply || '查看回答'}</span>
        </button>
      ) : (
        state !== 'done' && (
          <button
            type="button"
            className="lyto-status"
            disabled={!reply}
            aria-label={
              stateName[state] + '，第 ' + item.order + ' 轮' + (item.issue ? '，' + item.issue : '')
            }
            onClick={jumpAnswer}
          >
            {live ? <span className="lyto-dot" /> : <AlertCircle size={13} />}
            <span>
              {stateName[state]}
              {item.issue ? ' · ' + item.issue : ''}
            </span>
            {reply && <ArrowUpRight size={13} />}
          </button>
        )
      )}
      {!!item.deliveries.length && (
        <div className="lyto-files">
          {item.deliveries.map((d) => {
            const Icon =
              d.type === '演示'
                ? Presentation
                : d.type === '工作簿'
                  ? Table2
                  : d.to.part === 'files'
                    ? File
                    : FileText
            const child =
              term &&
              d.names?.find(
                (n) =>
                  n !== d.name &&
                  n.normalize('NFKC').toLowerCase().includes(term.trim().normalize('NFKC').toLowerCase()),
              )
            const display = child ? child + ' · ' + d.name : d.name
            return (
              <button
                key={d.to.part + '-' + ('index' in d.to ? d.to.index : 0)}
                type="button"
                title={'定位原交付卡片 · ' + display}
                aria-label={'定位第 ' + item.order + ' 轮交付，' + d.type + '，' + display}
                onClick={() => visit(d.to)}
              >
                <Icon size={15} />
                <span>{display}</span>
                <small>{d.type}</small>
                <ArrowUpRight size={14} />
              </button>
            )
          })}
        </div>
      )}
    </li>
  )
})

export default function Directory({ entries, frame, here, visit, back, latest, close }: Props) {
  const [projection] = useState(() => new Projection())
  const action = useRef(visit)
  useLayoutEffect(() => {
    action.current = visit
  }, [visit])
  const goTo = useCallback((where: Destination) => action.current(where), [])
  const index = useMemo(() => projection.read(entries), [projection, entries])
  const at = index.rows.findIndex((t) => t.question === here || (!!here && t.answer === here))
  const [filter, pick] = useState<Filter>('all')
  const [term, query] = useState('')
  const rows = useMemo(() => matching(index, filter, term), [index, filter, term])
  const [size] = useState(() => pageSize(index.rows.length))
  const [start, setStart] = useState(
    () => Math.floor(Math.max(0, at < 0 ? index.rows.length - 1 : at) / size) * size,
  )
  const lastPage = Math.floor(Math.max(0, rows.length - 1) / size) * size
  const first = Math.min(start, lastPage)
  const list = useRef<HTMLOListElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [cursor, setCursor] = useState<{ order: number | undefined; focus: boolean }>(() => ({
    order: index.rows[at]?.order ?? index.rows.at(-1)?.order,
    focus: false,
  }))
  const page = rows.slice(first, first + size)
  const groups = [
    ['all', '全部', index.rows.length],
    ['files', '有交付', index.files],
    ['pending', '未完成', index.pending],
  ] as const
  useLayoutEffect(() => {
    if (root.current) return positionDialog(frame, root.current)
  }, [frame])
  // Re-centre only on an explicit command or the first open. Status or
  // streaming deltas must never move a reader in either scroll container.
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => {
      const box = list.current
      if (!box) return
      const active = box.querySelector<HTMLButtonElement>('[data-lyto-order="' + cursor.order + '"]')
      if (!active) {
        box.scrollTop = 0
        return
      }
      if (cursor.focus) active.focus({ preventScroll: true })
      const row = active.closest('li')?.getBoundingClientRect() ?? active.getBoundingClientRect()
      const view = box.getBoundingClientRect()
      if (!cursor.focus || row.top < view.top || row.bottom > view.bottom)
        box.scrollTop += row.top - view.top - Math.max(4, (view.height - row.height) / 2)
    })
    return () => cancelAnimationFrame(id)
  }, [cursor])
  function reset(kind: Filter, text: string) {
    pick(kind)
    query(text)
    setStart(0)
    setCursor({ order: undefined, focus: false })
  }
  function focus(i: number) {
    const item = rows[i]
    if (!item) return
    if (i < first || i >= first + size) setStart(Math.floor(i / size) * size)
    setCursor({ order: item.order, focus: true })
  }
  function key(e: KeyboardEvent<HTMLButtonElement | HTMLOListElement | HTMLInputElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
      return
    const input = e.target === field.current
    if (input) {
      if (!rows.length || !['Enter', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Enter' && rows.length === 1) visit(heading(rows[0]))
      else focus(0)
      return
    }
    const item = (e.target as Element).closest('li')?.querySelector<HTMLButtonElement>('[data-lyto-order]')
    if (!item) return
    const i = rows.findIndex((t) => t.order === Number(item.dataset.lytoOrder))
    if (i < 0) return
    const to: Record<string, number> = {
      ArrowUp: i - 1,
      ArrowDown: i + 1,
      Home: 0,
      End: rows.length - 1,
      PageUp: i - size,
      PageDown: i + size,
    }
    if (!Object.hasOwn(to, e.key)) return
    e.preventDefault()
    e.stopPropagation()
    focus(Math.max(0, Math.min(rows.length - 1, to[e.key])))
  }
  function move(delta: number) {
    const next = Math.max(0, Math.min(lastPage, first + delta * size))
    setStart(next)
    setCursor({ order: undefined, focus: false })
  }
  return (
    <Modal
      title="对话目录"
      extra="lyto-dialog"
      close={close}
      foot={
        <>
          {back ? (
            <button className="btn" type="button" onClick={back}>
              <CornerUpLeft size={15} />
              回到阅读处
            </button>
          ) : (
            <button
              className="btn"
              type="button"
              onClick={() => {
                if (index.rows.length) visit(heading(index.rows[0]))
              }}
              disabled={!index.rows.length}
            >
              <ListStart size={16} />
              第一轮
            </button>
          )}
          <button className="btn primary" type="button" onClick={latest}>
            <ArrowDown size={15} />
            回到最新
          </button>
        </>
      }
    >
      <div className="lyto-content" ref={root}>
        <div className="lyto-find">
          <Search size={16} />
          <input
            ref={field}
            type="text"
            aria-label="筛选提问或交付"
            placeholder="提问开头、文件名或 #轮号"
            maxLength={100}
            autoComplete="off"
            value={term}
            onChange={(e) => reset(filter, e.target.value)}
            onKeyDown={key}
          />
          {term && (
            <IconButton
              label="清除筛选文字"
              icon={X}
              size={15}
              onClick={() => {
                reset(filter, '')
                field.current?.focus()
              }}
            />
          )}
        </div>
        <div className="lyto-tabs" role="group" aria-label="轮次筛选">
          {groups.map(([kind, label, count]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kind === filter}
              disabled={!count && filter !== kind}
              onClick={() => reset(kind, term)}
            >
              {label} <span>{count}</span>
            </button>
          ))}
        </div>
        <div className="lyto-tools">
          <small role="status">
            {rows.length > size
              ? first + 1 + '–' + (first + page.length) + ' / ' + rows.length + ' 轮'
              : rows.length + ' 轮'}
            {index.hidden ? ' · 已略过受限消息' : ''}
          </small>
          {rows.length > size && (
            <div className="lyto-nav">
              <IconButton
                label="较早的轮次"
                icon={ChevronLeft}
                size={17}
                disabled={first === 0}
                onClick={() => move(-1)}
              />
              <IconButton
                label="较新的轮次"
                icon={ChevronRight}
                size={17}
                disabled={first + size >= rows.length}
                onClick={() => move(1)}
              />
            </div>
          )}
        </div>
        {rows.length ? (
          <ol className="lyto-list" ref={list} aria-label="按提问顺序排列" onKeyDown={key}>
            {page.map((item) => (
              <Item
                key={item.question}
                item={item}
                current={index.rows[at] === item}
                visit={goTo}
                term={term}
              />
            ))}
          </ol>
        ) : (
          <div className="lyto-empty">
            <MessageSquareText size={22} />
            <p>{term ? '没有匹配的提问或交付' : '没有符合条件的轮次'}</p>
            <button className="text-btn" type="button" onClick={() => reset('all', '')}>
              显示全部
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}

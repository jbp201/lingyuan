import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, Search, X, Pin, PinOff } from 'lucide-react'
import { data, newChat, scope, show, useUI, short } from '../core/app'
import { Modal, Spinner } from './primitives'
import { hub } from '../sync/coordinator'
import { visibleThreads } from '../sync/paths'
import { baseIndex, find, groups, moreIndex, type Group, type Result } from './search-index'
import './search.css'
import { pinKey, togglePin, useHomePins } from './pins'

function Painted({ text, query }: { text: string; query: string }) {
  const token = query.replace(/^[/>]/, '').trim().toLowerCase().split(/\s+/)[0]
  const at = token ? text.toLowerCase().indexOf(token) : -1
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + token.length)}</mark>
      {text.slice(at + token.length)}
    </>
  )
}
export function SearchAll() {
  const within = useUI((s) => s.searchWithin)
  const [threads] = useState(() => visibleThreads(data().threads, hub().peers, within))
  const current = threads.find((t) => t.id === within)
  const [query, set] = useState('')
  const term = useDeferredValue(query)
  const [group, filter] = useState<Group>('全部')
  const [active, move] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const [base] = useState(baseIndex)
  const [more, add] = useState<Result[]>()
  const busy = !current && !more
  const area = useRef<HTMLDivElement>(null)
  const filters = useRef<HTMLDivElement>(null)
  const close = () => show({ search: false, searchWithin: undefined })
  useEffect(() => {
    const owner = scope()
    let live = true
    if (!current)
      void moreIndex(owner)
        .then((list) => {
          if (live && owner === scope()) add(list)
        })
        .catch(() => {
          if (live) add([])
        })
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => {
      live = false
      cancelAnimationFrame(frame)
    }
  }, [current])
  const rows = useMemo(
    () => find(term, group, current?.id, [...base, ...(more || [])], threads),
    [term, group, current, base, more, threads],
  )
  const choice = Math.max(0, Math.min(rows.length - 1, active))
  const pins = useHomePins()
  const itemKey = pinKey(rows[choice])
  const selectedGroup = term.startsWith('/') ? '技能' : term.startsWith('>') ? '工具' : group
  useEffect(() => {
    const box = filters.current
    const active = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!active || !box) return
    const edge = box.getBoundingClientRect(),
      b = active.getBoundingClientRect()
    if (b.right > edge.right) box.scrollLeft += b.right - edge.right
    if (b.left < edge.left) box.scrollLeft -= edge.left - b.left
  }, [selectedGroup, current])
  const jump = (index: number) => {
    if (!rows.length) return
    const value = (index + rows.length) % rows.length
    move(value)
    area.current?.querySelector('#ly-result-' + value)?.scrollIntoView({ block: 'nearest' })
  }
  const reset = () => {
    move(0)
    area.current?.scrollTo({ top: 0 })
  }
  const open = (item?: Result) => {
    if (!item) return
    close()
    item.open()
  }
  return (
    <Modal title={current ? '在当前对话中搜索' : '搜索与跳转'} close={close} extra="ly-find">
      <div className="ly-find-top">
        <div className="search-box">
          <Search size={18} />
          <input
            ref={input}
            autoFocus
            role="combobox"
            aria-expanded={true}
            aria-controls="ly-results"
            aria-label={current ? '搜索当前对话' : '全局搜索'}
            aria-activedescendant={rows.length ? 'ly-result-' + choice : undefined}
            placeholder={current ? '搜索消息和附件名' : '搜对话、作品、草稿和工具…'}
            value={query}
            onChange={(e) => {
              set(e.target.value)
              reset()
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
                e.preventDefault()
                if (itemKey && query === term && !e.repeat) togglePin(itemKey)
                return
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                jump(choice + (e.key === 'ArrowDown' ? 1 : -1))
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                const exact =
                  term === query
                    ? rows[choice]
                    : find(query, group, current?.id, [...base, ...(more || [])], threads)[0]
                open(exact)
              }
            }}
          />
          {query && (
            <button
              className="icon-btn"
              aria-label="清空搜索"
              onClick={() => {
                set('')
                reset()
                input.current?.focus()
              }}
            >
              <X size={15} />
            </button>
          )}
          {busy && <Spinner />}
        </div>
        {current ? (
          <div className="ly-find-within">
            <b>{short(current.title, 42)}</b>
            <button
              className="text-btn"
              onClick={() => {
                show({ searchWithin: undefined })
                reset()
              }}
            >
              搜索全部
            </button>
          </div>
        ) : (
          <div className="ly-find-filters" ref={filters}>
            {groups.map((key) => (
              <button
                key={key}
                aria-pressed={
                  key === (term.startsWith('/') ? '技能' : term.startsWith('>') ? '工具' : group)
                }
                onClick={() => {
                  filter(key)
                  set((q) => q.replace(/^[/>]/, ''))
                  reset()
                  input.current?.focus()
                }}
              >
                {key}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="ly-find-results" id="ly-results" role="listbox" aria-label="搜索结果" ref={area}>
        {rows.map((item, i) => {
          const Icon = item.icon
          const key = pinKey(item)
          const fixed = key && pins.includes(key)
          const title = fixed
            ? '从首页取消'
            : key?.startsWith('thread/') && key.split('/').length === 3
              ? '固定消息到首页'
              : '固定到首页'
          return (
            <div key={item.group + item.key} className="ly-result-line" role="presentation">
              <button
                id={'ly-result-' + i}
                type="button"
                role="option"
                aria-selected={i === choice}
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse') move(i)
                }}
                onClick={() => open(item)}
              >
                <span className="ly-find-glyph" data-kind={item.group}>
                  <Icon size={17} />
                </span>
                <span className="row-data">
                  <strong>
                    <Painted text={item.title} query={term} />
                  </strong>
                  <small>
                    <Painted text={item.note} query={term} />
                  </small>
                </span>
                <small className="ly-find-label">{item.group}</small>
                {i === choice && <CornerDownLeft size={14} className="ly-find-enter" />}
              </button>
              {key && (
                <button
                  className="ly-result-pin"
                  type="button"
                  title={title}
                  aria-pressed={!!fixed}
                  aria-label={title + ' · ' + item.title}
                  onClick={() => togglePin(key)}
                >
                  {fixed ? <PinOff size={15} /> : <Pin size={15} />}
                </button>
              )}
            </div>
          )
        })}
        {!busy && !rows.length && (
          <div className="ly-find-empty">
            <Search size={22} />
            <strong>没有找到匹配的记录</strong>
            <span>试试更短的词，或更换搜索范围。</span>
            {query.trim() && !current && (
              <button
                className="btn sm"
                onClick={() => {
                  close()
                  newChat(query.trim())
                }}
              >
                把搜索内容带入新对话
              </button>
            )}
          </div>
        )}
      </div>
      <div className="ly-find-bottom">
        <span>{rows.length === 100 ? '显示前 100 条' : rows.length + ' 项'} · 仅搜索本机</span>
        <span>{current ? '↑ ↓ 选择 · Enter 定位' : '/ 调用技能　> 找工具　↑ ↓ 选择'}</span>
        {itemKey && <span>Ctrl + D 固定</span>}
      </div>
    </Modal>
  )
}

import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  FolderPlus,
  Pin,
  PinOff,
  Search,
  X,
} from 'lucide-react'
import { scope, safeError, useData } from '../core/app'
import { baseIndex, moreIndex, type Result } from './search-index'
import { chatTiles, pinKey, setPins } from './pins'
import { IconButton, Modal, Spinner, errorCaption } from './primitives'
import { useTasks } from './useTasks'
import './pins.css'

export function useHomeLibrary(enabled: boolean) {
  const [index, fill] = useState<Result[]>()
  useEffect(() => {
    if (!enabled) return
    const owner = scope()
    let live = true,
      loadId = 0
    const load = () => {
      const id = ++loadId
      void moreIndex(owner)
        .then((rows) => {
          if (live && owner === scope() && loadId === id) fill(rows)
        })
        .catch(() => {
          if (live) fill([])
        })
    }
    const timer = setTimeout(load, 100)
    const events = [
      'lingyuan:studio-changed',
      'lingyuan:board-change',
      'lingyuan:transcript-saved',
      'lingyuan:study-changed',
    ]
    for (const event of events) window.addEventListener(event, load)
    return () => {
      live = false
      clearTimeout(timer)
      for (const event of events) window.removeEventListener(event, load)
    }
  }, [enabled])
  return index
}

type Props = { pins: string[]; more?: Result[]; manage: boolean; close: () => void; hide?: boolean }
const segment = (item: Result) =>
  item.group === '作品'
    ? item.note.split(' · ')[0]
    : item.group === '对话' && item.key.split('/').length === 3
      ? '消息'
      : item.group
const filters = ['全部', '对话', '作品', '项目', '笔记', '日程', '模板']
export default function HomePins({ pins, more, manage, close, hide }: Props) {
  const notes = useData((d) => d.notes),
    projects = useData((d) => d.projects),
    forms = useData((d) => d.taskForms)
  const chats = useTasks()
  const [open, expand] = useState(false)
  const local = useMemo(() => baseIndex().filter((it) => pinKey(it)), [notes, projects, forms])
  const options = useMemo(() => {
    const store = new Map<string, Result>()
    for (const item of [...local, ...(more || []), ...chatTiles(chats, pins)]) store.set(item.key, item)
    return store
  }, [pins, more, local, chats])
  const valid = pins.map((key) => options.get(key)).filter((item): item is Result => !!item)
  return (
    <>
      {!!valid.length && !hide && (
        <nav className="ly-home-forms ly-pin-rail" aria-label="首页固定项">
          <span>
            <Pin size={14} />
            固定
          </span>
          {valid.slice(0, open ? valid.length : 4).map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.key}
                onClick={item.open}
                title={segment(item) + ' · ' + item.title}
                aria-label={item.title}
              >
                <Icon size={15} />
                <span>{item.title}</span>
              </button>
            )
          })}
          {valid.length > 4 && (
            <button className="ly-pin-more" aria-expanded={open} onClick={() => expand(!open)}>
              {open ? '收起' : '另 ' + (valid.length - 4) + ' 项'}
              {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
        </nav>
      )}
      {manage && <Manager original={pins} options={options} loading={more === undefined} close={close} />}
    </>
  )
}

function Manager({
  original,
  options,
  loading,
  close,
}: {
  original: string[]
  options: Map<string, Result>
  loading: boolean
  close: () => void
}) {
  const [pins, change] = useState(original)
  const [filter, choose] = useState('全部')
  const [search, find] = useState('')
  const [count, more] = useState(36)
  const [saving, wait] = useState(false)
  const [error, fail] = useState('')
  const term = useDeferredValue(search)
  const available = useMemo(() => {
    const keywords = term.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    return Array.from(options.values())
      .filter((item) => {
        if (filter !== '全部' && item.group !== filter) return false
        const haystack = [item.title, item.group, item.note, item.words].join(' ').toLocaleLowerCase()
        return keywords.every((k) => haystack.includes(k))
      })
      .sort((a, b) => (b.at || 0) - (a.at || 0))
  }, [term, options, filter])
  const reorder = (i: number, step: number) => {
    const next = pins.slice()
    const [moving] = next.splice(i, 1)
    next.splice(i + step, 0, moving)
    change(next)
  }
  const remove = (k: string) => change(pins.filter((v) => v !== k))
  const save = async () => {
    wait(true)
    try {
      await setPins(pins)
      close()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      wide
      extra="ly-pin-manager"
      title="管理首页固定项"
      hint="直接回到一份作品、一条消息或一个项目。还可以在搜索结果旁点图钉。"
      close={() => {
        if (!saving) close()
      }}
      foot={
        <>
          <button className="btn" disabled={saving} onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : <Check size={16} />}保存固定项
          </button>
        </>
      }
    >
      <div className="ly-pin-panel">
        <div className="ly-pin-selected">
          <header>
            <b>首页顺序</b>
            <small>{pins.length} 项</small>
          </header>
          <small>前 4 项直接显示，其他项目可展开。取消固定会保留原件。</small>
          <div className="ly-pin-list">
            {pins.map((key, i) => {
              const item = options.get(key)
              const title = item?.title || (loading ? '读取中…' : '暂不可用')
              return (
                <div className="ly-pin-chosen" key={key}>
                  <span className="ly-pin-index">{i + 1}</span>
                  <span className="row-data">
                    <strong title={title}>{title}</strong>
                    <small>{item ? segment(item) : '未找到原件或相关设备'}</small>
                  </span>
                  <IconButton
                    icon={ArrowUp}
                    label={'上移 · ' + title}
                    disabled={i === 0}
                    onClick={() => reorder(i, -1)}
                    size={14}
                  />
                  <IconButton
                    icon={ArrowDown}
                    label={'下移 · ' + title}
                    disabled={i === pins.length - 1}
                    onClick={() => reorder(i, 1)}
                    size={14}
                  />
                  <IconButton icon={X} label={'移除 · ' + title} onClick={() => remove(key)} size={14} />
                </div>
              )
            })}
            {!pins.length && (
              <div className="ly-pin-empty">
                <FolderPlus size={21} />
                <small>选择你经常打开的工作。</small>
              </div>
            )}
          </div>
        </div>
        <div className="ly-pin-library">
          <div className="search-box">
            <Search size={16} />
            <input
              type="search"
              aria-label="查找可固定的工作"
              value={search}
              onChange={(e) => {
                find(e.target.value)
                more(36)
              }}
              placeholder="按名称或类别查找"
            />
          </div>
          <div className="categories" role="group" aria-label="选择首页入口类别">
            {filters.map((kind) => (
              <button
                data-active={filter === kind}
                key={kind}
                onClick={() => {
                  choose(kind)
                  more(36)
                }}
              >
                {kind}
              </button>
            ))}
          </div>
          <div className="ly-pin-list">
            {available.slice(0, count).map((item) => {
              const Icon = item.icon
              const pinned = pins.includes(item.key)
              return (
                <button
                  key={item.key}
                  aria-pressed={pinned}
                  title={item.title}
                  onClick={() => (pinned ? remove(item.key) : change([...pins, item.key]))}
                >
                  <Icon size={16} />
                  <span className="row-data">
                    <strong>{item.title}</strong>
                    <small>
                      {item.note.startsWith(segment(item)) ? item.note : segment(item) + ' · ' + item.note}
                    </small>
                  </span>
                  {pinned ? <PinOff size={15} /> : <Pin size={15} />}
                </button>
              )
            })}
            {available.length > count && (
              <button className="text-btn" onClick={() => more((n) => n + 36)}>
                再显示一组
              </button>
            )}
            {loading && <Spinner />}
            {!loading && !available.length && (
              <div className="ly-pin-empty">
                <small>没有符合条件的内容。</small>
              </div>
            )}
          </div>
        </div>
      </div>
      {errorCaption(error)}
    </Modal>
  )
}

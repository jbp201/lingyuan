import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  AudioLines,
  AtSign,
  BookOpen,
  Check,
  ChevronRight,
  Code2,
  CornerDownLeft,
  FileText,
  Filter,
  MessageCircle,
  Pin,
  Search,
  X,
} from 'lucide-react'
import { safeError, short, when } from '../../core/app'
import { selected } from '../../core/material'
import type { Attachment } from '../../core/types'
import MaterialPreview from '../../ui/MaterialPreview'
import { Modal, Spinner, errorCaption } from '../../ui/primitives'
import { kinds, records, suggestions, textOf, type Source, type Group } from './catalog'
import { placeAt, quotation } from './find'
import { stillHere, type Session } from './useMention'
import './quote.css'

type Props = {
  session: Session
  area: RefObject<HTMLTextAreaElement | null>
  keys: RefObject<((key: string) => void) | undefined>
  finish: (result?: ReturnType<typeof placeAt>) => void
}
const icons = { 笔记: BookOpen, 作品: FileText, 回复: MessageCircle, 代码: Code2, 文字稿: AudioLines }

function measure(area: HTMLTextAreaElement, panel: HTMLElement) {
  const space = window.visualViewport
  const top = space?.offsetTop || 0
  const height = space?.height || innerHeight
  const width = space?.width || innerWidth
  const rect = area.getBoundingClientRect()
  if (!rect.width) {
    panel.style.visibility = 'hidden'
    return
  }
  panel.style.visibility = 'visible'
  const start = area.closest('.compose-shell')?.getBoundingClientRect() ?? rect
  const upper = start.top - top - 11,
    lower = height + top - start.bottom - 11
  const up = upper >= Math.min(290, height * 0.44) || upper > lower
  const y = up ? Math.max(120, start.top - 6) : Math.min(top + height - 120, start.bottom + 6)
  const w = Math.min(484, width - 20, Math.max(285, start.width))
  const x = Math.max(10, Math.min(width - w - 10, start.left))
  const h = Math.max(120, Math.min(382, up ? upper : lower))
  Object.assign(panel.style, {
    width: w + 'px',
    left: x + 'px',
    top: y + 'px',
    transform: up ? 'translateY(-100%)' : 'none',
    maxHeight: h + 'px',
  })
}

export default function Chooser({ session, area, keys, finish }: Props) {
  const [base] = useState(() => records(session.project))
  const [works, add] = useState<Source[]>([])
  const [pending, wait] = useState(true)
  const [wide, open] = useState(session.browser)
  const [search, find] = useState(session.query)
  const [kind, filter] = useState<Group>('全部')
  const [limit, more] = useState(50)
  const [loading, load] = useState('')
  const [failure, fail] = useState('')
  const [sourceIssue, alert] = useState('')
  const [focus, move] = useState(0)
  const [reading, read] = useState<{ item: Source; file: Attachment }>()
  const placed = useRef<ReturnType<typeof placeAt> | undefined>(undefined)
  const alive = useRef(true)
  const panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const term = wide ? search : session.query
  const choices = useMemo(
    () => suggestions([...base.rows, ...works], term, wide ? kind : '全部'),
    [base, works, term, wide, kind],
  )
  // Load the local summary index before enabling keyboard selection. A title match
  // from that index can rank above a recent message.
  const shown = pending ? [] : choices.slice(0, wide ? limit : 6)
  const active = Math.min(focus, Math.max(0, shown.length - 1))
  const filters = kinds.filter((g) => g !== '本项目' || !!session.project)
  useEffect(() => {
    alive.current = true
    let live = true
    void Promise.allSettled([
      import('../../studio/library')
        .then((m) => m.listStudioItems(base.owner))
        .then((items) => base.extend(items)),
      import('../../listen/references').then((m) => m.mentions(base.owner)),
    ])
      .then((results) => {
        if (!live) return
        add(results.flatMap((t) => (t.status === 'fulfilled' ? t.value : [])))
        const failure = results.find((t) => t.status === 'rejected')
        if (failure?.status === 'rejected') alert(safeError(failure.reason))
      })
      .catch((e) => {
        if (live) alert(safeError(e))
      })
      .finally(() => {
        if (live) wait(false)
      })
    return () => {
      alive.current = false
      live = false
    }
  }, [base])
  useLayoutEffect(() => {
    if (wide || reading) return
    const node = panel.current,
      entry = area.current
    if (!node || !entry) return
    const screen = window.visualViewport
    const update = () => measure(entry, node)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(entry)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    screen?.addEventListener('resize', update)
    screen?.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
      screen?.removeEventListener('resize', update)
      screen?.removeEventListener('scroll', update)
    }
  }, [area, wide, reading])
  useLayoutEffect(() => {
    more(50)
    move(0)
    if (list.current) list.current.scrollTop = 0
  }, [term, kind, wide])
  const pick = async (item: Source) => {
    if (loading) return
    fail('')
    load(item.key)
    try {
      const file = await textOf(item)
      if (!alive.current || !stillHere(session)) return
      read({ item, file })
    } catch (error) {
      fail(safeError(error))
    } finally {
      load('')
    }
  }
  const browse = () => {
    find(session.query)
    open(true)
  }
  const keyPress = (key: string) => {
    if (loading || reading || pending) return
    if (key === 'Enter' || key === 'Tab') {
      if (shown[active]) void pick(shown[active])
      else if (!wide) browse()
      return
    }
    const n = shown.length
    if (!n) return
    const index = (active + (key === 'ArrowDown' ? 1 : n - 1)) % n
    move(index)
    const item = list.current?.querySelectorAll<HTMLElement>('.ly-at-choice')[index]
    item?.scrollIntoView({ block: 'nearest' })
  }
  useLayoutEffect(() => {
    keys.current = keyPress
    return () => {
      keys.current = undefined
    }
  })
  const insert = (file: Attachment, inline: boolean) => {
    if (!stillHere(session)) throw Error('草稿或资料空间已切换，请重新选择。')
    const asText = inline || !!session.remote
    const result = placeAt(session, asText ? quotation(file.name, file.text || '') : '')
    if (asText && result.draft.length > 60000)
      throw Error('写进提问的文字过长，请截取选段，或改用文件传输。')
    if (!asText) selected(file)
    placed.current = result
  }
  if (reading)
    return (
      <MaterialPreview
        file={reading.file}
        quote={{ remote: session.remote, source: reading.item.label, inline: (file) => insert(file, true) }}
        change={(file) => insert(file, false)}
        close={() => {
          if (placed.current) finish(placed.current)
          else {
            read(undefined)
            if (!wide) requestAnimationFrame(() => area.current?.focus({ preventScroll: true }))
          }
        }}
      />
    )
  const content = (
    <div ref={list} className="ly-at-results" role="group" aria-label="引用候选">
      {failure && errorCaption(failure)}
      {shown.map((item, i) => {
        const Icon = icons[item.group]
        return (
          <button
            key={item.key}
            className="ly-at-choice"
            data-active={i === active}
            data-kind={item.group}
            aria-label={item.label + ' · ' + item.name}
            disabled={!!loading}
            onClick={() => void pick(item)}
            onMouseDown={(e) => e.preventDefault()}
          >
            <span className="ly-at-icon">
              <Icon size={17} />
            </span>
            <span className="ly-at-label">
              <b>
                {item.pinned && <Pin size={12} />}
                {item.name}
              </b>
              <small>
                {item.label}
                {item.project ? ' · 本项目' : ''}
                {item.group !== '代码' && ' · ' + when(item.time)}
                {wide && item.tags ? ' · ' + short(item.tags, 30) : ''}
              </small>
              {wide && item.content && <span>{short(item.content.replace(/\s+/g, ' '), 130)}</span>}
            </span>
            {item.key === loading ? (
              <Spinner />
            ) : i === active ? (
              <CornerDownLeft size={15} />
            ) : (
              <ChevronRight size={15} />
            )}
          </button>
        )
      })}
      {!shown.length && (
        <p className="ly-at-empty" role="status">
          {pending
            ? '正在取本机清单…'
            : term
              ? '没找到匹配的资料。可换个关键词，或按 Esc 保留原文字。'
              : '当前没有可用资料。可先保存笔记、文稿或回复。'}
        </p>
      )}
      {sourceIssue && errorCaption(sourceIssue)}
      {wide && choices.length > limit && (
        <button className="text-btn ly-at-next" onClick={() => more((n) => n + 50)}>
          继续显示 · 还有 {choices.length - limit} 项<ArrowRight size={15} />
        </button>
      )}
    </div>
  )
  if (wide)
    return (
      <Modal
        title="从本机选取文字"
        hint="按名称或摘要查找，选中后可以核对原文。搜索和预览只在本机进行。"
        extra="ly-at-library"
        close={() => finish()}
      >
        <div className="search-box">
          <Search size={16} />
          <input
            aria-label="查找可引用的资料"
            placeholder="查找笔记、作品、回复和已打开的代码"
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) return
              e.preventDefault()
              keyPress(e.key)
            }}
          />
        </div>
        <div className="categories" role="group" aria-label="资料范围">
          {filters.map((g) => (
            <button key={g} data-active={g === kind} onClick={() => filter(g)}>
              {g === kind && <Check size={13} />}
              {g}
            </button>
          ))}
        </div>
        {content}
        <p className="footnote">
          回复取最近 700 条未归档的本机模型回答，跳过写作修订建议。作品按标题和摘要匹配。工作簿、PDF
          和文献资料可能含私人内容，请先挑选需要的文字。
        </p>
      </Modal>
    )
  return createPortal(
    <div ref={panel} className="ly-at-picker">
      <header>
        <span>
          <AtSign size={14} />
          {session.remote ? '摘录放入回复' : '引用本机文字'}
          {pending && <Spinner />}
        </span>
        <div className="row">
          <button className="text-btn" onClick={browse}>
            <Filter size={13} />
            全部资料
          </button>
          <button className="icon-btn" aria-label="收起引用候选" onClick={() => finish()}>
            <X size={15} />
          </button>
        </div>
      </header>
      {content}
    </div>,
    document.body,
  )
}

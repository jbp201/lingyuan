import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Scissors, Search, X } from 'lucide-react'
import type { Attachment } from '../../core/types'
import { safeError, threadById, ui, useData, when } from '../../core/app'
import { Modal, errorCaption } from '../../ui/primitives'
import {
  currentTranscript,
  matchesTurn,
  normal,
  sample,
  wordsFor,
  type Speech,
  type Transcript,
} from './history'
import { asQuote, chosen, review, roleName, setPicks, whole, type Picks } from './quoteDraft'
import { ChatRange } from './ChatRange'
import './chat.css'

export type ChatSelection = { thread: string; transcript: Transcript; query: string }
type Props = { source: ChatSelection; close: () => void; attach: (file: Attachment) => void }
const size = 7
function summary(item: Speech, words: string[]) {
  if (!words.length) return sample(item.text)
  const body = normal(item.text)
  const word = words.find((w) => body.includes(w))
  return sample(item.text, word ? body.indexOf(word) : 0)
}
function Choice({
  full,
  part,
  label,
  toggle,
}: {
  full: boolean
  part: boolean
  label: string
  toggle: () => void
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={full}
      ref={(node) => {
        if (node) node.indeterminate = part && !full
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) {
          e.preventDefault()
          toggle()
        }
      }}
      onChange={toggle}
    />
  )
}
export function chatTime(at: number) {
  const date = when(at)
  const time = new Date(at).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  return date === time ? time : date + ' ' + time
}
const stale = '原对话已变化或不再可用，请返回重新选择。'

export default function ChatQuote({ source, close, attach }: Props) {
  const { thread, transcript } = source
  const live = useData((s) => s.threads.find((t) => t.id === thread))
  const valid = useMemo(() => currentTranscript(transcript, live), [transcript, live])
  const [query, find] = useState(() => {
    const words = wordsFor(source.query)
    return words.length && transcript.turns.some((t) => matchesTurn(t.items, words)) ? source.query : ''
  })
  const [picks, save] = useState<Picks>(() => new Map())
  const [part, slice] = useState<Speech>()
  const [checking, preview] = useState(false)
  const [withTitle, title] = useState(true)
  const [offset, jump] = useState(0)
  const [error, fail] = useState('')
  const adding = useRef(false)
  const view = useRef<HTMLDivElement>(null)
  const controls = useRef(new Map<string, HTMLButtonElement>())
  const words = useMemo(() => wordsFor(query), [query])
  const filtered = useMemo(
    () => transcript.turns.filter((turn) => matchesTurn(turn.items, words)).reverse(),
    [transcript, words],
  )
  const draft = useMemo(() => review(transcript, picks, withTitle), [transcript, picks, withTitle])
  const backTo = useRef<string>('')
  useEffect(() => {
    const list = view.current
    if (!list) return
    const target = backTo.current
    if (target) {
      const btn = controls.current.get(target)
      btn?.focus({ preventScroll: true })
      btn?.scrollIntoView({ block: 'nearest' })
      backTo.current = ''
    } else list.scrollTop = 0
  }, [part, checking, query, offset])
  function select(items: Speech[]) {
    // A partially selected message clears first. One accidental tap cannot
    // silently expand a carefully selected fragment to its full message.
    const remove = items.length === 1 ? picks.has(items[0].id) : items.every((item) => picks.has(item.id))
    let next = picks
    for (const item of items) next = setPicks(next, item.id, remove ? [] : [whole(item.text)])
    save(next)
    fail('')
  }
  function confirm() {
    if (adding.current) return
    try {
      adding.current = true
      if (!currentTranscript(transcript, threadById(thread))) throw Error(stale)
      attach(asQuote(draft, ui().attachments))
    } catch (e) {
      fail(safeError(e))
      adding.current = false
    }
  }
  if (!valid)
    return (
      <Modal title="对话摘录" extra="ly-chat-excerpts" close={close}>
        <p role="alert">{stale}</p>
      </Modal>
    )
  if (part)
    return (
      <ChatRange
        item={part}
        original={picks.get(part.id) ?? []}
        close={() => slice(undefined)}
        accept={(ranges) => {
          save(setPicks(picks, part.id, ranges))
          slice(undefined)
          fail('')
        }}
      />
    )
  if (checking)
    return (
      <Modal
        key="review"
        title="核对对话摘录"
        close={() => preview(false)}
        hint="作为本轮文字附件加入草稿。发送前可重新检查或移除。"
        extra="ly-chat-excerpts"
        foot={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                preview(false)
                fail('')
              }}
            >
              <ArrowLeft size={15} />
              调整
            </button>
            <button type="button" className="btn primary" disabled={!!draft.reason} onClick={confirm}>
              <Check size={15} />
              加入草稿
            </button>
          </>
        }
      >
        <div className="ly-chat-review">
          <label>
            <input type="checkbox" checked={withTitle} onChange={(e) => title(e.target.checked)} />
            附上对话标题
          </label>
          <strong>{draft.name}</strong>
          <textarea readOnly spellCheck={false} aria-label="将加入的全部摘录" value={draft.text} />
          <small>
            {draft.count} 条消息 · {draft.chars} 字符
          </small>
          {error && errorCaption(error)}
        </div>
      </Modal>
    )
  return (
    <Modal
      key="list"
      title="选取对话摘录"
      close={close}
      extra="ly-chat-excerpts"
      foot={
        <>
          <button type="button" className="btn" onClick={close}>
            <ArrowLeft size={15} />
            返回
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!!draft.reason}
            onClick={() => preview(true)}
          >
            预览摘录
            <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <div className="ly-chat-caption">
        <strong title={transcript.title}>{transcript.title}</strong>
        <small>仅显示可引用的正文 · 常见隐私标识已遮盖</small>
      </div>
      <div className="search-box">
        <Search size={16} />
        <input
          type="search"
          autoComplete="off"
          maxLength={600}
          aria-label="筛选本次对话的问答"
          placeholder="查找提问或回答"
          value={query}
          onChange={(e) => {
            find(e.target.value)
            jump(0)
          }}
        />
        {query && (
          <button
            className="icon-btn"
            type="button"
            aria-label="显示全部问答"
            onClick={() => {
              find('')
              jump(0)
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <div className="ly-chat-range-bar">
        <small aria-live="polite">
          {filtered.length
            ? offset +
              1 +
              '–' +
              Math.min(filtered.length, offset + size) +
              ' / ' +
              filtered.length +
              ' 轮 · 新到旧'
            : '未找到匹配问答'}
        </small>
        {filtered.length > size && (
          <div className="row">
            <button
              type="button"
              className="icon-btn"
              disabled={!offset}
              aria-label="较新问答"
              onClick={() => jump(offset - size)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={offset + size >= filtered.length}
              aria-label="更早问答"
              onClick={() => jump(offset + size)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
      <div ref={view} className="ly-chat-rounds">
        {filtered.slice(offset, offset + size).map((turn) => {
          const { items } = turn
          return (
            <article key={turn.key}>
              <header>
                <time>{chatTime(turn.at)}</time>
                {items.length === 2 && (
                  <label>
                    <Choice
                      full={items.every((s) => chosen(picks.get(s.id) ?? [], whole(s.text)))}
                      part={items.some((s) => picks.has(s.id))}
                      label={'整轮问答 · ' + chatTime(turn.at)}
                      toggle={() => select(items)}
                    />
                    整轮问答
                  </label>
                )}
              </header>
              {items.map((item) => {
                const ranges = picks.get(item.id) ?? []
                const full = chosen(ranges, whole(item.text))
                const part = ranges.length > 0 && !full
                return (
                  <section key={item.id} data-picked={full || part}>
                    <label>
                      <Choice
                        label={roleName(item) + ' · ' + sample(item.text).slice(0, 30)}
                        full={full}
                        part={part}
                        toggle={() => select([item])}
                      />
                      <span>
                        <b>{roleName(item)}</b>
                        {part && <small>已选 {ranges.length} 段</small>}
                        <span>{summary(item, words)}</span>
                      </span>
                    </label>
                    <button
                      type="button"
                      className="text-btn"
                      ref={(node) => {
                        if (node) controls.current.set(item.id, node)
                        else controls.current.delete(item.id)
                      }}
                      aria-label={roleName(item) + '选段'}
                      onClick={() => {
                        backTo.current = item.id
                        slice(item)
                      }}
                    >
                      <Scissors size={14} />
                      {part ? '调整' : '选段'}
                    </button>
                  </section>
                )
              })}
            </article>
          )
        })}
      </div>
      <div className="ly-chat-count" role="status">
        <span>
          {draft.count ? '已选 ' + draft.count + ' 条 · ' + draft.chars + ' 字符' : '勾选整轮、单条或选段'}
        </span>
        {!!draft.count && (
          <button
            className="text-btn"
            type="button"
            onClick={() => {
              save(new Map())
              fail('')
            }}
          >
            清空
          </button>
        )}
        {!!draft.count && draft.reason && errorCaption(draft.reason)}
      </div>
    </Modal>
  )
}

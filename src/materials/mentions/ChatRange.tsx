import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Plus, X } from 'lucide-react'
import { short } from '../../core/app'
import { Modal, errorCaption } from '../../ui/primitives'
import { chosen, paragraphs, rangesAfter, roleName, whole, type Slice } from './quoteDraft'
import type { Speech } from './history'

type Props = {
  item: Speech
  original: Slice[]
  close: () => void
  accept: (portions: Slice[]) => void
}

export function ChatRange({ item, original, close, accept }: Props) {
  const { text } = item
  const prefix = useId()
  const blocks = useMemo(() => paragraphs(text), [text])
  const initialWhole = chosen(original, whole(text))
  const [ranges, put] = useState<Slice[]>(initialWhole ? [] : original)
  const [manual, switchTo] = useState(blocks.length === 1)
  const [cursor, select] = useState<Slice>()
  const [limit, more] = useState(20)
  const [error, fail] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const value = manual && cursor && text.slice(cursor.from, cursor.to).trim() ? cursor : undefined
  const used = ranges.reduce((n, r) => n + r.to - r.from, 0)
  function update(next: Slice, include: boolean) {
    try {
      const result = rangesAfter(text, ranges, next, include)
      if (result.length > 100) throw Error('本条已选满 100 段，请先合并或取消部分选段。')
      put(result)
      fail('')
      if (area.current) area.current.setSelectionRange(next.to, next.to)
      select(undefined)
    } catch (e) {
      fail(e instanceof Error ? e.message : '请重新选取。')
    }
  }
  const pending = () => {
    if (!value) return ranges
    return rangesAfter(text, ranges, value, true)
  }
  const confirm = () => {
    try {
      accept(pending())
    } catch (e) {
      fail(e instanceof Error ? e.message : '请重新选取。')
    }
  }
  const capture = () => {
    const box = area.current
    if (!box || document.activeElement !== box) return
    const { selectionStart: from, selectionEnd: to } = box
    select((old) =>
      to <= from ? undefined : old && old.from === from && old.to === to ? old : { from, to },
    )
  }
  useEffect(() => {
    if (!manual) return
    document.addEventListener('selectionchange', capture)
    return () => document.removeEventListener('selectionchange', capture)
  }, [manual])
  return (
    <Modal
      title={'选取' + roleName(item) + '片段'}
      hint={
        initialWhole
          ? '已选整条。确认新选段后会替换原来的选择。'
          : '可选多个段落，或在原文中框选需要的文字。'
      }
      extra="ly-chat-excerpts ly-chat-range"
      close={close}
      foot={
        <>
          <button type="button" className="btn" onClick={close}>
            <ArrowLeft size={15} />
            返回
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!ranges.length && !value && !original.length}
            onClick={confirm}
          >
            <Check size={15} />
            {value ? '使用选中文字' : ranges.length || !original.length ? '保留选段' : '取消此条'}
          </button>
        </>
      }
    >
      <div className="ly-chat-range-bar">
        <div className="categories" role="group" aria-label="摘录方式">
          {[false, true].map((v) => (
            <button
              type="button"
              key={String(v)}
              data-active={manual === v}
              aria-pressed={manual === v}
              onClick={() => {
                if (v === manual) return
                switchTo(v)
                select(undefined)
                fail('')
              }}
            >
              {v ? '框选文字' : '按段落'}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="text-btn"
          disabled={!ranges.length && !value}
          onClick={() => {
            put([])
            select(undefined)
            fail('')
            area.current?.setSelectionRange(0, 0)
          }}
        >
          清空
        </button>
      </div>
      {manual ? (
        <div className="ly-chat-range-text">
          <textarea
            ref={area}
            readOnly
            spellCheck={false}
            value={text}
            aria-label="框选消息正文"
            onSelect={capture}
            onKeyUp={capture}
            onPointerUp={capture}
          />
          <div className="ly-chat-range-bar">
            <small aria-live="polite">
              {value ? '已框选 ' + (value.to - value.from) + ' 字符' : '长按或拖选文字'}
            </small>
            <button
              type="button"
              className="text-btn"
              disabled={!value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => value && update(value, true)}
            >
              <Plus size={14} />
              再选一段
            </button>
          </div>
        </div>
      ) : (
        <div className="ly-chat-paragraphs">
          {blocks.slice(0, limit).map((r, i) => {
            const exists = chosen(ranges, r)
            return (
              <label key={r.from} data-picked={exists}>
                <input
                  type="checkbox"
                  aria-label={'第 ' + (i + 1) + ' 段'}
                  aria-describedby={prefix + i}
                  checked={exists}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      update(r, !exists)
                    }
                  }}
                  onChange={() => update(r, !exists)}
                />
                <span id={prefix + i}>{text.slice(r.from, r.to)}</span>
              </label>
            )
          })}
          {limit < blocks.length && (
            <button type="button" className="text-btn" onClick={() => more(limit + 20)}>
              继续显示段落
            </button>
          )}
        </div>
      )}
      {!!ranges.length && (
        <div className="ly-chat-pieces">
          <strong aria-live="polite">
            已选 {ranges.length} 段 · {used} 字符
          </strong>
          {ranges.map((r, i) => (
            <button
              type="button"
              key={r.from}
              aria-label={'移除选段 ' + (i + 1)}
              onClick={() => update(r, false)}
            >
              <span>{short(text.slice(r.from, r.to), 65)}</span>
              <X size={14} />
            </button>
          ))}
        </div>
      )}
      {error && errorCaption(error)}
    </Modal>
  )
}

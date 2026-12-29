import { useState } from 'react'
import { ArrowRight, ChevronDown, ClipboardPaste, FileCheck2, Undo2 } from 'lucide-react'
import { safeError, toast } from '../core/app'
import type { ChatEntry } from '../core/types'
import type { Draft } from '../studio/session'
import type { Paper, Work } from '../studio/model'
import { sourceLine } from '../studio/documents/review/notes'
import { Modal, Spinner, Field, errorCaption } from '../ui/primitives'
import { sourceList } from '../ui/Sources'
import { changeTarget } from './state'
import { notices, revisePiece } from './changes'
import { activeDocument } from './submit'

type Place = 'end' | 'caret' | 'selection'
type Props = {
  entry: ChatEntry
  thread: string
  draft: Draft
  work: Work<Paper>
  from: number
  to: number
  reveal: (at: number, length: number) => void
}

export default function WriteAnswer({ entry, work, thread, draft, from, to, reveal }: Props) {
  const [revision] = useState(work.revision)
  const [text, edit] = useState(entry.text)
  const [place, move] = useState<Place>('end')
  const [sources, include] = useState(false)
  const [busy, save] = useState(false)
  const [error, fail] = useState('')
  const refs = sourceList(entry)
  const original = work.content.text
  const selected = to > from
  const start = place === 'end' ? original.length : place === 'caret' ? to : from
  const old = place === 'selection' ? original.slice(from, to) : ''
  const end = start + old.length
  const breakLine = original.includes('\r\n') ? '\r\n' : '\n'
  const before = original.slice(Math.max(0, start - 36), start)
  const separated = before.replace(/\r\n/g, '\n')
  const lead =
    place !== 'end' || !original || separated.endsWith('\n\n')
      ? ''
      : separated.endsWith('\n')
        ? breakLine
        : breakLine + breakLine
  const next = lead + (text + (sources ? refs : '')).replace(/\r\n?|\n/g, breakLine)
  const messages = old ? notices(work.content, start, old, next) : []
  const close = () => changeTarget({ insert: undefined })
  const changed = work.revision !== revision
  const apply = async () => {
    if (busy || !text.trim() || changed || next === old) return
    save(true)
    fail('')
    try {
      await draft.flush()
      if (!activeDocument(thread, work.id, draft.scope)) return
      if (draft.read().work.revision !== revision) throw Error('文稿刚刚改过，请重新核对位置。')
      const paper = revisePiece(work.content, start, old, [{ start: 0, line: 1, before: old, after: next }])
      draft.change(paper)
      await draft.flush()
      if (activeDocument(thread, work.id, draft.scope)) {
        close()
        reveal(start + lead.length, next.length - lead.length)
        toast('已写入文稿。可撤销或在审阅中比较之前的正文。')
      }
    } catch (reason) {
      fail(safeError(reason))
    } finally {
      save(false)
    }
  }
  const line = sourceLine(original, start)
  return (
    <Modal
      title="写入当前文稿"
      hint={work.title + ' · 只在本机编辑'}
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" onClick={close} disabled={busy}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={busy || !text.trim() || changed || next === old}
            onClick={() => void apply()}
          >
            {busy ? <Spinner /> : <FileCheck2 size={15} />}{' '}
            {place === 'selection' ? '替换选中内容' : place === 'caret' ? '确认插入' : '追加到末尾'}
          </button>
        </>
      }
    >
      <div className="ly-writing-pop ly-writing-insert">
        <div className="ly-writing-directions" role="group" aria-label="写入位置">
          <button aria-pressed={place === 'end'} onClick={() => move('end')}>
            文末另起一段
          </button>
          <button aria-pressed={place === 'caret'} onClick={() => move('caret')}>
            {selected ? '插在选段后' : '插在光标处'}
          </button>
          {selected && (
            <button aria-pressed={place === 'selection'} onClick={() => move('selection')}>
              替换选段
            </button>
          )}
        </div>
        <div className="ly-writing-here">
          <b>
            <ClipboardPaste size={15} />
            定位 · 第 {line} 行
          </b>
          <p>
            {start > before.length ? '…' : ''}
            {before}
            {old && <del>{old.length > 120 ? old.slice(0, 59) + '…' + old.slice(-59) : old}</del>}
            <mark>
              <ArrowRight size={12} />
              写在这里
            </mark>
            {original.slice(end, end + 36)}
            {end + 36 < original.length ? '…' : ''}
          </p>
          {old && (
            <details className="ly-writing-excerpt">
              <summary>
                被替换的文字 · {old.length.toLocaleString()} 字符
                <ChevronDown size={14} />
              </summary>
              <pre>{old}</pre>
            </details>
          )}
        </div>
        <Field label="写入内容">
          <textarea
            rows={7}
            value={text}
            onChange={(e) => edit(e.target.value)}
            aria-label="要写入的文字"
          />
        </Field>
        <div className="row wrap">
          <button className="text-btn" disabled={text === entry.text} onClick={() => edit(entry.text)}>
            <Undo2 size={14} />
            恢复整条回复
          </button>
          <small>{next.length.toLocaleString()} 字符</small>
        </div>
        {refs && (
          <>
            <label className="row">
              <input type="checkbox" checked={sources} onChange={(e) => include(e.target.checked)} />
              附上回复的来源列表
            </label>
            {sources && (
              <details className="ly-writing-excerpt">
                <summary>
                  查看来源
                  <ChevronDown size={14} />
                </summary>
                <pre>{refs.trim()}</pre>
              </details>
            )}
          </>
        )}
        {messages.map((m) => (
          <p className="ly-writing-caution" key={m}>
            {m}
          </p>
        ))}
        {errorCaption(error || (changed ? '正文已有变动，请取消后重新核对位置。' : ''))}
      </div>
    </Modal>
  )
}

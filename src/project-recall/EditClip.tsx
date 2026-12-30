import { useLayoutEffect, useRef, useState } from 'react'
import { Modal } from '../ui/primitives'
import { usable } from '../conversation-context/policy'
import { viewClip, type Clip } from './rows'

export function EditClip({
  pick,
  apply,
  close,
}: {
  pick: Clip
  apply: (next: Clip) => void
  close: () => void
}) {
  const [from, begin] = useState(pick.start)
  const [to, end] = useState(pick.end)
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    node.focus({ preventScroll: true })
    node.setSelectionRange(pick.start, pick.end)
    if (pick.start > 0)
      node.scrollTop = Math.max(0, (node.scrollHeight * pick.start) / pick.raw.length - 24)
  }, [pick])
  const text = pick.raw.slice(from, to)
  const invalid = !text.trim() || !usable(text) || text.length > 400 || /\p{Cs}/u.test(text)
  const next = { ...pick, start: from, end: to }
  return (
    <Modal
      title="调整引用范围"
      hint="在原文中拖选一段，最多 400 个字符。"
      close={close}
      extra="ly-recall-range"
      foot={
        <>
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={invalid} onClick={() => apply(next)}>
            使用这段
          </button>
        </>
      }
    >
      <textarea
        aria-label="选择原文"
        readOnly
        ref={box}
        value={pick.raw}
        className="input"
        rows={7}
        onSelect={(e) => {
          begin(e.currentTarget.selectionStart)
          end(e.currentTarget.selectionEnd)
        }}
      />
      <div className="ly-recall-selection" aria-live="polite">
        {invalid
          ? text.length > 400
            ? '已选 ' + text.length + ' 字，请缩短选段。'
            : '请选取要引用的正文。'
          : '引用预览 · ' + text.length + ' 字'}
      </div>
      {!invalid && <p>{viewClip(next)}</p>}
    </Modal>
  )
}

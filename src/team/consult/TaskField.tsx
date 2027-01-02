import { useLayoutEffect, useRef, useState } from 'react'
import { taskLimit } from './contract'
import './task-field.css'

/** Keep the actual proposal visible even after a phone rotates or a
 * keyboard moves the bottom of the direct review dialog. */
export function useFitText(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const input = ref.current
    if (!input) return
    let width = input.clientWidth
    const reveal = () => {
      if (input !== document.activeElement) return
      const pane = input.closest<HTMLElement>('.modal-scroll')
      if (!pane) return
      const view = window.visualViewport
      const box = pane.getBoundingClientRect()
      const top = Math.max(box.top, view?.offsetTop ?? 0)
      const bottom = Math.min(box.bottom, (view?.offsetTop ?? 0) + (view?.height ?? window.innerHeight))
      const field = input.getBoundingClientRect()
      // For long inputs the browser must remain free to follow the caret.
      if (field.height + 12 > bottom - top) return
      if (field.bottom > bottom - 6) pane.scrollTop += field.bottom - bottom + 6
      else if (field.top < top + 6) pane.scrollTop += field.top - top - 6
    }
    const fit = () => {
      input.style.height = 'auto'
      input.style.height = input.scrollHeight + input.offsetHeight - input.clientHeight + 'px'
      width = input.clientWidth
      reveal()
    }
    fit()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            if (input.clientWidth !== width) fit()
          })
    observer?.observe(input)
    input.addEventListener('focus', reveal)
    window.visualViewport?.addEventListener('resize', reveal)
    return () => {
      observer?.disconnect()
      input.removeEventListener('focus', reveal)
      window.visualViewport?.removeEventListener('resize', reveal)
    }
  }, [value])
  return ref
}

export default function TaskField({
  member,
  value,
  change,
}: {
  member: string
  value: string
  change: (value: string) => void
}) {
  const ref = useFitText(value)
  const [pasteTooLong, warn] = useState(false)
  return (
    <div className="ly-team-assignment">
      <textarea
        className="input"
        ref={ref}
        rows={1}
        aria-label={member + '的本次分工'}
        placeholder="分配任务，留空只回答共同问题"
        maxLength={taskLimit}
        value={value}
        onPaste={(e) => {
          const el = e.currentTarget
          const length = value.length - (el.selectionEnd - el.selectionStart)
          if (length + e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').length > taskLimit) {
            e.preventDefault()
            warn(true)
          }
        }}
        onChange={(e) => {
          warn(false)
          change(e.target.value)
        }}
      />
      {pasteTooLong && <small role="alert">粘贴后会超过 600 字符，未粘贴。请缩短后再试。</small>}
      {value.length >= taskLimit - 60 && (
        <small>
          {value.length} / {taskLimit}
        </small>
      )}
    </div>
  )
}

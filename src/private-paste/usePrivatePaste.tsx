import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type RefObject,
} from 'react'
import { ShieldCheck } from 'lucide-react'
import { useStoreStatus, ui } from '../core/app'
import { Modal } from '../ui/primitives'
import { maskedEdit, reviewPaste, sensitiveParts } from '../shared/credential-preview'
import './private-paste.css'

type Edit = { text: string; caret: number }
type Target = {
  area: RefObject<HTMLTextAreaElement | null>
  text: string
  destination: string
  active: () => boolean
  write: (value: string) => void
}

type Check = NonNullable<ReturnType<typeof reviewPaste>> & {
  value: string
  destination: string
  screen: string
  owner: ReturnType<typeof useStoreStatus.getState>
}

export function usePrivatePaste({ area, text, destination, active, write }: Target) {
  const [pending, offer] = useState<Check>()
  const parts = useMemo(() => sensitiveParts(text), [text])
  const account = useStoreStatus()
  const screen = ui().page
  const review =
    pending &&
    pending.owner === account &&
    pending.screen === screen &&
    pending.destination === destination &&
    pending.value === text
      ? pending
      : undefined
  useEffect(() => {
    if (pending && !review) offer(undefined)
  }, [pending, review])
  const restore = useRef<
    | { edit: Edit; field: HTMLTextAreaElement; destination: string; owner: Check['owner']; screen: string }
    | undefined
  >(undefined)
  useLayoutEffect(() => {
    const next = restore.current
    if (!next) return
    restore.current = undefined
    const { field, edit } = next
    if (
      !field.isConnected ||
      area.current !== field ||
      field.value !== edit.text ||
      text !== edit.text ||
      next.destination !== destination ||
      next.screen !== screen ||
      account !== next.owner ||
      document.querySelector('dialog[open]')
    )
      return
    field.focus({ preventScroll: true })
    field.setSelectionRange(edit.caret, edit.caret)
  })
  const apply = (edit: Edit) => {
    const field = area.current
    offer(undefined)
    if (
      !field?.isConnected ||
      field.value !== text ||
      !active() ||
      useStoreStatus.getState() !== account ||
      ui().page !== screen
    )
      return
    restore.current = { edit, field, destination, owner: account, screen }
    write(edit.text)
  }
  const pasted = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (event.defaultPrevented || event.clipboardData.files.length) return
    const field = event.currentTarget
    const found = reviewPaste(
      field.value,
      field.selectionStart,
      field.selectionEnd,
      event.clipboardData.getData('text/plain'),
    )
    if (!found) return
    event.preventDefault()
    if (field.value !== text || !active()) return
    offer({ ...found, value: text, destination, screen, owner: account })
  }
  const notice = review ? (
    <Modal
      title="粘贴前核对"
      hint={'发现 ' + review.count + ' 处疑似凭据。下面只显示遮挡后的片段。'}
      extra="ly-private-paste"
      close={() => offer(undefined)}
      foot={
        <>
          <button className="btn" type="button" onClick={() => offer(undefined)}>
            取消
          </button>
          <button className="btn" type="button" onClick={() => apply(review.original)}>
            粘贴原文
          </button>
          <button className="btn primary" type="button" onClick={() => apply(review.clean)}>
            <ShieldCheck size={15} />
            遮挡后粘贴
          </button>
        </>
      }
    >
      <pre dir="auto">{review.sample}</pre>
      <p className="footnote">检查在本机完成，不改剪贴板。粘贴原文后，凭据会随问题一起发送。</p>
    </Modal>
  ) : parts.length ? (
    <div className="ly-private-note">
      <ShieldCheck size={15} />
      <span>有 {parts.length} 处疑似凭据</span>
      <button
        type="button"
        className="text-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => apply(maskedEdit(text, parts, area.current?.selectionEnd ?? text.length))}
      >
        一键遮挡
      </button>
    </div>
  ) : null
  return { pasted, notice }
}

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { isDesktop } from '../platform'

type Caret = Pick<HTMLTextAreaElement, 'selectionStart' | 'selectionEnd' | 'selectionDirection' | 'scrollTop'>

/** The first send can resolve after the user has already continued typing.
 * Only carry the live caret into that new thread. No text or undo entries. */
export function useProjectCaret(
  area: RefObject<HTMLTextAreaElement | null>,
  active?: string,
  lease?: string,
) {
  const pending = useRef<(Caret & { lease: string; thread: string }) | undefined>(undefined)
  useLayoutEffect(() => {
    const spot = pending.current
    pending.current = undefined
    const field = area.current
    if (
      !spot ||
      !field ||
      spot.lease !== lease ||
      spot.thread !== active ||
      !document.hasFocus() ||
      document.activeElement !== document.body ||
      document.querySelector('dialog[open]')
    )
      return
    field.focus({ preventScroll: true })
    field.setSelectionRange(spot.selectionStart, spot.selectionEnd, spot.selectionDirection)
    field.scrollTop = spot.scrollTop
  }, [area, lease, active])
  return (thread: string) => {
    const field = area.current
    if (!isDesktop || active !== '' || !lease || !field || field !== document.activeElement) return
    const { selectionStart, selectionEnd, selectionDirection, scrollTop } = field
    pending.current = { thread, lease, selectionStart, selectionEnd, selectionDirection, scrollTop }
  }
}

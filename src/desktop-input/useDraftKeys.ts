import { createRef, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { isDesktop } from '../platform'
import { useStoreStatus } from '../core/app'
import { lineIndent } from './indent'

type Key = KeyboardEvent<HTMLTextAreaElement>

/** Keep the native input, selection and history intact. While Chromium's
 * composition is open, intermediate text must not expand a slash command. */
export function useDraftKeys(thread?: string, project?: string, revision?: number) {
  const owner = useStoreStatus((s) => s.scope)
  // A textarea retains its native undo entries if React supplies identical
  // text. Bind both the DOM node and asynchronous focus callbacks to its draft.
  const identity = isDesktop ? JSON.stringify([owner, thread, project, revision]) : undefined
  const area = useMemo(() => createRef<HTMLTextAreaElement>(), [identity])
  const [composing, setComposing] = useState(false)
  const active = useRef(false)
  const ending = useRef<number | undefined>(undefined)
  const modifying = useRef(false)
  function reset() {
    active.current = false
    clearTimeout(ending.current)
    ending.current = undefined
  }
  useLayoutEffect(() => {
    setComposing(false)
    return reset
  }, [identity])
  function start() {
    if (!isDesktop) return
    reset()
    active.current = true
    setComposing(true)
  }
  function finish() {
    if (!isDesktop) return
    reset()
    setComposing(false)
    // Some IMEs deliver the confirming Return after compositionend. Only
    // guard the rest of this event turn, never debounce a subsequent send.
    ending.current = window.setTimeout(() => {
      ending.current = undefined
    }, 0)
  }
  function blur() {
    if (!isDesktop) return
    reset()
    setComposing(false)
  }
  function literal(input: InputEvent) {
    return (
      isDesktop &&
      (active.current ||
        modifying.current ||
        input.isComposing ||
        input.inputType === 'insertCompositionText' ||
        input.inputType === 'insertFromComposition' ||
        input.inputType === 'historyUndo' ||
        input.inputType === 'historyRedo')
    )
  }
  function handled(e: Key) {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || active.current) {
      // Leave candidate selection to the operating system, including Escape.
      if (isDesktop) e.stopPropagation()
      return true
    }
    if (!isDesktop) return false
    if (e.defaultPrevented) return true
    if (e.key !== 'Enter' || e.shiftKey || (!e.repeat && ending.current === undefined)) return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  function indent(e: Key, draft: string) {
    if (!isDesktop || e.altKey || e.metaKey || active.current || modifying.current || e.defaultPrevented)
      return false
    const tab = e.key === 'Tab' && !e.ctrlKey
    const brackets = e.ctrlKey && !e.shiftKey && (e.key === '[' || e.key === ']')
    if (!tab && !brackets) return false
    const field = e.currentTarget
    const doc = field.ownerDocument
    const { selectionStart: start, selectionEnd: end, selectionDirection, scrollTop, scrollLeft } = field
    if (
      (tab && start === end) ||
      field.value !== draft ||
      doc.activeElement !== field ||
      field.disabled ||
      field.readOnly ||
      !doc.queryCommandSupported?.('insertText')
    )
      return false
    const plan = lineIndent(draft, start, end, tab ? e.shiftKey : e.key === '[')
    if (!plan || (tab && !plan.multi)) return false

    // Chromium records this as one native edit. Programmatic .value writes
    // would erase the user's undo stack. Leave unsupported hosts untouched.
    modifying.current = true
    try {
      field.setSelectionRange(plan.from, plan.to)
      doc.execCommand('insertText', false, plan.insert)
    } catch {
      // A blocked native editing command must leave the old selection intact.
    } finally {
      modifying.current = false
    }
    if (field.value === draft) {
      field.setSelectionRange(start, end, selectionDirection)
      field.scrollTop = scrollTop
      field.scrollLeft = scrollLeft
      return false
    }
    e.preventDefault()
    e.stopPropagation()
    if (field.isConnected && doc.activeElement === field) {
      field.setSelectionRange(plan.left, plan.right, selectionDirection)
      field.scrollTop = scrollTop
      field.scrollLeft = scrollLeft
    }
    return true
  }
  return { identity, area, composing, start, finish, blur, literal, handled, indent }
}

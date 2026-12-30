import { useEffect, useState, type RefObject } from 'react'
import type { Thread } from '../core/types'
import { busy, stopEntry } from '../core/runner'
import { threadById } from '../core/app'
import { isAndroid } from '../platform'

/** Two separate presses in one focused local editor. Dialogs, selection,
 * keyboard composition and each new model turn break the sequence. */
export function useStopKeys(
  thread: Thread | undefined,
  area: RefObject<HTMLTextAreaElement | null>,
  disabled: boolean,
) {
  const [armed, mark] = useState(false)
  const live = thread?.origin ? undefined : busy(thread)
  const key = thread?.id
  const run = !disabled && !isAndroid && live?.state === 'running' ? live.id : undefined
  useEffect(() => {
    mark(false)
    const input = area.current
    if (!key || !run || !input) return
    let timer: number | undefined
    let start: number | undefined
    const clear = () => {
      if (timer !== undefined) window.clearTimeout(timer)
      timer = undefined
      if (start !== undefined) mark(false)
      start = undefined
    }
    const press = (event: KeyboardEvent) => {
      if (
        event.target !== input ||
        event.key !== 'Escape' ||
        !event.isTrusted ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        event.repeat ||
        event.shiftKey ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        input.selectionStart !== input.selectionEnd ||
        document.activeElement !== input ||
        document.querySelector('dialog[open]') ||
        !input.clientHeight
      ) {
        clear()
        return
      }
      const current = threadById(key)
      const active = busy(current)
      if (!current || current.origin || active?.id !== run || active.state !== 'running') return clear()
      event.preventDefault()
      event.stopPropagation()
      const now = performance.now()
      if (start !== undefined && now - start < 560) {
        clear()
        stopEntry(current, run)
        return
      }
      clear()
      start = now
      mark(true)
      timer = window.setTimeout(clear, 560)
    }
    document.addEventListener('keydown', press, true)
    document.addEventListener('pointerdown', clear, true)
    input.addEventListener('blur', clear)
    input.addEventListener('compositionstart', clear)
    window.addEventListener('blur', clear)
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('keydown', press, true)
      document.removeEventListener('pointerdown', clear, true)
      input.removeEventListener('blur', clear)
      input.removeEventListener('compositionstart', clear)
      window.removeEventListener('blur', clear)
    }
  }, [key, run, area])
  return !!run && armed
}

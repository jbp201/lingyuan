import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Project } from '../../core/types'
import { scope, show, ui } from '../../core/app'
import { findSpan, type Span } from './find'
const Chooser = lazy(() => import('./Chooser'))

export type Session = Span & {
  owner: string
  page: string
  thread?: string
  project?: Project
  remote?: string
  browser: boolean
}
type Options = {
  draft: string
  area: RefObject<HTMLTextAreaElement | null>
  project?: Project
  remote?: string
  disabled: boolean
  menu: boolean
  thread?: string
}
export const stillHere = (session: Session) =>
  scope() === session.owner &&
  ui().page === session.page &&
  ui().thread === session.thread &&
  ui().draft === session.draft

export function useMention({ draft, area, project, disabled, remote, thread, menu }: Options) {
  const [target, set] = useState<Session>()
  const keys = useRef<((key: string) => void) | undefined>(undefined)
  const live =
    target && !disabled && !menu && target.thread === thread && draft === target.draft ? target : undefined
  const close = () => set(undefined)
  const begin = (mark: Span, browser: boolean) =>
    set({ ...mark, owner: scope(), page: ui().page, thread, project, remote, browser })
  const typed = (input: HTMLTextAreaElement) => {
    const span =
      !disabled && input.selectionStart === input.selectionEnd
        ? findSpan(input.value, input.selectionStart)
        : undefined
    if (!span) {
      close()
      return
    }
    begin(span, false)
  }
  const open = () => {
    if (disabled) return
    const pos = area.current?.selectionEnd ?? draft.length
    begin({ draft, from: pos, to: pos, query: '' }, true)
  }
  const finish = (next?: { draft: string; offset: number }) => {
    const position = next?.offset ?? target?.to
    close()
    if (!target || !stillHere(target)) return
    if (next) show({ draft: next.draft })
    requestAnimationFrame(() => {
      const input = area.current
      if (!input || position === undefined || input.value !== (next?.draft ?? target.draft)) return
      input.focus({ preventScroll: true })
      input.setSelectionRange(position, position)
    })
  }
  const pressed = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!live || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false
    const key = e.key
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) {
      close()
      return false
    }
    if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(key)) return false
    e.preventDefault()
    e.stopPropagation()
    if (key === 'Escape') close()
    else keys.current?.(key)
    return true
  }
  useEffect(() => {
    if (target && !live) close()
  }, [target, live])
  useEffect(() => {
    if (!live) return
    const dismiss = (e: PointerEvent) => {
      if (
        !(e.target instanceof Element) ||
        e.target === area.current ||
        e.target.closest('.ly-at-picker,dialog[open]')
      )
        return
      close()
    }
    const back = (e: Event) => {
      if (document.querySelector('dialog[open]') || e.defaultPrevented) return
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
    }
    document.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('lingyuan:back', back, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('lingyuan:back', back, true)
    }
  }, [live, area])
  return {
    pressed,
    open,
    typed,
    close,
    shown: !!live,
    layer: live && (
      <Suspense fallback={null}>
        <Chooser key={live.thread || 'home'} session={live} area={area} keys={keys} finish={finish} />
      </Suspense>
    ),
  }
}

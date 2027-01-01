import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { markSeen, unread } from '../core/activity'
import { scope } from '../core/app'
import type { Thread } from '../core/types'

type Event = NonNullable<Thread['activity']>

// A focus event, a navigation click or a hidden project panel is not evidence
// the result was visible. Check the actual message after layout has settled.
function inView(frame: HTMLElement, activity: Event) {
  if (!frame.isConnected || document.hidden || !document.hasFocus() || !frame.clientHeight) return false
  if (document.querySelector('dialog[open]')) return false
  const turns = Array.from(frame.querySelectorAll<HTMLElement>('[data-ly-turn-id]'))
  const target =
    activity.id.startsWith('manual/') || activity.id.startsWith('interrupted/')
      ? turns.at(-1)
      : turns.find((node) => node.dataset.lyTurnId === activity.id.split('/')[0])
  if (!target) return false
  const viewport = frame.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  const top = Math.max(0, viewport.top, rect.top)
  const bottom = Math.min(innerHeight, viewport.bottom, rect.bottom)
  const left = Math.max(0, viewport.left, rect.left)
  const right = Math.min(innerWidth, viewport.right, rect.right)
  if (right - left < 24 || bottom - top < Math.min(28, rect.height) || rect.height < 8) return false
  return target.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
}

export function useVisibleActivity(
  thread: Thread | undefined,
  scroller: RefObject<HTMLDivElement | null>,
  paused: boolean,
) {
  const owner = scope()
  const id = thread?.id
  const activity = thread?.activity
  const onEntry = useRef<Event | undefined>(undefined)
  const eligible = unread(thread) && !paused

  // Keep a reminder that the user set while looking at this very conversation.
  // Only a fresh visit can consume it. An actual later answer is a new event.
  useLayoutEffect(() => {
    onEntry.current = activity
  }, [owner, id])
  useEffect(() => {
    const frame = scroller.current
    if (!id || !eligible || !frame || !activity || (activity.manual && onEntry.current !== activity)) return

    let timeout = 0
    let paint = 0
    function cancel() {
      window.clearTimeout(timeout)
      cancelAnimationFrame(paint)
    }
    const check = () => {
      cancel()
      if (document.hidden || !document.hasFocus()) return
      timeout = window.setTimeout(() => {
        paint = requestAnimationFrame(() => {
          if (owner === scope() && frame === scroller.current && inView(frame, activity))
            markSeen(id, activity)
        })
      }, 360)
    }
    const resize = new ResizeObserver(check)
    resize.observe(frame)
    frame.addEventListener('scroll', check, { passive: true })
    window.addEventListener('focus', check)
    window.addEventListener('lingyuan:dialog-closed', check)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', check)
    document.addEventListener('close', check, true)
    document.addEventListener('focusin', check)
    check()
    return () => {
      cancel()
      resize.disconnect()
      frame.removeEventListener('scroll', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('lingyuan:dialog-closed', check)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', check)
      document.removeEventListener('close', check, true)
      document.removeEventListener('focusin', check)
    }
  }, [owner, id, scroller, activity, eligible])
}

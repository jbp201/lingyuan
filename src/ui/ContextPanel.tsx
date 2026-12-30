import { lazy, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ui } from '../core/app'
import type { Thread } from '../core/types'
import type { ContextProps } from '../conversation-context'

const Inspector = lazy(() => import('../conversation-context'))
type Request = Pick<ContextProps, 'initial' | 'entry'>
const events = new EventTarget()
const route = (thread: string, project: boolean) => (project ? 'code/' : 'main/') + thread

export function inspectContext(thread: Thread, initial: Request['initial'] = 'next', entry?: string) {
  if (thread.origin) return
  const screen = ui()
  if (screen.page !== 'code' && !(screen.page === 'thread' && screen.thread === thread.id)) return
  events.dispatchEvent(
    new CustomEvent<Request>(route(thread.id, screen.page === 'code'), { detail: { initial, entry } }),
  )
}

/** A conversation can be shown in the main view and in its project.
 * Only the editor that received the request provides its visible draft. */
export function ContextPanel({ thread, draft }: Pick<ContextProps, 'thread' | 'draft'>) {
  const [view, open] = useState<Request>()
  const key = route(thread.id, !!draft)
  useEffect(() => {
    const handler = (event: Event) => open((event as CustomEvent<Request>).detail)
    const close = () => open(undefined)
    events.addEventListener(key, handler)
    window.addEventListener('lingyuan:scope-leave', close)
    window.addEventListener('lingyuan:sign-out', close)
    return () => {
      events.removeEventListener(key, handler)
      window.removeEventListener('lingyuan:scope-leave', close)
      window.removeEventListener('lingyuan:sign-out', close)
    }
  }, [key])
  return !thread.origin && view
    ? createPortal(
        <Suspense fallback={null}>
          <Inspector thread={thread} draft={draft} {...view} close={() => open(undefined)} />
        </Suspense>,
        document.body,
      )
    : null
}

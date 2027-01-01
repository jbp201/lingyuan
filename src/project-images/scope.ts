import type { Binding } from '../core/types'
import { data, threadById, ui, useData, useStoreStatus, useUI } from '../core/app'
import { fileAccess } from '../core/file-access'
import { resolveConversation } from '../core/conversation-model'
import { account, useAccount } from '../core/models'
import { projectReady, useProjectChat } from '../core/project-chat'
import { useCode } from '../core/workspace'
import type { ImageContext } from './access'

export type ImageReviewOptions = ImageContext & { binding: Binding; active: () => boolean }

function foreground(opts: ImageReviewOptions) {
  if (document.hidden || !document.hasFocus()) return false
  const view = ui()
  if (view.page === 'thread') return view.thread === opts.thread
  if (
    view.page !== 'code' ||
    !projectReady(opts.project) ||
    useProjectChat.getState().session?.active !== opts.thread
  )
    return false
  const dock = document.querySelector('.lyc-assistant:not([hidden]) .ly-project-assistant')
  return !!dock?.getClientRects().length
}

/** A departed request may not resume after switching back. Keep this
 * guard until the run's final cleanup, including after approval disposal.
 * Checking the guard never opens a file or obtains a new directory lease. */
export function watchTarget(options: ImageReviewOptions, invalid: () => void) {
  const { owner, thread, binding, project, work } = options
  const session = useStoreStatus.getState()
  const original = threadById(thread)
  const access = fileAccess(original?.workspace?.access)
  let run: string | undefined,
    closed = false
  const release: (() => void)[] = []
  function current() {
    if (closed) return false
    try {
      const t = threadById(thread),
        app = useCode.getState()
      if (
        !run ||
        !session.ready ||
        useStoreStatus.getState() !== session ||
        session.scope !== owner ||
        !options.active() ||
        !foreground(options) ||
        account().signingOut ||
        account().authBusy ||
        !t ||
        !original ||
        t.origin ||
        t.archived ||
        t.sourceUnavailable ||
        t.created !== original.created ||
        t.project !== original.project ||
        t.private !== original.private ||
        t.workspace?.id !== project.id ||
        fileAccess(t.workspace.access) !== access ||
        project.kind !== 'desktop' ||
        app.owner !== owner ||
        app.workspace !== work ||
        work.getState().opening ||
        work.assertCurrent(project.lease).id !== project.id
      )
        return false
      const selected = resolveConversation(data(), account().snapshot, t).binding
      // Check the actual saved object. Replacing a scheme under the same ID
      // (including a changed endpoint) requires a new check by the user.
      if (!selected || selected !== binding) return false
      const at = t.entries.findIndex((m) => m.id === run)
      const ask = t.entries[at - 1],
        reply = t.entries[at]
      return !!(
        ask?.role === 'user' &&
        reply?.role === 'assistant' &&
        (reply.state === 'running' || reply.state === 'review') &&
        ask.bindingId === binding.id &&
        reply.model === binding.route.model &&
        (ask.mode === 'execute' || ask.mode === 'plan') &&
        !ask.sentBy &&
        !ask.origin &&
        !reply.origin &&
        !ask.contextForeign &&
        !reply.contextForeign &&
        !ask.windowTask &&
        !reply.windowTask &&
        !ask.writing &&
        !ask.planStep &&
        !ask.consultOnly &&
        !ask.onlyReply &&
        !ask.interrupted &&
        !reply.interrupted &&
        !ask.attachments?.some((a) => a.analysis || a.work || a.sourceVersion)
      )
    } catch {
      return false
    }
  }
  function close() {
    if (closed) return
    closed = true
    for (const stop of release.splice(0)) stop()
    invalid()
  }
  function active() {
    if (!run) return false
    const ok = current()
    if (!ok) close()
    return ok
  }
  function start(id: string) {
    if (closed || !id || (run && run !== id)) return false
    if (run) return active()
    run = id
    if (!active()) return false
    const check = () => {
      active()
    }
    release.push(
      useUI.subscribe(check),
      useData.subscribe(check),
      useAccount.subscribe(check),
      useCode.subscribe(check),
      useStoreStatus.subscribe(check),
      useProjectChat.subscribe(check),
      work.subscribe(check),
    )
    for (const type of ['blur', 'pagehide', 'lingyuan:scope-leave', 'lingyuan:sign-out']) {
      window.addEventListener(type, close)
      release.push(() => window.removeEventListener(type, close))
    }
    document.addEventListener('visibilitychange', check)
    release.push(() => document.removeEventListener('visibilitychange', check))
    if (ui().page === 'code') {
      const pane = document.querySelector('.lyc-assistant')
      if (pane) {
        const observer = new MutationObserver(check)
        observer.observe(pane, { attributes: true, attributeFilter: ['hidden'] })
        release.push(() => observer.disconnect())
      }
    }
    return active()
  }
  return { start, active, close }
}

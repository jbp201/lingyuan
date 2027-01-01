import { ipcRenderer } from 'electron'
import {
  cancelChannel,
  channel,
  denied,
  validJob,
  verified,
  type Job,
  type PageCheckBridge,
} from '../../src/code/page-check/contract'

type Slot = { job: Job; authorized: number }
const foreground = () =>
  document.visibilityState === 'visible' && document.hasFocus() && !document.querySelector('dialog[open]')

/** Only the immutable copy staged before a real local approval can start.
 * The page being checked has no preload, bridge or IPC channel. */
export function pageCheckBridge(): PageCheckBridge {
  const pending = new Map<string, Slot>()
  let running: string | undefined
  function stop(ticket: string) {
    pending.delete(ticket)
    if (running === ticket) ipcRenderer.send(cancelChannel, ticket)
  }
  const leave = () => {
    pending.clear()
    if (running) stop(running)
  }
  for (const name of ['pagehide', 'beforeunload', 'lingyuan:scope-leave', 'lingyuan:sign-out'])
    window.addEventListener(name, leave, true)
  window.addEventListener('blur', () => {
    for (const slot of pending.values()) slot.authorized = 0
    if (running) stop(running)
  })
  window.addEventListener(
    'click',
    (event) => {
      if (
        !event.isTrusted ||
        event.button !== 0 ||
        !foreground() ||
        !navigator.userActivation.isActive ||
        !(event.target instanceof Element)
      )
        return
      const button = event.target.closest<HTMLButtonElement>('button[data-ly-check-call]')
      if (
        !button ||
        button.disabled ||
        !button.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
        (event.detail === 0 && document.activeElement !== button)
      )
        return
      const r = button.getBoundingClientRect()
      if (
        r.width < 1 ||
        r.height < 1 ||
        !button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      )
        return
      const { lyCheckCall, lyCheckRun, lyCheckTicket } = button.dataset
      for (const [ticket, slot] of pending) {
        const { job } = slot
        if (job.call !== lyCheckCall || job.run !== lyCheckRun) continue
        if (
          job.manual
            ? ticket === lyCheckTicket && button.closest('details.ly-page-report[open]')
            : !lyCheckTicket && button.closest('.approval')
        )
          slot.authorized = performance.now() + 10000
      }
    },
    true,
  )
  return {
    stage(job) {
      if (pending.size >= 8 || !validJob(job)) throw Error('网页复核内容无效或等待中的申请过多。')
      for (const slot of pending.values())
        if (slot.job.call === job.call && slot.job.run === job.run)
          throw Error('这项网页核对已在等待确认。')
      const ticket = crypto.randomUUID()
      pending.set(ticket, { job, authorized: 0 })
      return ticket
    },
    async run(ticket) {
      const slot = pending.get(ticket)
      pending.delete(ticket)
      if (!slot || !slot.authorized || performance.now() > slot.authorized || !foreground() || running)
        return denied('unavailable')
      running = ticket
      try {
        const result = await ipcRenderer.invoke(channel, ticket, slot.job)
        return verified(result, slot.job.trial.steps.length)
      } catch {
        return denied('unavailable')
      } finally {
        running = undefined
      }
    },
    stop,
  }
}

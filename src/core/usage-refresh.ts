// New API can update balances in batches after log rows already exist.
// Trailing refresh only. Parallel tasks in the same session share the read.
// No prompt or model request is retried by this queue.
type Session = { accountId: number; sessionId: string }

type Readiness = 'ready' | 'paused' | 'retired'

export function usageRefresh(
  state: (session: Session) => Readiness,
  fetchAccount: (session: Session) => Promise<boolean>,
  report: (pending: boolean, refreshed: boolean) => void,
) {
  let pending: (Session & { due: number }) | undefined
  let active = false
  let alarm: ReturnType<typeof setTimeout> | undefined
  let epoch = 0
  const clear = () => {
    clearTimeout(alarm)
    pending = undefined
    epoch++
    report(false, false)
  }
  const resume = () => {
    clearTimeout(alarm)
    const current = pending
    if (!current || active) return
    const ready = state(current)
    if (ready === 'retired') return clear()
    if (ready !== 'ready') return
    const remaining = current.due - performance.now()
    if (remaining > 0) {
      alarm = setTimeout(resume, Math.min(remaining, 6500))
      return
    }
    active = true
    const ticket = epoch
    pending = undefined
    const finish = (ok: boolean) => {
      active = false
      if (ticket === epoch && !pending) report(false, ok && state(current) !== 'retired')
      resume()
    }
    void fetchAccount(current).then(finish, () => finish(false))
  }
  return {
    queue(session: Session, urgent = false) {
      if (state(session) === 'retired') return
      const due = performance.now() + (urgent ? 0 : 6500)
      pending = { accountId: session.accountId, sessionId: session.sessionId, due }
      report(true, false)
      resume()
    },
    resume,
    clear,
  }
}

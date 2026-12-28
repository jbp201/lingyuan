import { data, useData } from '../core/app'
import { platform } from '../platform'
import { reminderAt } from './dates'
import { planner } from './store'
import type { PlannerNotice } from './contracts'

export function startPlannerReminders(
  owner: string,
  notify: (notice: PlannerNotice) => void | Promise<void>,
): () => void {
  const store = planner(owner)
  let disposed = false,
    working = false
  let retryAfter = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const live = () => !disposed && store.active()
  function schedule() {
    clearTimeout(timer)
    if (!live() || working) return
    const now = Date.now()
    let next = 60000 - (now % 60000) + 100
    if (store.read().reminders && data().notify) {
      for (const item of store.upcoming(now)) next = Math.min(next, Math.max(20, reminderAt(item) - now))
    }
    timer = setTimeout(() => void check(), Math.max(next, retryAfter - now))
  }
  async function check() {
    if (working || !live()) return
    working = true
    try {
      await store.load()
      if (!live()) return
      const now = Date.now()
      store.tick()
      if (
        !store.read().reminders ||
        !data().notify ||
        !store.upcoming(now).some((task) => reminderAt(task) <= now)
      )
        return
      // Reserve once on disk before invoking a native notification. A wake, remount, or
      // second window cannot replay the same reminder. Forgotten alerts expire in one hour.
      const due = await store.claim(now)
      if (!live() || !due.length || !data().notify || !store.read().reminders) return
      await notify({
        scope: owner,
        taskId: due[0].id,
        title: '灵元 · 日程提醒',
        body:
          due.length === 1
            ? '有一项日程需要关注，打开灵元查看。'
            : '有 ' + due.length + ' 项日程需要关注，打开灵元查看。',
      })
    } catch {
      // Do not loop or request permission after a denied platform notification.
      retryAfter = Date.now() + 60000
    } finally {
      working = false
      schedule()
    }
  }
  const resume = () => {
    if (!document.hidden) void check()
  }
  const disconnect = store.subscribe(schedule)
  const changes = useData.subscribe((next, prev) => {
    if (next.notify !== prev.notify) schedule()
  })
  const native = platform.onResume?.(() => void check())
  const stop = () => {
    if (disposed) return
    disposed = true
    clearTimeout(timer)
    disconnect()
    changes()
    native?.()
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('focus', resume)
    window.removeEventListener('lingyuan:scope-leave', stop)
    window.removeEventListener('lingyuan:sign-out', stop)
  }
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('focus', resume)
  window.addEventListener('lingyuan:scope-leave', stop)
  window.addEventListener('lingyuan:sign-out', stop)
  void check()
  return stop
}

import { data, go, openPlan, openThread, scope, threadById, toast, update } from './app'
import { platform } from '../platform'
import type { NoticeTarget } from '../platform/contracts'
import { create } from 'zustand'

export const useDeferredNotice = create<{ target?: NoticeTarget }>(() => ({}))
export const dismissNotice = () => useDeferredNotice.setState({ target: undefined })
window.addEventListener('lingyuan:scope-leave', dismissNotice)

export function remind(title: string, body: string, page: NoticeTarget['page'], thread?: string) {
  if (!data().notify || !platform.notify) return
  void platform.notify(title, body, { scope: scope(), page, thread }).catch(() => {})
}
export function followNotice(target: NoticeTarget) {
  if (target.scope !== scope()) {
    toast('这条提醒来自另一个账号。请切换到原账号后查看。', 'alert')
    return
  }
  if (document.querySelector('dialog[open]')) {
    useDeferredNotice.setState({ target })
    return
  }
  dismissNotice()
  if (target.page === 'planner') openPlan({ taskId: target.taskId })
  else if (target.page === 'thread') {
    if (target.thread && threadById(target.thread)) openThread(target.thread)
    else {
      go('tasks')
      toast('这条任务已移除，或尚未同步到本机。')
    }
  } else if (target.page === 'link' || target.page === 'tasks' || target.page === 'usage') go(target.page)
}
export async function enableNotifications() {
  const owner = scope()
  if (!platform.notify) return false
  const state = await platform.notificationPermission?.()
  if (state === 'denied') {
    await platform.openNotificationSettings?.()
    return false
  }
  if (state === 'prompt' && !(await platform.requestNotificationPermission?.())) return false
  if (scope() !== owner) return false
  update({ notify: true })
  return true
}

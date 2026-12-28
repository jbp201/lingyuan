import { data, go, openThread, scope, threadById, toast } from './app'
import { platform } from '../platform'
import type { NoticeTarget } from '../platform/contracts'

export function remind(title: string, body: string, page: NoticeTarget['page'], thread?: string) {
  if (!data().notify || !platform.notify) return
  void platform.notify(title, body, { scope: scope(), page, thread }).catch(() => {})
}
export function followNotice(target: NoticeTarget) {
  if (target.scope !== scope()) {
    toast('这条提醒来自另一个账号。请切换到原账号后查看。', 'alert')
    return
  }
  if (target.page === 'thread') {
    if (target.thread && threadById(target.thread)) openThread(target.thread)
    else {
      go('tasks')
      toast('这条任务已移除，或尚未同步到本机。')
    }
  } else if (target.page === 'link' || target.page === 'tasks' || target.page === 'usage') go(target.page)
}

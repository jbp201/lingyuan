import type { ChatEntry } from '../core/types'
import type { TaskQuestion } from '../core/questions'
import { taskHint, declinedFile } from '../core/task-mode'
import { deliverableTurn } from './policy'

export function completeAnswers(items: TaskQuestion[] | undefined) {
  return (
    !!items?.length &&
    items.every((item) => {
      const answer = item.answer?.trim()
      return (
        !!answer &&
        !declinedFile(answer) &&
        !/(?:（跳过）|取消|算了|停下|暂停|先不|不要做|不用做|不用了|别做|不做|不需要了|暂缓|不用生成|不要生成|只看|只回复|只要文字|先讨论|[（(]未答|\b(?:skip|cancel|stop|not now|no files?|never mind|don['’]?t|do not)\b)/iu.test(
          answer,
        )
      )
    })
  )
}
// Narrowly scoped to a previously requested, independent deliverable.
// An answer cannot opt in to writing a project or driving the desktop.
export function requestedAfterQuestion(user: ChatEntry, workspace: boolean) {
  if (
    !deliverableTurn(user) ||
    user.windowTask ||
    user.onlyReply ||
    user.goal?.target === 'project' ||
    (workspace && !user.goal) ||
    (user.web && user.web !== 'off')
  )
    return
  const hint = taskHint(user.text)
  const type = user.goal?.target ?? (hint.direct && !hint.explain ? hint.format : undefined)
  if (type) return type === 'files' ? 'create_files' : 'create_work'
}

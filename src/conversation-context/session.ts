import { id, patchThread, saveLocal, scope, threadById, ui, useStoreStatus } from '../core/app'
import { account } from '../core/models'
import { useProjectChat } from '../core/project-chat'
import type { Thread } from '../core/types'
import { checkpoint } from './extract'
import { occupied, type HistoryRange, type RecentTurn } from './policy'
import { clearGoals } from './goals'
import { briefText } from './brief'

export function activeThread(thread: Thread) {
  const current = ui()
  return current.page === 'thread'
    ? current.thread === thread.id
    : current.page === 'code' &&
        !!thread.workspace &&
        useProjectChat.getState().session?.active === thread.id
}

/** Compare against the data which the user reviewed. A running or queued
 * request always finishes using its original context. No send or draft edit. */
function editable(owner: string, base: Thread) {
  const live = threadById(base.id)
  if (
    !useStoreStatus.getState().ready ||
    scope() !== owner ||
    account().signingOut ||
    account().authBusy ||
    !live ||
    live.origin ||
    !activeThread(live)
  )
    throw Error('原对话或账号已切换，请返回本机原对话。')
  if (occupied(live)) throw Error('请等当前任务和排队消息结束后再整理。')
  if (
    live.entries !== base.entries ||
    live.localContext !== base.localContext ||
    live.brief !== base.brief ||
    live.historyRange !== base.historyRange ||
    live.project !== base.project ||
    live.workspace?.id !== base.workspace?.id ||
    live.private !== base.private
  )
    throw Error('对话已更新。请重新打开上下文，核对最新范围。')
  return live
}
export function saveBrief(owner: string, base: Thread, value: string) {
  const live = editable(owner, base)
  if (live.originNode || live.sourceUnavailable || live.remoteSpace) throw Error('请在本机对话设置要点。')
  const text = briefText(value)
  const brief = text
    ? { id: id(), ownerThread: live.id, folder: live.workspace?.id, project: live.project, text }
    : undefined
  patchThread(live.id, () => ({ brief }))
  void saveLocal().catch(() => {})
}

export function setHistoryRange(owner: string, base: Thread, range?: HistoryRange) {
  const live = editable(owner, base)
  if (live.historyRange === range) return
  patchThread(live.id, () => ({ historyRange: range, goalRelay: clearGoals(live) }))
  void saveLocal().catch(() => {})
}
export function setGoalRelay(owner: string, base: Thread, enabled: boolean) {
  const live = editable(owner, base)
  if (live.localContext || live.historyRange || live.private || live.goalRelay !== base.goalRelay)
    throw Error('当前接续范围已变化，请重新打开上下文。')
  patchThread(live.id, () => ({ goalRelay: enabled ? undefined : { off: true } }))
  void saveLocal().catch(() => {})
}
export function applyContext(owner: string, base: Thread, text?: string, reviewed?: RecentTurn[]) {
  const live = editable(owner, base)
  const localContext = text === undefined ? undefined : checkpoint(live, text, id(), Date.now(), reviewed)
  // No message, timestamp or sync event. Profile.save persists the thread
  // header in the same account's encrypted local transaction as other fields.
  patchThread(live.id, () => ({ localContext, historyRange: undefined, goalRelay: clearGoals(live) }))
  void saveLocal().catch(() => {}) // saveLocal reports write failure and retains its dirty flag.
}

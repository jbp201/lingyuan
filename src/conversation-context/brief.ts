import type { ChatEntry, Thread } from '../core/types'
import { blocked, cleaned, usable } from './policy'

export const briefLimit = 1600

export type ThreadBrief = {
  id: string
  ownerThread: string
  project?: string
  folder?: string
  text: string
}

export function briefText(value: string) {
  const raw = value.trim()
  if (raw.length > briefLimit) throw Error('要点最多 1,600 字符，请缩短。')
  if (!raw) return ''
  const safe = cleaned(raw)
  if (safe !== raw || !usable(raw)) throw Error('请用普通文字写下要点，去掉密钥、网址、代码块和操作记录。')
  return safe
}

export function savedBrief(thread: Thread) {
  const item = thread.brief
  if (
    !item ||
    thread.origin ||
    thread.originNode ||
    item.ownerThread !== thread.id ||
    typeof item.id !== 'string' ||
    !item.id ||
    typeof item.text !== 'string'
  )
    return
  try {
    if (briefText(item.text) === item.text && item.text) return item
  } catch {
    return
  }
}

export function sameBriefScope(thread: Thread, item: ThreadBrief) {
  return item.folder === thread.workspace?.id && item.project === thread.project
}

/** Only the primary, local conversation gets this user-entered background.
 * No delegated, paired, window, web or independent request inherits it. */
export function briefForTurn(thread: Thread, user: ChatEntry) {
  if (
    user.freshTurn ||
    thread.historyRange ||
    thread.sourceUnavailable ||
    thread.remoteSpace ||
    user.role !== 'user' ||
    blocked(thread, user) ||
    user.planStep ||
    user.attachments?.some((item) => item.analysis || item.sourceVersion || item.work?.focused) ||
    (user.web && user.web !== 'off')
  )
    return
  const item = savedBrief(thread)
  return item && sameBriefScope(thread, item) ? item : undefined
}

import { data, go, id, replaceThread, show, ui } from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import { resolveConversation } from '../core/conversation-model'
import { account } from '../core/models'
import { useComputer } from '../computer/session'
import { placeAt, quotation } from '../materials/mentions/find'
import { maxText, withClip, type Topic, type Turn } from './model'
import { busy, type Room } from './session'

export function addQuote(room: Room, topic: string, expected: string, text: string) {
  room.require()
  if (room.current().id !== topic || ui().draft !== expected)
    throw Error('主草稿或话题已变动，请重新核对。')
  if (!text.trim()) throw Error('请先选取要引用的文字。')
  const result = placeAt(
    { draft: expected, query: '', from: expected.length, to: expected.length },
    quotation('侧聊摘录', text.trim()),
  )
  if (result.draft.length > maxText) throw Error('追加后超过 60,000 字符，请缩短摘录。')
  show({ draft: result.draft })
  return result.draft
}

export function included(topic: Topic) {
  return topic.turns.filter((t) => t.state !== 'running' && t.reply.trim())
}
export type CopySettings = {
  name: string
  selected: Set<string>
  includeClip: boolean
  includeDraft: boolean
}
export function copyQuestion(turn: Turn, include: boolean) {
  return withClip(turn.question, include ? turn.clip : undefined)
}

/** Materialize an explicit, local copy from displayed fields. Never spread
 * the original Thread or bring its workspace, skills or grants along. */
export function makeConversation(room: Room, topicId: string, settings: CopySettings) {
  const parent = room.require()
  // go() revokes a live computer grant on navigation. Never interrupt it
  // as a side effect of promoting a topic.
  const grant = useComputer.getState()
  if (grant.status === 'active' || grant.status === 'paused')
    throw Error('当前有已授权的窗口操作。请在窗口操作结束后再另存并打开新对话。')
  if (account().signingOut || account().authBusy) throw Error('账号正在切换，请稍后重试。')
  const current = room.current()
  if (current.id !== topicId || busy(current)) throw Error('话题已变化，请重新核对。')
  const pairs = included(current).filter((t) => settings.selected.has(t.id))
  if (!pairs.length || pairs.length !== settings.selected.size) throw Error('请重新选择要保存的问答。')
  const title = settings.name.trim()
  if (!title) throw Error('请填写新对话的名称。')
  const now = Date.now()
  const entries: ChatEntry[] = pairs.flatMap((t) => [
    {
      id: id(),
      role: 'user',
      at: t.started,
      text: copyQuestion(t, settings.includeClip),
      mode: 'chat',
      composerMode: 'chat',
      web: 'off',
      usePriorMaterials: false,
    },
    {
      id: id(),
      role: 'assistant',
      at: t.ended ?? t.started,
      text: t.reply,
      model: t.model,
      state: t.state === 'done' ? 'done' : 'stopped',
      mode: 'chat',
      web: 'off',
      ...(t.state === 'done' ? {} : { info: '侧聊中的未完成回答。' }),
    },
  ])
  const chosen = resolveConversation(data(), account().snapshot, parent)
  const result: Thread = {
    id: id(),
    title,
    created: now,
    updated: now,
    entries,
    private: true,
    mode: 'chat',
    composerMode: 'chat',
    usePriorMaterials: false,
    chatBinding: chosen.id || undefined,
  }
  const draft = settings.includeDraft ? current.draft : ''
  replaceThread(result)
  // go() preserves the previous thread's draft and attachments through
  // the application's ordinary draft manager before opening this clean copy.
  go('thread', { thread: result.id, mode: 'chat', draft, attachments: [], web: 'off', localOnly: true })
  return result.id
}

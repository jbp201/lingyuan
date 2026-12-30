import { data, id, safeError, scope, threadById, ui, useData, useStoreStatus } from '../core/app'
import { account, engine } from '../core/models'
import { selectConversation } from '../core/conversation-model'
import type { Binding } from '../core/types'
import { effectiveThinking } from '../engine/effort'
import type { RunResult, Thinking } from '../engine'
import {
  allowedEntry,
  empty,
  latest,
  prepare,
  requestFor,
  type Plan,
  type Clip,
  type Seed,
  type Threads,
  type Topic,
  type Turn,
} from './model'

type Stop = 'paused' | 'stopped'
type Job = {
  id: string
  topic: string
  controller: AbortController
  answer: string
  timer?: ReturnType<typeof setTimeout>
}
function fresh(seed?: Clip): Topic {
  return {
    id: id(),
    draft: '',
    clip: seed ? { entry: seed.entry, text: seed.text } : undefined,
    useClip: !!seed,
    history: true,
    turns: [],
  }
}
function initial(): Threads {
  const first = fresh()
  return { active: first.id, topics: [first] }
}
const rooms = new Map<string, Room>()

/** Runtime-only history is owned by this account and one original thread.
 * There is no second database of conversations to leak after deletion. */
export class Room {
  readonly owner: string
  readonly thread: string
  private listeners = new Set<() => void>()
  private state = initial()
  private job?: Job
  private disposed = false
  constructor(owner: string, thread: string) {
    this.owner = owner
    this.thread = thread
  }
  get = () => this.state
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  current = () => this.state.topics.find((t) => t.id === this.state.active)!
  private publish(next: Threads) {
    if (this.disposed) return
    this.state = next
    for (const notify of this.listeners) notify()
  }
  private editTopic(key: string, f: (item: Topic) => Topic) {
    if (!this.state.topics.some((t) => t.id === key)) return
    this.publish({ ...this.state, topics: this.state.topics.map((t) => (t.id === key ? f(t) : t)) })
  }
  private changeTurn(job: Job, patch: Partial<Turn>) {
    this.editTopic(job.topic, (t) => {
      if (!t.turns.some((r) => r.id === job.id)) return t
      return { ...t, turns: t.turns.map((r) => (r.id === job.id ? { ...r, ...patch } : r)) }
    })
  }
  require() {
    const here = ui()
    const thread = threadById(this.thread)
    if (
      this.disposed ||
      !useStoreStatus.getState().ready ||
      scope() !== this.owner ||
      !thread ||
      thread.origin ||
      here.page !== 'thread' ||
      here.thread !== thread.id
    )
      throw Error('原对话或账号已切换，请重新打开侧聊。')
    return thread
  }
  edit(key: string, patch: Partial<Pick<Topic, 'clip' | 'draft' | 'history' | 'useClip'>>) {
    this.require()
    if (key !== this.state.active) throw Error('侧聊话题已切换，请重新核对。')
    this.editTopic(key, (t) => ({ ...t, ...patch }))
  }
  open(seed?: Seed) {
    const thread = this.require()
    if (!seed) return
    const source = thread.entries.find((m) => m.id === seed.entry)
    if (!allowedEntry(source) || !seed.text?.trim()) throw Error('选段来源已变化，未带入文字。请重新选择。')
    const topic = this.current()
    if (!topic.turns.length && topic.clip?.entry === seed.entry && topic.clip.text === seed.text) {
      if (!topic.useClip) this.edit(topic.id, { useClip: true })
      return
    }
    if (this.job) this.stop('paused')
    this.startTopic(seed)
  }
  startTopic(seed?: Clip) {
    this.require()
    if (this.job) throw Error('请先暂停或停止当前侧聊。')
    if (!seed && empty(this.current())) return
    const topic = fresh(seed)
    this.publish({ active: topic.id, topics: [topic, ...this.state.topics.filter((t) => !empty(t))] })
  }
  switchTo(key: string) {
    this.require()
    if (this.job) throw Error('请先暂停或停止当前侧聊。')
    if (this.state.topics.some((t) => t.id === key))
      this.publish({ active: key, topics: this.state.topics.filter((t) => t.id === key || !empty(t)) })
  }
  remove(key?: string) {
    this.require()
    if (this.job) throw Error('请先暂停或停止当前侧聊。')
    const list = key ? this.state.topics.filter((t) => t.id !== key) : []
    this.publish(
      list.length
        ? {
            active: list.some((t) => t.id === this.state.active) ? this.state.active : list[0].id,
            topics: list,
          }
        : initial(),
    )
  }
  stop(state: Stop) {
    const live = this.job
    if (!live) return
    this.job = undefined
    clearTimeout(live.timer)
    live.controller.abort()
    this.changeTurn(live, { reply: live.answer, state, ended: Date.now() })
  }
  async send(topic: Topic, reviewed: Plan, binding: Binding, effort: Thinking) {
    const thread = this.require()
    if (this.job) throw Error('侧聊正在回答，请稍候。')
    const activeTopic = this.current()
    if (activeTopic.id !== topic.id) throw Error('侧聊已更新，请重新核对范围。')
    const current = selectConversation(thread, thread.project, undefined, true)
    if (
      account().signingOut ||
      account().authBusy ||
      !current ||
      current.id !== binding.id ||
      current.route !== binding.route
    )
      throw Error('所选模型方案已变化，请核对当前方案后重试。')
    const thinking = effectiveThinking(current.route, ui().effort ?? thread.effort ?? data().thinking)
    if (thinking !== effort) throw Error('思考设置已变化，请重新确认。')
    const plan = prepare(activeTopic, current, reviewed.resume)
    if (plan.clip?.entry && !allowedEntry(thread.entries.find((e) => e.id === plan.clip!.entry)))
      throw Error('原消息已移除。请取消带入该片段，或明确填写新的参考文字。')
    if (
      plan.question !== reviewed.question ||
      plan.clip !== reviewed.clip ||
      plan.follows !== reviewed.follows ||
      plan.messages.length !== reviewed.messages.length ||
      plan.messages.some(
        (m, i) => m.content !== reviewed.messages[i]?.content || m.role !== reviewed.messages[i]?.role,
      )
    )
      throw Error('本轮材料已更改，请重新核对。')
    const key = id()
    const active: Job = { id: key, topic: topic.id, controller: new AbortController(), answer: '' }
    const turn: Turn = {
      id: key,
      question: plan.question,
      clip: plan.clip,
      follows: plan.follows,
      reply: '',
      state: 'running',
      model: current.route.model,
      bindingName: current.name,
      bindingId: current.id,
      started: Date.now(),
      rounds: 0,
      sentHistory: plan.history,
      omitted: plan.omitted,
    }
    this.job = active
    this.editTopic(topic.id, (t) => ({
      ...t,
      draft: plan.resume ? t.draft : '',
      turns: [...t.turns, turn],
    }))
    const flush = () => {
      active.timer = undefined
      if (this.job === active && !this.disposed) this.changeTurn(active, { reply: active.answer })
    }
    try {
      // The shared engine records each response, including interrupted runs,
      // exactly once. No shared runner, main-turn abort handle or tool palette.
      const result = await engine.run(
        { ...requestFor(current.route, plan.messages, thinking), id: key },
        {
          signal: active.controller.signal,
          tools: [],
          onlyReply: true,
          onEvent: (event) => {
            if (this.job !== active || this.disposed) return
            if (event.type === 'text') {
              active.answer += event.delta
              if (!active.timer) {
                const n = active.answer.length
                active.timer = setTimeout(flush, n < 8_000 ? 64 : n < 32_000 ? 145 : 280)
              }
            }
          },
        },
      )
      this.finish(active, result)
    } catch (e) {
      if (this.job === active && !this.disposed) {
        this.job = undefined
        this.changeTurn(active, {
          state: 'failed',
          error: safeError(e),
          reply: active.answer,
          ended: Date.now(),
        })
      }
    } finally {
      clearTimeout(active.timer)
    }
  }
  private finish(active: Job, result: RunResult) {
    if (this.disposed || scope() !== this.owner) return
    const actual = result.rounds.at(-1)?.model
    const receipt: Partial<Turn> = {
      usage: result.usage,
      rounds: result.rounds.length,
      ...(actual ? { model: actual } : {}),
    }
    if (this.job !== active) {
      // The user already froze this text. A delayed receipt may update its
      // counters, but not the answer, its status or a newer conversation.
      this.changeTurn(active, receipt)
      return
    }
    this.job = undefined
    const reply = result.text || active.answer
    const state =
      result.status === 'completed' && reply.trim()
        ? 'done'
        : result.status === 'cancelled'
          ? 'stopped'
          : result.status === 'limit'
            ? 'limit'
            : 'failed'
    this.changeTurn(active, {
      ...receipt,
      reply,
      state,
      ended: Date.now(),
      error:
        state === 'failed' || state === 'limit' ? safeError(result.error || '未收到完整回答。') : undefined,
    })
  }
  detach() {
    this.stop('paused')
    queueMicrotask(() => {
      if (this.listeners.size || this.disposed) return
      if (this.state.topics.every(empty) && rooms.get(this.thread) === this) {
        rooms.delete(this.thread)
        this.dispose()
      }
    })
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    const task = this.job
    this.job = undefined
    if (task) {
      clearTimeout(task.timer)
      task.controller.abort()
    }
    this.state = initial()
    for (const f of this.listeners) f()
    this.listeners.clear()
  }
}

export function roomFor(owner: string, thread: string) {
  const prior = rooms.get(thread)
  if (prior?.owner === owner) return prior
  prior?.dispose()
  const room = new Room(owner, thread)
  if (
    useStoreStatus.getState().ready &&
    owner === scope() &&
    threadById(thread) &&
    !threadById(thread)?.origin
  )
    rooms.set(thread, room)
  return room
}
export function busy(topic: Topic) {
  return latest(topic)?.state === 'running'
}
function clearRooms() {
  for (const room of rooms.values()) room.dispose()
  rooms.clear()
}
window.addEventListener('lingyuan:scope-leave', clearRooms)
window.addEventListener('lingyuan:sign-out', clearRooms)
useData.subscribe((next, previous) => {
  if (!rooms.size || next.threads === previous.threads) return
  for (const [key, item] of rooms) {
    const source = next.threads.find((t) => t.id === key)
    if (!source || source.origin || item.owner !== scope()) {
      rooms.delete(key)
      item.dispose()
    }
  }
})

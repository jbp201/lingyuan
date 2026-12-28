import { safeError, scope } from '../core/app'
import { readData, writeData } from '../core/storage'
import { bucket, dateKey, reminderAt } from './dates'
import { duplicates, finish, normalize } from './tasks'
import { usePlannerStatus } from './status'
import type { Change, Task, TaskState } from './contracts'

interface Disk {
  items: Task[]
  reminders: boolean
  delivered: Record<string, string>
}
export interface PlannerView {
  ready: boolean
  items: Task[]
  now: number
  reminders: boolean
  reminderError?: string
  error?: string
}
const empty = (): Disk => ({ items: [], reminders: false, delivered: {} })
type Commit<T> = { update?: Disk; value: T }
type Operation<T> = (disk: Disk) => Commit<T> | Promise<Commit<T>>

export class PlannerStore {
  readonly scope: string
  readonly #key: string
  #state: PlannerView = { ready: false, items: [], now: Date.now(), reminders: false }
  #listeners = new Set<() => void>()
  #tail = Promise.resolve()
  #initial?: Promise<void>
  #disposed = false
  #channel?: BroadcastChannel
  #ledger: Record<string, string> = {}
  // Remember OS acknowledgements even if persisting the receipt itself fails.
  #posted = new Map<string, string>()

  constructor(owner: string) {
    this.scope = owner
    this.#key = 'planner/v1/' + encodeURIComponent(owner)
    if (typeof BroadcastChannel !== 'undefined') {
      this.#channel = new BroadcastChannel(this.#key)
      this.#channel.onmessage = () => {
        if (!this.#disposed) void this.reload().catch(() => undefined)
      }
    }
  }
  read = () => this.#state
  subscribe = (notify: () => void) => {
    this.#listeners.add(notify)
    return () => {
      this.#listeners.delete(notify)
    }
  }
  active = () => !this.#disposed && scope() === this.scope
  #ensure() {
    if (!this.active()) throw new Error('当前账号已切换，请重新打开日程。')
  }
  #show(patch: Partial<PlannerView>) {
    if (!this.active()) return
    this.#state = { ...this.#state, ...patch }
    if (this.#state.ready && (patch.items !== undefined || patch.now !== undefined)) {
      const { items, now } = this.#state
      const today = dateKey(new Date(now))
      const count = { today: 0, overdue: 0 }
      for (const task of items) {
        const group = bucket(task, today, now)
        if (group === 'overdue' || group === 'today') count[group]++
      }
      const last = usePlannerStatus.getState()
      if (count.today !== last.today || count.overdue !== last.overdue) usePlannerStatus.setState(count)
    }
    for (const listener of this.#listeners) listener()
  }
  #accept(disk: Disk) {
    this.#ledger = disk.delivered
    for (const [id, when] of this.#posted) {
      if (this.#ledger[id] === when) this.#posted.delete(id)
    }
    this.#show({
      ready: true,
      items: disk.items,
      reminders: disk.reminders,
      now: Date.now(),
      error: undefined,
    })
  }
  #queue<T>(fn: () => Promise<T>): Promise<T> {
    const pending = this.#tail.then(fn)
    this.#tail = pending.then(
      () => undefined,
      () => undefined,
    )
    return pending
  }
  reload() {
    return this.#queue(async () => {
      this.#ensure()
      try {
        const disk = await readData<Disk>(this.#key, empty())
        this.#ensure()
        this.#accept(disk)
      } catch (error) {
        this.#show({ error: '无法读取本机日程。' + safeError(error) })
        throw error
      }
    })
  }
  load() {
    this.#initial ??= this.reload().catch((error) => {
      this.#initial = undefined
      throw error
    })
    return this.#initial
  }
  flush = () => this.#tail
  tick = () => this.#show({ now: Date.now() })

  // Every write is a transaction over the latest encrypted snapshot. Optimistic versions
  // keep a stale assistant approval or an open form from replacing a later change.
  #write<T>(operation: Operation<T>, signal?: AbortSignal) {
    return this.#queue(async () => {
      const commit = async () => {
        signal?.throwIfAborted()
        this.#ensure()
        const disk = await readData<Disk>(this.#key, empty())
        this.#ensure()
        let action: Commit<T>
        try {
          action = await operation(disk)
        } catch (error) {
          this.#accept(disk)
          throw error
        }
        const { update, value } = action
        signal?.throwIfAborted()
        if (update) {
          await writeData(this.#key, update)
          if (this.active()) {
            this.#accept(update)
            this.#channel?.postMessage('refresh')
          }
        } else this.#accept(disk)
        return value
      }
      return typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request(this.#key, commit)
        : commit()
    })
  }
  apply(changes: Change[], signal?: AbortSignal): Promise<Task[]> {
    return this.#write((disk) => {
      const unique = new Set(changes.map((row) => row.next.id))
      if (changes.length !== unique.size || !changes.length) throw new Error('请选择要保存的不同事项。')
      const other = disk.items.filter((task) => !unique.has(task.id))
      const known = new Map(disk.items.map((task) => [task.id, task]))
      const prepared = changes.map(({ next, previous }) => {
        const current = known.get(next.id)
        if ((current?.updated ?? null) !== previous) throw new Error('有事项已更新，请重新打开并核对。')
        return normalize({ ...next, updated: Math.max(Date.now(), (current?.updated ?? 0) + 1) })
      })
      const conflicts = duplicates(other, prepared)
      const at = conflicts.findIndex(Boolean)
      if (at >= 0) throw new Error('《' + prepared[at].title + '》' + conflicts[at] + '。未重复写入。')
      const delivered = { ...disk.delivered }
      for (const task of prepared) {
        const prior = known.get(task.id)
        if (!prior || prior.start !== task.start || prior.remindBefore !== task.remindBefore)
          delete delivered[task.id]
      }
      return { value: prepared, update: { ...disk, items: [...other, ...prepared], delivered } }
    }, signal)
  }
  save(task: Task, previous: number | null) {
    return this.apply([{ next: task, previous }]).then((rows) => rows[0])
  }
  setState(task: Task, state: TaskState) {
    return this.save(finish(task, state), task.updated)
  }
  remove(task: Task) {
    return this.removeBatch([task])
  }
  removeBatch(tasks: readonly Task[]) {
    return this.#write((disk) => {
      const expected = new Map(tasks.map((task) => [task.id, task.updated]))
      const delivered = { ...disk.delivered }
      const items = disk.items.filter((row) => {
        if (expected.get(row.id) !== row.updated) return true
        delete delivered[row.id]
        return false
      })
      if (!tasks.length || disk.items.length - items.length !== tasks.length)
        throw new Error('有事项已更新或已被移除，本次没有删除任何日程。')
      return {
        value: undefined,
        update: { ...disk, delivered, items },
      }
    })
  }
  setReminders(enabled: boolean) {
    return this.#write((disk) => ({ value: undefined, update: { ...disk, reminders: enabled } }))
  }
  reminderIssue(message?: string) {
    if (this.#state.reminderError !== message) this.#show({ reminderError: message })
  }
  get pendingReceipts() {
    return this.#posted.size > 0
  }
  // If the notification succeeded but the subsequent disk write failed, retry only
  // the receipt. A user may have moved or deleted the item since the last attempt.
  saveReceipts() {
    return this.#write<void>((disk) => {
      const delivered = { ...disk.delivered }
      const waiting = new Map(this.#posted)
      for (const task of disk.items) {
        const at = waiting.get(task.id)
        if (at !== undefined && at === String(reminderAt(task))) {
          delivered[task.id] = at
          waiting.delete(task.id)
        }
      }
      for (const id of waiting.keys()) this.#posted.delete(id)
      return { value: undefined, update: this.pendingReceipts ? { ...disk, delivered } : undefined }
    })
  }
  #waiting(task: Task, now: number, delivered: Record<string, string>) {
    const when = reminderAt(task)
    return (
      when > now - 3600000 &&
      Number.isFinite(when) &&
      delivered[task.id] !== String(when) &&
      this.#posted.get(task.id) !== String(when)
    )
  }
  upcoming(now: number) {
    return this.#state.items.filter((task) => this.#waiting(task, now, this.#ledger))
  }
  // The same account lock covers the fresh eligibility check, native dispatch and receipt.
  // An interrupted or rejected dispatch must not consume a reminder.
  deliverDue(notify: (due: Task[]) => Promise<boolean>) {
    return this.#write<void>(async (disk) => {
      if (!disk.reminders) return { value: undefined }
      const now = Date.now()
      const pending = disk.items.filter(
        (task) => reminderAt(task) <= now && this.#waiting(task, now, disk.delivered),
      )
      if (!pending.length || !(await notify(pending))) return { value: undefined }
      const delivered = { ...disk.delivered }
      for (const task of pending) {
        const when = String(reminderAt(task))
        delivered[task.id] = when
        this.#posted.set(task.id, when)
      }
      return { value: undefined, update: { ...disk, delivered } }
    })
  }
  dispose() {
    this.#disposed = true
    this.#listeners.clear()
    this.#channel?.close()
  }
}

let active: PlannerStore | undefined
function leave() {
  active?.dispose()
  active = undefined
  usePlannerStatus.setState({ today: 0, overdue: 0 })
}
export function planner(owner: string) {
  if (owner !== scope()) throw new Error('日程账号已切换。')
  if (!active || active.scope !== owner) {
    if (active) leave()
    active = new PlannerStore(owner)
  }
  return active
}
if (typeof window !== 'undefined') {
  window.addEventListener('lingyuan:scope-leave', leave)
  window.addEventListener('lingyuan:sign-out', leave)
  window.addEventListener('lingyuan:flush', (event) => {
    if (active)
      (event as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail.waitUntil(
        active.flush(),
      )
  })
}

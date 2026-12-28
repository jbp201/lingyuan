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
  error?: string
}
const empty = (): Disk => ({ items: [], reminders: false, delivered: {} })
type Operation<T> = (disk: Disk) => { update?: Disk; value: T }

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
        let action: ReturnType<Operation<T>>
        try {
          action = operation(disk)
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
    return this.#write((disk) => {
      const current = disk.items.find((row) => row.id === task.id)
      if (current?.updated !== task.updated) throw new Error('事项已更新，请重新打开并核对。')
      const delivered = { ...disk.delivered }
      delete delivered[task.id]
      return {
        value: undefined,
        update: { ...disk, delivered, items: disk.items.filter((row) => row.id !== task.id) },
      }
    })
  }
  setReminders(enabled: boolean) {
    return this.#write((disk) => ({ value: undefined, update: { ...disk, reminders: enabled } }))
  }
  upcoming(now: number) {
    return this.#state.items.filter((task) => {
      const when = reminderAt(task)
      return when > now - 3600000 && Number.isFinite(when) && this.#ledger[task.id] !== String(when)
    })
  }
  claim(now: number) {
    return this.#write<Task[]>((disk) => {
      if (!disk.reminders) return { value: [] }
      const delivered = { ...disk.delivered }
      const pending = disk.items.filter((task) => {
        const when = reminderAt(task)
        if (when > now || when <= now - 3600000 || delivered[task.id] === String(when)) return false
        delivered[task.id] = String(when)
        return true
      })
      return { value: pending, update: pending.length ? { ...disk, delivered } : undefined }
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

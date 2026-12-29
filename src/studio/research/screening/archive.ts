import { useEffect, useSyncExternalStore } from 'react'
import { commitParts, readData, readParts } from '../../../core/storage'
import { uid, errorText } from '../../model'
import { titleOf, type Decisions, type Population, type Project, type Round } from './model'
import type { Draft } from './VoteForm'

export interface Entry {
  id: string
  revision: string
  pool: string
  title: string
  count: number
  created: number
  updated: number
  round?: Round
  demo: boolean
}
const root = (scope: string) => 'screening/v1/' + encodeURIComponent(scope)
const readIndex = (key: string) => readData<Entry[]>(key, [])
const queue = new Map<string, Promise<void>>()
function exclusive<T>(scope: string, task: (key: string) => Promise<T>): Promise<T> {
  const key = root(scope)
  const last = queue.get(key) ?? Promise.resolve()
  const result = last.then(() =>
    navigator.locks ? navigator.locks.request(key, () => task(key)) : task(key),
  )
  const done = result.then(
    () => {},
    () => {},
  )
  queue.set(key, done)
  void done.then(() => {
    if (queue.get(key) === done) queue.delete(key)
  })
  return result
}
export const projects = (scope: string) => exclusive(scope, readIndex)
function unchanged(entries: Entry[], entry: Entry) {
  if (!entries.some((r) => r.id === entry.id && r.revision === entry.revision))
    throw new Error('其他窗口已修改或删除此项目，本次没有覆盖。可另存本机副本，或先导出项目备份。')
}
async function save(scope: string, p: Project, entry?: Entry, prior?: Population) {
  return exclusive(scope, async (key) => {
    const entries = await readIndex(key)
    if (entry) unchanged(entries, entry)
    else if (entries.some((e) => e.id === p.id)) throw new Error('同名标识已存在，请另存本机副本。')
    const replace = !entry || p.pool !== prior
    const item: Entry = {
      id: p.id,
      pool: replace ? uid() : entry.pool,
      revision: uid(),
      title: titleOf(p),
      count: p.pool.records.length,
      created: entry?.created ?? Date.now(),
      updated: Date.now(),
      round: p.pool.task?.round,
      demo: p.pool.demo,
    }
    const changes = new Map<string, unknown | null>([[item.revision, p.work]])
    if (entry) changes.set(entry.revision, null)
    // Avoid encrypting every title and abstract for each vote.
    if (replace) {
      changes.set(item.pool, p.pool)
      if (entry) changes.set(entry.pool, null)
    }
    await commitParts(key, [item, ...entries.filter((e) => e.id !== item.id)], changes)
    return item
  })
}
export function remove(scope: string, entry: Entry) {
  return exclusive(scope, async (key) => {
    const entries = await readIndex(key)
    unchanged(entries, entry)
    const next = entries.filter((e) => e.id !== entry.id)
    await commitParts(
      key,
      next,
      new Map([
        [entry.pool, null],
        [entry.revision, null],
      ]),
    )
    return next
  })
}
export async function create(scope: string, p: Project) {
  const entry = await save(scope, p)
  return new Session(scope, p, entry)
}
export function load(scope: string, entry: Entry) {
  return exclusive(scope, async (key) => {
    const entries = await readIndex(key)
    unchanged(entries, entry)
    const data = await readParts(key, [entry.pool, entry.revision])
    const pool = data.get(entry.pool) as Population | undefined
    const work = data.get(entry.revision) as Decisions | undefined
    if (!pool || !pool.records?.length || !work?.rows || !work.checks || !Array.isArray(work.distinct))
      throw new Error('本机筛选项目不完整，已有记录未修改。')
    return new Session(scope, { id: entry.id, pool, work }, entry)
  })
}
type Snapshot = {
  project: Project
  dirty: boolean
  failure?: string
  undo?: { project: Project; label: string; review?: { round: Round; code: string } }
}
export class Session {
  readonly drafts = new Map<string, Draft>()
  private stopped = false
  private snapshot: Snapshot
  private listeners = new Set<() => void>()
  private timer?: number
  private pending?: Promise<void>
  private saved: Project
  constructor(
    readonly scope: string,
    p: Project,
    private entry: Entry,
  ) {
    this.saved = p
    this.snapshot = { project: p, dirty: false }
  }
  read = () => this.snapshot
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private publish(next: Snapshot) {
    this.snapshot = next
    this.listeners.forEach((fn) => fn())
  }
  edit = (next: Project, label = '', track = true, review?: { round: Round; code: string }) => {
    const old = this.snapshot.project
    if (next === old || next.id !== old.id) return
    const undo = track && label ? { project: old, label, review } : undefined
    this.publish({ project: next, dirty: true, undo, failure: this.snapshot.failure })
    clearTimeout(this.timer)
    this.timer = window.setTimeout(this.background, 220)
  }
  undo = () => {
    const last = this.snapshot.undo
    if (last) this.edit(last.project, '', false)
    return last?.review
  }
  private persist = async () => {
    try {
      while (this.snapshot.project !== this.saved) {
        const value = this.snapshot.project
        this.entry = await save(this.scope, value, this.entry, this.saved.pool)
        this.saved = value
      }
      this.publish({ ...this.snapshot, dirty: false, failure: undefined })
    } catch (e) {
      this.publish({
        ...this.snapshot,
        dirty: true,
        failure: errorText(e) || '本机保存失败，请先导出项目备份。',
      })
      throw e
    }
  }
  flush = async () => {
    if (this.stopped) return
    clearTimeout(this.timer)
    if (this.pending) await this.pending
    if (!this.snapshot.dirty) return
    const job = this.pending ?? (this.pending = this.persist())
    try {
      await job
    } finally {
      if (job === this.pending) this.pending = undefined
    }
  }
  background = () => {
    void this.flush().catch(() => {})
  }
  abandon = () => {
    this.stopped = true
    clearTimeout(this.timer)
  }
  async saveCopy() {
    clearTimeout(this.timer)
    await this.pending?.catch(() => {})
    const current = this.snapshot.project
    const copy = { ...current, id: uid() }
    return create(this.scope, copy)
  }
}
export function useSession(session: Session) {
  const state = useSyncExternalStore(session.subscribe, session.read)
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === 'hidden') session.background()
    }
    window.addEventListener('lingyuan:scope-leave', session.background)
    window.addEventListener('pagehide', session.background)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', session.background)
      window.removeEventListener('pagehide', session.background)
      document.removeEventListener('visibilitychange', hide)
      session.background()
    }
  }, [session])
  return state
}

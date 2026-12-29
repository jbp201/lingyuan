import { useEffect, useState, useSyncExternalStore } from 'react'
import { commitParts, readData, readParts } from '../../core/storage'
import { id as makeId, newStudy, summarize, type Study, type Summary } from './model'

type ReadingPlace = Pick<Study, 'positions' | 'active'> & { last: number[] }
type Row = Summary & { place?: ReadingPlace; revision?: string }
interface Head {
  current?: string
  sets: Row[]
}
interface State {
  head?: Head
  study?: Study
  saving: boolean
  error?: string
  conflict?: boolean
}

const saveError = '暂时无法保存研读记录。请检查本机可用空间，再重试保存。'
const readError = '无法读取本机研读记录，已有内容未被覆盖。'
const newer = '另一窗口已修改或删除工作集，本次未覆盖。'
class ChangedElsewhere extends Error {}
export const readingChanged = 'lingyuan:reading-changed'
function changed(scope: string) {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined')
    window.dispatchEvent(new CustomEvent(readingChanged, { detail: { scope } }))
}

function version(row?: Row) {
  return row ? (row.revision ?? 'initial') : undefined
}
function rowFor(study: Study): Row {
  const place = { positions: study.positions, active: study.active, last: study.files.map((f) => f.last) }
  return { ...summarize(study), place }
}

// The app can have more than one window, or be reopened while its last save is finishing.
// Serialize the encrypted index read, revision check and commit with the same origin lock.
const pending = new Map<string, Promise<void>>()
function exclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = pending.get(key) ?? Promise.resolve()
  const result = previous.then(() =>
    typeof window !== 'undefined' && window.navigator?.locks
      ? window.navigator.locks.request(key, task)
      : task(),
  )
  const next = result.then(
    () => {},
    () => {},
  )
  pending.set(key, next)
  void next.then(() => {
    if (pending.get(key) === next) pending.delete(key)
  })
  return result
}

/** Turning a page should not serialize every quote and personal note in a long workset. */
function onlyPositionChanged(a: Study, b: Study) {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.style === b.style &&
    a.topic === b.topic &&
    a.topics === b.topics &&
    a.clips === b.clips &&
    a.files.length === b.files.length &&
    a.files.every((file, i) => {
      const other = b.files[i]
      return (
        file === other ||
        (file.id === other.id &&
          file.title === other.title &&
          file.pages === other.pages &&
          file.missing === other.missing &&
          file.checksum === other.checksum &&
          file.record === other.record &&
          file.suggestion === other.suggestion)
      )
    })
  )
}

/** The head and changed worksets are committed together. A PDF itself stays in Studio. */
export class Archive {
  private readonly key: string
  private state: State = { saving: false }
  private listeners = new Set<() => void>()
  private opening?: Promise<void>
  private timer?: number
  private flight?: { head: Head; promise: Promise<void> }
  private dirty = new Map<string, Study>()
  private places = new Map<string, Row>()
  private versions = new Map<string, string | undefined>()
  active = true

  constructor(readonly owner: string) {
    this.key = 'reading/v1/' + encodeURIComponent(owner)
  }
  read = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private publish(next: Partial<State>) {
    if (!this.active) return
    this.state = { ...this.state, ...next }
    this.listeners.forEach((notify) => notify())
  }
  private async index() {
    const head = await readData<Head>(this.key, { sets: [] })
    if (!Array.isArray(head.sets)) throw new Error(readError)
    return head
  }
  private accept(head: Head) {
    this.versions = new Map(head.sets.map((row) => [row.id, version(row)]))
  }
  private async load(id: string, head: Head): Promise<Study> {
    const item = (await readParts(this.key, [id])).get(id) as Study | undefined
    if (
      item?.id !== id ||
      !item.topics?.length ||
      !item.positions ||
      !Array.isArray(item.clips) ||
      !Array.isArray(item.files)
    )
      throw new Error(readError)
    const place = head.sets.find((row) => row.id === id)?.place
    if (!place) return item
    return {
      ...item,
      positions: place.positions,
      active: place.active,
      files: item.files.map((file, i) => ({ ...file, last: place.last[i] ?? file.last })),
    }
  }
  async summaries(): Promise<Summary[]> {
    if (this.state.saving) await this.flush().catch(() => {})
    return exclusive(this.key, async () => {
      const head = await this.index()
      return head.sets.map(({ id, title, clips, files, updated }) => ({ id, title, clips, files, updated }))
    })
  }
  async snapshot(id: string) {
    await this.flush()
    return exclusive(this.key, async () => {
      const head = await this.index()
      const row = head.sets.find((r) => r.id === id)
      if (!row) throw new Error('研读工作集已移除，请刷新列表。')
      return { study: await this.load(id, head), revision: version(row)!, updated: row.updated }
    })
  }
  /** Append a fresh independent workset; never overwrite an existing local ID. */
  async restore(input: Study, signal?: AbortSignal) {
    await this.flush()
    return exclusive(this.key, async () => {
      const latest = await this.index()
      const used = new Set(latest.sets.map((s) => s.title))
      const base = input.title.trim() || '我的研读'
      let title = base
      for (let n = 1; used.has(title); n++) {
        const suffix = ' · 副本' + (n > 1 ? ' ' + n : '')
        title = base.slice(0, 90 - suffix.length).replace(/[\ud800-\udbff]$/, '') + suffix
      }
      const study = { ...input, id: makeId(), title }
      const row = { ...rowFor(study), revision: makeId() }
      const head = { current: latest.current ?? study.id, sets: [row, ...latest.sets] }
      signal?.throwIfAborted()
      if (!this.active) throw new Error('已切换账号。')
      await commitParts(this.key, head, new Map([[study.id, study]]))
      // This window may still hold a different active study. Keep its own revision for
      // conflict detection rather than silently accepting another window's newer data.
      this.versions.set(study.id, row.revision)
      const cached = this.state.head
      if (cached && !this.state.saving && !this.state.error) {
        const retained = cached.current ? this.state.study : study
        this.publish({ head: { current: retained?.id, sets: [row, ...cached.sets] }, study: retained })
      }
      changed(this.owner)
      return { id: study.id, title: study.title }
    })
  }
  open = () => {
    if (this.opening) return this.opening
    this.publish({ error: undefined })
    this.opening = exclusive(this.key, async () => {
      const head = await this.index()
      const study = head.current ? await this.load(head.current, head) : newStudy()
      this.accept(head)
      this.publish({ head, study })
    }).catch(() => {
      this.opening = undefined
      this.publish({ error: readError })
    })
    return this.opening
  }
  private stage(head: Head, study: Study) {
    if (this.state.conflict) {
      this.publish({ head, study })
      return
    }
    this.publish({ head, study, saving: true, error: undefined })
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(this.saveSoon, 460)
  }
  update = (apply: (current: Study) => Study) => {
    const { head, study } = this.state
    if (!this.active || !head || !study) return
    const next = apply(study)
    if (next === study) return
    if (head.current !== next.id || !onlyPositionChanged(study, next)) this.dirty.set(next.id, next)
    const row = rowFor(next)
    this.places.set(row.id, row)
    const sets = [row, ...head.sets.filter((s) => s.id !== next.id)]
    this.stage({ current: next.id, sets }, next)
  }
  saveSoon = () => {
    void this.flush().catch(() => {})
  }
  private persist(head: Head, changes: Map<string, Study>, places: Map<string, Row>) {
    return exclusive(this.key, async () => {
      const latest = await this.index()
      // A new workset can be created before the last page turn's debounce fires.
      const affected = new Set([...changes.keys(), ...places.keys()])
      if (head.current) affected.add(head.current)
      const rows = head.sets
        .filter((r) => affected.has(r.id))
        .map((row) => {
          const previous = latest.sets.find((r) => r.id === row.id)
          if (version(previous) !== this.versions.get(row.id)) throw new ChangedElsewhere(newer)
          const revision = changes.has(row.id) ? makeId() : previous?.revision
          return { ...row, revision }
        })
      const merged = {
        current: head.current,
        sets: [...rows, ...latest.sets.filter((r) => !affected.has(r.id))],
      }
      await commitParts(this.key, merged, changes)
      for (const row of rows) this.versions.set(row.id, version(row))
      if (changes.size) changed(this.owner)
      return merged
    })
  }
  flush = (): Promise<void> => {
    window.clearTimeout(this.timer)
    const { head, saving, error } = this.state
    if (!head || (!saving && !error)) return Promise.resolve()
    if (this.state.conflict) return Promise.reject(new ChangedElsewhere(newer))
    if (this.flight?.head === head) return this.flight.promise
    const changes = new Map(this.dirty)
    const places = new Map(this.places)
    const promise = this.persist(head, changes, places)
      .then((merged) => {
        for (const [id, value] of changes) if (this.dirty.get(id) === value) this.dirty.delete(id)
        for (const [id, value] of places) if (this.places.get(id) === value) this.places.delete(id)
        if (this.state.head === head) {
          this.accept(merged)
          this.publish({ head: merged, saving: false, error: undefined })
        }
      })
      .catch((e) => {
        const conflict = e instanceof ChangedElsewhere
        const message = conflict ? newer : saveError
        if (this.state.head === head) this.publish({ saving: false, error: message, conflict })
        throw new Error(message)
      })
      .finally(() => {
        if (this.flight?.head === head) this.flight = undefined
      })
    this.flight = { head, promise }
    return promise
  }
  get changedSets() {
    return this.dirty.size
  }
  /** Require an explicit choice. Never re-create a deleted set or discard a pending edit. */
  async resolveConflict() {
    const previous = this.state
    const active = previous.study
    if (!previous.conflict || !active || !previous.head) return
    await exclusive(this.key, async () => {
      const latest = await this.index()
      if (this.state !== previous || !this.active) return
      const copies = new Map<string, Study>()
      let study: Study | undefined
      for (const [id, item] of this.dirty) {
        const original = active.id === id ? active : item
        const duplicate = { ...original, id: makeId(), title: original.title.slice(0, 80) + ' · 本窗副本' }
        copies.set(duplicate.id, duplicate)
        if (id === active.id) study = duplicate
      }
      if (!study) {
        const target = latest.sets.find((s) => s.id === active.id)?.id ?? latest.current
        study = target ? await this.load(target, latest) : newStudy()
      }
      if (this.state !== previous || !this.active) return
      const rows = [...copies.values()].map((copy) => ({ ...rowFor(copy), revision: makeId() }))
      const head = {
        current: copies.size || latest.current ? study.id : undefined,
        sets: [...rows, ...latest.sets],
      }
      if (copies.size) await commitParts(this.key, head, copies)
      if (this.state !== previous || !this.active) return
      this.dirty.clear()
      this.places.clear()
      this.accept(head)
      this.publish({ head, study, error: undefined, conflict: false, saving: false })
      if (copies.size) changed(this.owner)
    })
  }
  async choose(id: string) {
    await this.flush()
    const { head } = this.state
    if (!this.active || !head) return
    await exclusive(this.key, async () => {
      const latest = await this.index()
      if (!latest.sets.some((s) => s.id === id))
        throw new Error('未找到这组研读记录，可能已移除。请刷新后重试。')
      const study = await this.load(id, latest)
      if (!this.active || this.state.head !== head) return
      this.accept(latest)
      this.stage({ ...latest, current: id }, study)
    })
  }
  async remove(id: string) {
    const expected = this.versions.get(id)
    const pending = this.dirty.has(id)
    await this.flush()
    const { head, study } = this.state
    if (!this.active || !head || !study) return
    await exclusive(this.key, async () => {
      const latest = await this.index()
      if (version(latest.sets.find((s) => s.id === id)) !== (pending ? this.versions.get(id) : expected))
        throw new Error('这组笔记已在另一窗口变更。请重新打开核对后再删除。')
      const sets = latest.sets.filter((s) => s.id !== id)
      const current = sets.find((s) => s.id === study.id)?.id ?? sets[0]?.id
      const next = current ? await this.load(current, latest) : newStudy()
      if (!this.active || this.state.head !== head) return
      const updated = { current, sets }
      await commitParts(this.key, updated, new Map([[id, null]]))
      this.accept(updated)
      this.publish({ head: updated, study: next })
      changed(this.owner)
    })
  }
  leave() {
    this.saveSoon()
    this.active = false
    this.state = { saving: false }
    this.listeners.forEach((notify) => notify())
    this.listeners.clear()
    this.dirty.clear()
    this.places.clear()
  }
}
let archive: Archive | undefined
function leave() {
  archive?.leave()
  archive = undefined
}
if (typeof window !== 'undefined') {
  window.addEventListener('lingyuan:scope-leave', leave)
  window.addEventListener('lingyuan:sign-out', leave)
}

export function studyStore(owner: string) {
  return archive?.owner === owner ? archive : new Archive(owner)
}

export function useArchive(owner: string) {
  const [store] = useState(() => {
    if (archive?.owner !== owner) {
      leave()
      archive = new Archive(owner)
    }
    return archive
  })
  useEffect(() => {
    void store.open()
    const close = (e: Event) =>
      (e as CustomEvent<{ waitUntil: (job: Promise<void>) => void }>).detail.waitUntil(store.flush())
    const hide = () => {
      if (document.hidden) store.saveSoon()
    }
    window.addEventListener('pagehide', store.saveSoon)
    window.addEventListener('lingyuan:flush', close)
    document.addEventListener('visibilitychange', hide)
    return () => {
      store.saveSoon()
      window.removeEventListener('pagehide', store.saveSoon)
      window.removeEventListener('lingyuan:flush', close)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [store])
  const view = useSyncExternalStore(store.subscribe, store.read)
  return { ...view, store }
}

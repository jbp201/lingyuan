import { commitParts, readData, readParts, writeData } from './storage'
import type { ChatEntry, Data, FlowProgress, Note, Thread } from './types'

// The index is itself encrypted. Only random part IDs appear in the object store.
type Settings = Omit<Data, 'threads' | 'notes' | 'noteTrash' | 'workflowRuns'>
type Index = {
  format: 2
  settings: Settings
  threads: (Omit<Thread, 'entries'> & { entries: string[] })[]
  notes: string[]
  trash?: string[]
  workflows: string[]
}
type Part = ChatEntry | Note | FlowProgress

export class Profile {
  readonly key: string
  readonly legacy: string
  #parts = new Map<Part, string>()
  #tail = Promise.resolve()
  #migrated = false
  upgrade = false

  constructor(owner: string) {
    this.key = 'profile-v2/' + owner
    this.legacy = 'work/' + owner
  }
  async load(): Promise<Partial<Data>> {
    const root = await readData<Index | null>(this.key, null)
    if (!root) {
      const previous = await readData<Partial<Data> | null>(this.legacy, null)
      this.upgrade = !!previous
      return previous || {}
    }
    if (root.format !== 2) throw new Error('本机资料由更新的版本保存，请升级灵元。')
    const refs = new Set([
      ...root.workflows,
      ...root.notes,
      ...(root.trash ?? []),
      ...root.threads.flatMap((t) => t.entries),
    ])
    const rows = await readParts(this.key, [...refs])
    const get = <T extends Part>(ref: string) => {
      const value = rows.get(ref) as T
      this.#parts.set(value, ref)
      return value
    }
    this.#migrated = true
    return {
      ...root.settings,
      threads: root.threads.map((t) => ({ ...t, entries: t.entries.map(get<ChatEntry>) })),
      notes: root.notes.map(get<Note>),
      noteTrash: (root.trash || []).map(get<Note>),
      workflowRuns: root.workflows.map(get<FlowProgress>),
    }
  }

  async #write(value: Data) {
    const changes = new Map<string, Part | null>()
    const retained = new Map<Part, string>()
    const ref = (part: Part) => {
      let name = this.#parts.get(part) ?? retained.get(part)
      if (!name) {
        name = crypto.randomUUID()
        changes.set(name, part)
      }
      retained.set(part, name)
      return name
    }
    const { threads, notes, noteTrash = [], workflowRuns, ...settings } = value
    const manifest: Index = {
      format: 2,
      settings,
      threads: threads.map(({ entries, ...head }) => ({ ...head, entries: entries.map(ref) })),
      notes: notes.map(ref),
      trash: noteTrash.map(ref),
      workflows: workflowRuns.map(ref),
    }
    for (const [part, name] of this.#parts) if (!retained.has(part)) changes.set(name, null)
    await commitParts(this.key, manifest, changes)
    this.#parts = retained
    this.#migrated = true
  }
  save(value: Data) {
    const save = this.#tail.then(() => this.#write(value))
    this.#tail = save.catch(() => {})
    return save
  }
  async legacySummary() {
    if (!this.#migrated) return
    const old = await readData<Partial<Data> | null>(this.legacy, null)
    return old ? { threads: old.threads?.length ?? 0, notes: old.notes?.length ?? 0 } : undefined
  }
  async discardLegacy() {
    await this.#tail
    if (!this.#migrated) return
    // Verify the current index and all referenced records before a user-requested cleanup.
    const profile = new Profile(this.key.slice('profile-v2/'.length))
    await profile.load()
    if (!profile.#migrated) throw new Error('新版本资料尚未完成保存，旧副本继续保留。')
    await writeData(this.legacy, null)
  }
}

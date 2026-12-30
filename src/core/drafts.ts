import { create } from 'zustand'
import { commitParts, readData, readParts } from './storage'
import type { Attachment, UiState } from './types'

export type Draft = Pick<
  UiState,
  | 'draft'
  | 'attachments'
  | 'skillId'
  | 'mode'
  | 'effort'
  | 'web'
  | 'project'
  | 'localOnly'
  | 'knowledgeIds'
  | 'nextBinding'
  | 'nextWorkspace'
>
export type DraftItem = { key: string; when: number; thread?: string; value: Draft }
type Entry = Omit<DraftItem, 'value'> & { value: Omit<Draft, 'attachments'> & { attachments: string[] } }
export const useDraftList = create<{ items: DraftItem[] }>(() => ({ items: [] }))
const keyOf = (thread?: string) => thread || 'start'
export class Drafts {
  readonly key: string
  #records = new Map<string, DraftItem>()
  #saved = new Map<Attachment, string>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #save: Promise<void> = Promise.resolve()
  #dirty = false
  #error: (e: unknown) => void

  constructor(owner: string, failed: (e: unknown) => void) {
    this.key = 'drafts-v1/' + owner
    this.#error = failed
  }
  async load() {
    const entries = await readData<Entry[]>(this.key, [])
    const refs = new Set(entries.flatMap((i) => i.value.attachments))
    const stored = await readParts(this.key, [...refs])
    for (const item of entries) {
      const attachments = item.value.attachments.map((ref) => {
        const file = stored.get(ref) as Attachment
        this.#saved.set(file, ref)
        return file
      })
      this.#records.set(item.key, { ...item, value: { ...item.value, attachments } })
    }
  }
  publish() {
    useDraftList.setState({ items: [...this.#records.values()].sort((a, b) => b.when - a.when) })
  }
  #changed() {
    this.#dirty = true
    this.publish()
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.flush().catch(this.#error), 480)
  }
  get(thread?: string) {
    return this.#records.get(keyOf(thread))?.value
  }
  byId(key: string) {
    return this.#records.get(key)
  }
  discard(thread?: string) {
    this.remove(keyOf(thread))
  }
  renameFolder(id: string, name: string) {
    let found = false
    for (const [key, item] of this.#records) {
      const ref = item.value.nextWorkspace
      if (ref?.id !== id || ref.name === name) continue
      this.#records.set(key, { ...item, value: { ...item.value, nextWorkspace: { ...ref, name } } })
      found = true
    }
    if (found) this.#changed()
  }
  remove(key: string) {
    if (this.#records.delete(key)) this.#changed()
  }
  keep(state: UiState) {
    if (state.page !== 'thread' && state.page !== 'home') return
    const {
      thread,
      draft,
      mode,
      effort,
      attachments,
      skillId,
      project,
      web,
      localOnly,
      knowledgeIds,
      nextBinding,
      nextWorkspace,
    } = state
    const key = keyOf(thread)
    if (!draft.trim() && !attachments.length) {
      this.remove(key)
      return
    }
    const old = this.#records.get(key)?.value
    if (
      old &&
      old.draft === draft &&
      old.mode === mode &&
      old.effort === effort &&
      old.skillId === skillId &&
      old.web === web &&
      old.localOnly === localOnly &&
      old.knowledgeIds === knowledgeIds &&
      old.nextBinding === nextBinding &&
      old.nextWorkspace === nextWorkspace &&
      old.project === project &&
      old.attachments === attachments
    )
      return
    this.#records.set(key, {
      key,
      thread,
      value: {
        draft,
        mode,
        effort,
        attachments,
        skillId,
        project,
        web,
        localOnly,
        knowledgeIds,
        nextBinding,
        nextWorkspace,
      },
      when: Date.now(),
    })
    this.#changed()
  }
  stashHome() {
    this.stash()
  }
  stash(thread?: string) {
    const current = this.get(thread)
    if (!current) return
    this.#records.delete(keyOf(thread))
    const key = 'draft-' + crypto.randomUUID()
    this.#records.set(key, { key, thread, value: current, when: Date.now() })
    this.#changed()
    return key
  }
  async #commit(records: DraftItem[]) {
    const next = new Map<Attachment, string>()
    const changes = new Map<string, Attachment | null>()
    const index: Entry[] = records.map((item) => ({
      ...item,
      value: {
        ...item.value,
        attachments: item.value.attachments.map((file) => {
          let ref = this.#saved.get(file) || next.get(file)
          if (!ref) {
            ref = crypto.randomUUID()
            changes.set(ref, file)
          }
          next.set(file, ref)
          return ref
        }),
      },
    }))
    for (const [file, ref] of this.#saved) if (!next.has(file)) changes.set(ref, null)
    await commitParts(this.key, index, changes)
    this.#saved = next
  }
  flush() {
    clearTimeout(this.#timer)
    if (!this.#dirty) return this.#save
    const records = [...this.#records.values()]
    this.#dirty = false
    this.#save = this.#save
      .catch(() => {})
      .then(() => this.#commit(records))
      .catch((e) => {
        this.#dirty = true
        throw e
      })
    return this.#save
  }
}

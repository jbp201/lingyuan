import { useEffect, useState, useSyncExternalStore } from 'react'
import { scope } from '../core/app'
import { commitParts, readData, readParts } from '../core/storage'
import { summarize, type Index, type Passage, type Reading, type Term } from './model'

type View = {
  index?: Index
  book?: Reading
  loading: boolean
  saving: boolean
  problem?: string
}
const unavailable = '无法读取本机精读资料，请确认当前账号与本机存储后重试。'
const notSaved = '本机保存未完成，请检查可用空间后重试。也可先导出副本。'

/** The encrypted head holds the glossary and reading list. Only the active reading's text is loaded. */
export class Library {
  readonly key: string
  #view: View = { loading: true, saving: false }
  #listeners = new Set<() => void>()
  #opening?: Promise<void>
  #timer?: number
  #pending = new Map<string, Reading>()
  #flight?: { index: Index; promise: Promise<void> }
  #closed = false

  constructor(readonly owner: string) {
    this.key = 'bilingual/v1/' + encodeURIComponent(owner)
  }
  get live() {
    return !this.#closed && scope() === this.owner
  }
  get = () => this.#view
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }
  #publish(next: Partial<View>) {
    if (!this.live) return
    this.#view = { ...this.#view, ...next }
    this.#listeners.forEach((callback) => callback())
  }
  async #read(id: string) {
    const parts = await readParts(this.key, [id])
    const book = parts.get(id) as Reading | undefined
    if (book?.id !== id || !Array.isArray(book.rows) || !book.rows.length) throw new Error(unavailable)
    return book
  }
  open = () => {
    if (this.#opening) return this.#opening
    this.#publish({ loading: true, problem: undefined })
    this.#opening = readData<Index>(this.key, { items: [], terms: [] })
      .then(async (index) => {
        if (!Array.isArray(index.items) || !Array.isArray(index.terms)) throw new Error(unavailable)
        const book = index.current ? await this.#read(index.current) : undefined
        this.#publish({ index, book, loading: false })
      })
      .catch(() => {
        this.#opening = undefined
        this.#publish({ loading: false, problem: unavailable })
      })
    return this.#opening
  }
  #change(index: Index, book = this.#view.book) {
    if (!this.live) return
    this.#publish({ index, book, saving: true, problem: undefined })
    window.clearTimeout(this.#timer)
    this.#timer = window.setTimeout(() => void this.flush().catch(() => {}), 400)
  }
  flush = () => {
    window.clearTimeout(this.#timer)
    const { index, saving, problem } = this.#view
    if (!index || (!saving && !problem)) return Promise.resolve()
    if (this.#flight?.index === index) return this.#flight.promise
    const changes = new Map(this.#pending)
    const promise = commitParts(this.key, index, changes)
      .then(() => {
        for (const [id, entry] of changes) {
          if (this.#pending.get(id) === entry) this.#pending.delete(id)
        }
        if (this.#view.index === index) this.#publish({ saving: false, problem: undefined })
      })
      .catch(() => {
        if (this.#view.index === index) this.#publish({ saving: false, problem: notSaved })
        throw new Error(notSaved)
      })
      .finally(() => {
        if (this.#flight?.index === index) this.#flight = undefined
      })
    this.#flight = { index, promise }
    return promise
  }
  update(book: Reading) {
    const { index } = this.#view
    if (!this.live || !index) return
    const items = [summarize(book), ...index.items.filter((item) => item.id !== book.id)]
    this.#pending.set(book.id, book)
    this.#change({ ...index, current: book.id, items }, book)
  }
  edit(at: number, row: Passage) {
    const { book } = this.#view
    if (!book || !book.rows[at]) return
    const rows = book.rows.slice()
    rows[at] = row
    this.update({ ...book, rows })
  }
  terms(terms: Term[]) {
    const { index } = this.#view
    if (index) this.#change({ ...index, terms })
  }
  async choose(id: string) {
    await this.flush()
    const { index } = this.#view
    if (!this.live || !index || id === index.current) return
    const book = await this.#read(id)
    this.#change({ ...index, current: id }, book)
  }
  async remove(id: string) {
    await this.flush()
    const { index, book } = this.#view
    if (!this.live || !index) return
    const items = index.items.filter((item) => item.id !== id)
    const current = index.current === id ? items[0]?.id : index.current
    const next = { ...index, current, items }
    const reading = current && current !== book?.id ? await this.#read(current) : current ? book : undefined
    if (!this.live) return
    await commitParts(this.key, next, new Map([[id, null]]))
    this.#publish({ index: next, book: reading })
  }
  close() {
    void this.flush().catch(() => {})
    this.#closed = true
    this.#view = { loading: true, saving: false }
    this.#listeners.forEach((notify) => notify())
    this.#listeners.clear()
    this.#pending.clear()
  }
}

let active: Library | undefined
function leave() {
  active?.close()
  active = undefined
}
window.addEventListener('lingyuan:scope-leave', leave)
window.addEventListener('lingyuan:sign-out', leave)

export function useLibrary(owner: string) {
  const [library] = useState(() => {
    if (scope() !== owner) throw new Error('账号已切换。')
    if (active?.owner !== owner) {
      leave()
      active = new Library(owner)
    }
    return active
  })
  const view = useSyncExternalStore(library.subscribe, library.get)
  useEffect(() => {
    void library.open()
    const save = () => {
      void library.flush().catch(() => {})
    }
    const hide = () => {
      if (document.hidden) save()
    }
    const flush = (event: Event) => {
      const { waitUntil } = (event as CustomEvent<{ waitUntil: (p: Promise<void>) => void }>).detail
      waitUntil(library.flush())
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('lingyuan:flush', flush)
    return () => {
      save()
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('lingyuan:flush', flush)
    }
  }, [library])
  return { library, ...view }
}

import { useEffect, useState, useSyncExternalStore } from 'react'
import { readData, writeData } from '../core/storage'
import { imageVersion } from './geometry'
import type { Adjustment, ScanBook, ScanPage, Shelf } from './contract'
import { removeSource } from './sources'

type SaveState = 'loading' | 'ready' | 'saving' | 'failed'
type View = { shelf?: Shelf; status: SaveState; problem?: string }
export function titleOf(book: ScanBook) {
  return book.title.trim() || '随手扫描'
}
function newBook(existing: ScanBook[] = []): ScanBook {
  const now = new Date()
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
  const names = new Set(existing.filter((book) => book.pages.length).map(titleOf))
  const base = '扫描件 ' + stamp
  let title = base
  for (let n = 2; names.has(title); n++) title = `${base} (${n})`
  return { id: crypto.randomUUID(), updated: now.getTime(), title, pages: [] }
}
function current(model: Shelf) {
  return model.books.find((book) => book.id === model.active) ?? model.books[0]
}
export function viewPage(book: ScanBook) {
  return book.pages.find((page) => page.id === book.selected) ?? book.pages[0]
}
function freshShelf(): Shelf {
  const first = newBook()
  return { books: [first], active: first.id }
}

class ScanArchive {
  private readonly storageKey: string
  private data: View = { status: 'loading' }
  private subscribers = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private trash = new Map<string, ScanPage>()
  private inFlight?: { entry: Shelf; job: Promise<void> }
  private opening?: Promise<void>

  constructor(readonly scope: string) {
    this.storageKey = scope + '.scan.library.v1'
  }

  snapshot = () => this.data
  subscribe = (callback: () => void) => {
    this.subscribers.add(callback)
    return () => this.subscribers.delete(callback)
  }
  private publish(view: View) {
    this.data = view
    for (const callback of this.subscribers) callback()
  }
  open() {
    if (this.opening) return this.opening
    this.opening = readData<Shelf | null>(this.storageKey, null)
      .then((value) => {
        this.publish({ shelf: value?.books?.length ? value : freshShelf(), status: 'ready' })
      })
      .catch(() => {
        this.opening = undefined
        this.publish({ status: 'failed', problem: '暂时无法读取本机扫描件，请重试。' })
      })
    return this.opening
  }
  private change(next: Shelf) {
    this.publish({ shelf: next, status: 'saving' })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush().catch(() => {}), 360)
  }
  private edit(transform: (book: ScanBook) => ScanBook) {
    const shelf = this.data.shelf
    if (!shelf) return
    const active = current(shelf)
    const changed = transform(active)
    if (changed === active) return
    const next = { ...changed, updated: Date.now() }
    this.change({
      active: active.id,
      books: [next, ...shelf.books.filter((book) => book.id !== active.id)],
    })
  }

  flush(): Promise<void> {
    clearTimeout(this.timer)
    const model = this.data.shelf
    if (!model || this.data.status === 'ready') return Promise.resolve()
    if (this.inFlight?.entry === model) return this.inFlight.job
    const deleting = [...this.trash.values()]
    const job = writeData(this.storageKey, model)
      .then(async () => {
        // A durable index never references an image that is already gone.
        for (const page of deleting) {
          await removeSource(this.scope, page)
          this.trash.delete(page.id)
        }
        if (this.data.shelf === model) this.publish({ shelf: model, status: 'ready' })
      })
      .catch((error) => {
        if (this.data.shelf === model)
          this.publish({
            shelf: model,
            status: 'failed',
            problem: '未能保存到本机，请检查存储空间后重试。',
          })
        throw error
      })
      .finally(() => {
        if (this.inFlight?.entry === model) this.inFlight = undefined
      })
    this.inFlight = { entry: model, job }
    return job
  }

  newDocument() {
    const shelf = this.data.shelf
    if (!shelf) return
    const book = newBook(shelf.books)
    this.change({ active: book.id, books: [book, ...shelf.books.filter((item) => item.pages.length > 0)] })
  }
  choose(id: string) {
    const shelf = this.data.shelf
    if (shelf?.books.some((book) => book.id === id)) this.change({ ...shelf, active: id })
  }
  deleteDocument(id: string) {
    const shelf = this.data.shelf
    const target = shelf?.books.find((item) => item.id === id)
    if (!shelf || !target) return
    for (const page of target.pages) this.trash.set(page.id, page)
    const books = shelf.books.filter((book) => book.id !== id)
    this.change(
      books.length ? { books, active: shelf.active === id ? books[0].id : shelf.active } : freshShelf(),
    )
  }
  rename(title: string) {
    this.edit((book) => ({ ...book, title }))
  }
  add(page: ScanPage, focus: boolean) {
    this.edit((book) => ({
      ...book,
      pages: [...book.pages, page],
      selected: focus || !book.pages.length ? page.id : book.selected,
    }))
  }
  select(id: string) {
    this.edit((book) => (id === book.selected ? book : { ...book, selected: id }))
  }
  update(id: string, patch: Partial<Adjustment & Pick<ScanPage, 'text' | 'textFor' | 'edited'>>) {
    this.edit((book) => ({
      ...book,
      pages: book.pages.map((p) => {
        if (p.id !== id) return p
        if (patch.textFor && patch.textFor !== imageVersion(p)) return p
        // A mask belongs to the corrected page. Never move it by applying an old crop or undo.
        if (
          p.marks?.length &&
          ((patch.corners && patch.corners !== p.corners) ||
            (patch.rotation !== undefined && patch.rotation !== p.rotation))
        )
          return p
        return { ...p, ...patch, textMask: patch.textFor ? p.maskRevision : p.textMask }
      }),
    }))
  }
  replaceMarkedPages(pages: ReadonlyMap<ScanPage, ScanPage>) {
    this.edit((book) => {
      if (![...pages.keys()].every((page) => book.pages.includes(page))) {
        throw new Error('扫描页已更新，请重新打开标记工具。')
      }
      return { ...book, pages: book.pages.map((page) => pages.get(page) ?? page) }
    })
  }
  move(id: string, to: number) {
    this.edit((book) => {
      const from = book.pages.findIndex((p) => p.id === id)
      if (from < 0 || from === to || to < 0 || to >= book.pages.length) return book
      const pages = book.pages.slice()
      pages.splice(to, 0, ...pages.splice(from, 1))
      return { ...book, pages, selected: id }
    })
  }
  remove(id: string) {
    this.edit((book) => {
      const index = book.pages.findIndex((p) => p.id === id)
      if (index === -1) return book
      this.trash.set(id, book.pages[index])
      const pages = book.pages.filter((page) => page.id !== id)
      const selected = book.selected === id ? pages[Math.min(index, pages.length - 1)]?.id : book.selected
      return { ...book, pages, selected }
    })
  }
}

export function useArchive(scope: string) {
  const [archive] = useState(() => new ScanArchive(scope))
  const view = useSyncExternalStore(archive.subscribe, archive.snapshot)
  useEffect(() => {
    void archive.open()
    const flush = () => {
      void archive.flush().catch(() => {})
    }
    const hide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('lingyuan:scope-leave', flush)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      flush()
      window.removeEventListener('lingyuan:scope-leave', flush)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [archive])
  const book = view.shelf && current(view.shelf)
  return { archive, view, book, page: book && viewPage(book) }
}
export type Archive = ReturnType<typeof useArchive>['archive']

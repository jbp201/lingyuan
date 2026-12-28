import { safeError, scope } from '../core/app'
import { isAndroid } from '../platform'
import type { AssembleProps } from './contract'
import type { Progress } from './engine'
import { run } from './jobs'
import { append, blank, limits, maxFile, maxSources, type Deck, type Sheet } from './pages'

type State = {
  deck: Deck
  progress?: Progress & { phase: 'read' | 'write' | 'save' }
  queued: number
  notice?: string
  errors: string[]
}
const empty = (): State => ({ deck: blank(), queued: 0, errors: [] })
const sizeOf = (deck: Deck) => deck.sources.reduce((sum, s) => sum + s.file.size, 0)
const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((entry, i) => entry === b[i])

/** Only File handles, page order and selection survive a trip to another tool. Never persist the originals. */
export class AssembleDesk {
  readonly capacity = limits(isAndroid || (matchMedia('(pointer: coarse)').matches && innerWidth <= 760))
  #state = empty()
  #undo: Deck[] = []
  #redo: Deck[] = []
  #pending: File[][] = []
  #watch = new Set<() => void>()
  #last?: string
  #active?: AbortController
  #disposed = false
  constructor(readonly owner: string) {}
  get live() {
    return !this.#disposed && scope() === this.owner
  }
  get canUndo() {
    return !!this.#undo.length
  }
  get canRedo() {
    return !!this.#redo.length
  }
  get = () => this.#state
  subscribe = (listener: () => void) => {
    this.#watch.add(listener)
    return () => {
      this.#watch.delete(listener)
    }
  }
  #set(patch: Partial<State>) {
    if (!this.live) return
    this.#state = { ...this.#state, ...patch }
    this.#watch.forEach((notify) => notify())
  }
  dismiss = () => this.#set({ errors: [], notice: undefined })
  pick = (picked: Set<string>) => {
    if (!this.#active) this.#set({ deck: { ...this.#state.deck, picked }, notice: undefined })
  }
  edit = (deck: Deck) => {
    if (this.#active || !this.live) return
    this.#commit(deck)
  }
  #commit(deck: Deck) {
    const before = this.#state.deck
    const changed = !same(before.sources, deck.sources) || !same(before.pages, deck.pages)
    if (changed) {
      if (before.pages.length) this.#undo.push(before)
      this.#redo = []
      // Bound both undo depth and distinct retained files, including removed files.
      const retained = new Set(deck.sources)
      let bytes = sizeOf(deck)
      for (let i = this.#undo.length - 1; i >= 0; i--) {
        for (const s of this.#undo[i].sources)
          if (!retained.has(s)) {
            bytes += s.file.size
            retained.add(s)
          }
        if (bytes > this.capacity.bytes || this.#undo.length - i > 20) {
          this.#undo.splice(0, i + 1)
          break
        }
      }
    }
    this.#set({ deck, notice: undefined })
  }
  history = (redo: boolean) => {
    if (this.#active || !this.live) return
    const deck = (redo ? this.#redo : this.#undo).pop()
    if (!deck) return
    const target = redo ? this.#undo : this.#redo
    target.push(this.#state.deck)
    this.#set({ deck, notice: undefined })
  }
  clear = () => {
    if (this.#active) return
    this.#undo = []
    this.#redo = []
    this.#set(empty())
  }
  #errors(items: string[]) {
    this.#set({ errors: [...this.#state.errors, ...items].slice(-maxSources) })
  }
  add = (files: File[], requestId?: string) => {
    if (!this.live || !files.length || (requestId && requestId === this.#last)) return
    if (requestId) this.#last = requestId
    const waiting = this.#pending.flat()
    let bytes = waiting.reduce((n, file) => n + file.size, 0)
    const incoming: File[] = []
    for (const file of files) {
      if (waiting.length + incoming.length >= maxSources) break
      if (this.#active && bytes + file.size > this.capacity.bytes) continue
      incoming.push(file)
      bytes += file.size
    }
    if (files.length > incoming.length)
      this.#errors([`等待添加的文件过多或过大，已略过 ${files.length - incoming.length} 份。请分批添加。`])
    if (!incoming.length) return
    this.#pending.push(incoming)
    this.#drain()
  }
  #drain() {
    if (!this.live) return
    if (!this.#active && this.#pending.length) void this.#read(this.#pending.shift()!)
    else this.#set({ queued: this.#pending.length })
  }
  example = () => {
    if (this.live && !this.#active && !this.#state.deck.pages.length) void this.#read('example')
  }
  async #read(batch: File[] | 'example') {
    const deck = this.#state.deck
    const room = {
      sources: maxSources - deck.sources.length,
      bytes: this.capacity.bytes - sizeOf(deck),
      pages: this.capacity.pages - deck.sources.reduce((sum, s) => sum + s.count, 0),
    }
    const controller = (this.#active = new AbortController())
    const step = (p: Progress) => this.#set({ progress: { ...p, phase: 'read' } })
    this.#set({ queued: this.#pending.length, notice: undefined })
    const example = batch === 'example'
    step({
      current: 0,
      total: example ? 2 : batch.length,
      title: example ? '正在本机生成练习材料' : '正在添加 PDF',
    })
    try {
      const files = example ? await (await import('./sample')).exampleFiles(controller.signal) : batch
      controller.signal.throwIfAborted()
      const { added, errors } = await run({ kind: 'read', files, room }, controller.signal, step)
      controller.signal.throwIfAborted()
      if (!this.live) return
      if (added.length) {
        const next = added.reduce((d, { file, info }) => append(d, file, info), deck)
        this.#commit(next)
        this.#set({
          notice: `已添加 ${added.length} 份文件，共 ${next.pages.length - deck.pages.length} 页`,
        })
      }
      if (errors.length) this.#errors(errors)
    } catch (e) {
      if (controller.signal.aborted) this.#set({ notice: '本批添加已取消，之前的编排已保留。' })
      else this.#errors([safeError(e)])
    } finally {
      this.#finish()
    }
  }
  async deliver(props: AssembleProps, parts: Sheet[][], stem: string, office: boolean) {
    if (this.#active || !this.live) throw new Error('请等待当前操作结束。')
    const { sources } = this.#state.deck
    const controller = (this.#active = new AbortController())
    const step = (p: Progress) => this.#set({ progress: { ...p, phase: 'write' } })
    const single = parts.length === 1
    const name = stem + (single ? '.pdf' : '.zip')
    step({ current: 0, total: parts.length, title: '正在准备页面' })
    try {
      const bytes = await run(
        { kind: 'write', parts, sources, stem, limit: this.capacity.bytes },
        controller.signal,
        step,
      )
      controller.signal.throwIfAborted()
      if (!this.live) return
      if (office) {
        if (!single || bytes.byteLength > maxFile)
          throw new Error('科研办公仅接收 50 MB 以内的单份 PDF。可直接保存或分批提取。')
        props.openStudio({ kind: 'pdf', title: stem, file: { name, bytes } })
      } else {
        this.#set({ progress: { phase: 'save', title: '等待系统保存', current: 1, total: 1 } })
        await props.saveFile(name, single ? 'application/pdf' : 'application/zip', bytes)
        this.#set({ notice: `已导出 ${name}` })
      }
    } catch (e) {
      if (controller.signal.aborted) throw new Error('已停止生成，编排仍保留。')
      if ((e instanceof Error && 'code' in e && e.code === 'CANCELLED') || /取消保存/.test(safeError(e)))
        throw new Error('已取消保存，编排仍保留。')
      throw e
    } finally {
      this.#finish()
    }
  }
  #finish() {
    this.#active = undefined
    this.#set({ progress: undefined })
    this.#drain()
  }
  cancel = () => {
    if (this.#state.progress?.phase !== 'save') this.#active?.abort()
  }
  dispose() {
    this.#disposed = true
    this.#active?.abort()
    this.#pending = []
    this.#undo = []
    this.#redo = []
    this.#state = empty()
    this.#watch.clear()
  }
}

let active: AssembleDesk | undefined
function dispose() {
  active?.dispose()
  active = undefined
}
export function deskFor(owner: string) {
  if (owner !== scope()) throw new Error('账号已切换。')
  if (active?.owner !== owner) {
    dispose()
    active = new AssembleDesk(owner)
  }
  return active
}
window.addEventListener('lingyuan:scope-leave', dispose)
window.addEventListener('lingyuan:sign-out', dispose)

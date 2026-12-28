import type { BoardData, BoardProject } from './contracts'
import { errorText, verifySize } from './model'
import { saveBoard } from './library'

interface Snapshot {
  data: BoardData
  status: 'saved' | 'dirty' | 'writing' | 'error'
  error: string
  undo: boolean
  redo: boolean
}
interface Step {
  data: BoardData
  key?: string
  at: number
}

export class BoardSession {
  private listeners = new Set<() => void>()
  private previous: Step[] = []
  private future: Step[] = []
  private snapshot: Snapshot
  private revision: number
  private saved: BoardData
  private timer?: ReturnType<typeof setTimeout>
  private pending?: Promise<void>
  readonly id: string
  constructor(
    readonly scope: string,
    project: BoardProject,
  ) {
    this.id = project.id
    this.revision = project.revision
    this.saved = project.data
    this.snapshot = { data: project.data, status: 'saved', error: '', undo: false, redo: false }
  }

  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  read = () => this.snapshot
  private notify(update: Partial<Snapshot>) {
    this.snapshot = {
      ...this.snapshot,
      ...update,
      undo: this.previous.length > 0,
      redo: this.future.length > 0,
    }
    for (const listener of this.listeners) listener()
  }
  commit = (data: BoardData, key?: string) => {
    const current = this.read().data
    if (data === current) return
    verifySize(data)
    const last = this.previous.at(-1),
      now = Date.now()
    if (!last || !key || last.key !== key || now - last.at > 600) {
      this.previous = [...this.previous.slice(-59), { data: current, key, at: now }]
    } else last.at = now
    this.future = []
    this.apply(data)
  }
  undo = () => {
    const step = this.previous.pop()
    if (!step) return
    this.future.push({ data: this.read().data, at: 0 })
    this.apply(step.data)
  }
  redo = () => {
    const step = this.future.pop()
    if (!step) return
    this.previous.push({ data: this.read().data, at: 0 })
    this.apply(step.data)
  }
  private apply(data: BoardData) {
    this.notify({ data, status: 'dirty', error: '' })
    clearTimeout(this.timer)
    window.addEventListener('lingyuan:flush', this.barrier)
    this.timer = setTimeout(() => void this.flush().catch(() => {}), 330)
  }
  private barrier = (e: Event) => {
    const detail = (e as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail
    detail.waitUntil(this.flush())
  }
  private async write() {
    while (this.saved !== this.read().data) {
      const data = this.read().data
      this.notify({ status: 'writing' })
      const project = await saveBoard(this.scope, { data, id: this.id, revision: this.revision })
      this.saved = data
      this.revision = project.revision
    }
    this.notify({ status: 'saved', error: '' })
  }
  flush = async (): Promise<void> => {
    clearTimeout(this.timer)
    if (!this.pending) {
      this.pending = this.write()
        .catch((error) => {
          this.notify({ status: 'error', error: errorText(error) })
          throw error
        })
        .finally(() => {
          this.pending = undefined
          window.removeEventListener('lingyuan:flush', this.barrier)
        })
    }
    await this.pending
    if (this.saved !== this.read().data) await this.flush()
  }
}

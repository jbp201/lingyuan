import { previewOf, saveWork } from './library'
import { shiftReview } from './documents/review/notes'
import { defaultNames, errorText, uid, type StudioContent, type Work } from './model'
import { forgetRecovery, keepRecovery, type Recovery } from './recovery'

type Snapshot = Pick<Work, 'title' | 'content'>
type DraftView = {
  work: Work
  status: 'ready' | 'dirty' | 'writing' | 'error'
  error: string
  undo: boolean
  redo: boolean
}
export class Draft {
  private view: DraftView
  private listeners = new Set<() => void>()
  private past: Snapshot[] = []
  private future: Snapshot[] = []
  private saved: number
  private timer?: ReturnType<typeof setTimeout>
  private writing?: Promise<void>
  private ticket?: string
  private lastGroup = ''
  private lastEdit = 0

  constructor(
    work: Work,
    readonly scope: string,
    recovery?: Recovery,
  ) {
    this.saved = recovery?.previous ?? work.revision
    this.ticket = recovery?.ticket
    this.view = {
      work,
      status: recovery ? 'error' : 'ready',
      error: recovery
        ? recovery.reason + (recovery.temporary ? ' 草稿仅在本次运行中保留，请在退出前导出。' : '')
        : '',
      undo: false,
      redo: false,
    }
  }

  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  read = () => this.view

  private notify(patch: Partial<DraftView>) {
    this.view = { ...this.view, ...patch, undo: !!this.past.length, redo: !!this.future.length }
    for (const notify of this.listeners) notify()
  }

  private snapshot(): Snapshot {
    const { title, content } = this.view.work
    return { title, content }
  }

  change = (content: StudioContent, group?: string) => {
    if (content.kind !== this.view.work.kind || content === this.view.work.content) return
    const prior = this.view.work.content
    if (
      content.kind === 'document' &&
      prior.kind === 'document' &&
      prior.review &&
      content.review === prior.review &&
      prior.text !== content.text
    )
      content = { ...content, review: shiftReview(prior.review, prior.text, content.text) }
    this.record({ ...this.snapshot(), content }, group)
  }

  rename = (title: string) => {
    if (title !== this.view.work.title) this.record({ ...this.snapshot(), title }, 'rename')
  }

  private record(next: Snapshot, group?: string) {
    const now = Date.now()
    if (!group || group !== this.lastGroup || now - this.lastEdit > 850) {
      this.past = [...this.past.slice(-34), this.snapshot()]
    }
    this.lastGroup = group || ''
    this.lastEdit = now
    this.future = []
    this.apply(next)
  }

  // Keep the close barrier attached to a dirty draft even if the editor has just unmounted.
  private closeBarrier = (event: Event) => {
    const { waitUntil } = (event as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail
    waitUntil(this.flush())
  }

  private apply(next: Snapshot) {
    const work = {
      ...this.view.work,
      ...next,
      updatedAt: Date.now(),
      revision: this.view.work.revision + 1,
      preview: previewOf(next.content),
    }
    if (typeof window !== 'undefined') window.addEventListener('lingyuan:flush', this.closeBarrier)
    this.notify({ work, status: 'dirty', error: '' })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      void this.flush().catch(() => undefined)
    }, 450)
  }

  undo = () => {
    const next = this.past.pop()
    if (!next) return
    this.future.push(this.snapshot())
    this.lastGroup = ''
    this.apply(next)
  }

  redo = () => {
    const next = this.future.pop()
    if (!next) return
    this.past.push(this.snapshot())
    this.lastGroup = ''
    this.apply(next)
  }

  private async write() {
    while (this.saved < this.view.work.revision) {
      const work = this.view.work
      this.notify({ status: 'writing' })
      await saveWork(
        { ...work, title: work.title.trim() || defaultNames[work.kind] },
        this.saved,
        this.scope,
      )
      this.saved = work.revision
    }
    let warning = ''
    if (this.ticket) {
      try {
        await this.clearRecovery()
      } catch {
        // The original transaction has already committed. A failed backup
        // cleanup is not a failed save and must not offer to discard it.
        warning = '正文已保存，暂时无法清理恢复草稿。'
      }
    }
    if (this.saved < this.view.work.revision) return
    if (typeof window !== 'undefined') window.removeEventListener('lingyuan:flush', this.closeBarrier)
    this.notify({ status: 'ready', error: warning })
  }

  private async clearRecovery() {
    if (!this.ticket) return
    await forgetRecovery(this.scope, this.ticket)
    this.ticket = undefined
  }

  discard = async () => {
    clearTimeout(this.timer)
    await this.clearRecovery()
    if (typeof window !== 'undefined') window.removeEventListener('lingyuan:flush', this.closeBarrier)
  }

  private async retain(reason: unknown) {
    const error = errorText(reason)
    this.ticket ??= uid()
    let work: Work, durable: boolean
    // Another edit can arrive while the recovery copy is being encrypted.
    do {
      work = this.view.work
      durable = await keepRecovery(this.scope, {
        ticket: this.ticket,
        previous: this.saved,
        work,
        reason: error,
      })
    } while (work !== this.view.work)
    this.notify({
      status: 'error',
      error: error + (durable ? ' 已保留恢复草稿。' : ' 草稿仅在本次运行中保留，请在退出前导出。'),
    })
  }

  flush = async () => {
    clearTimeout(this.timer)
    if (this.saved >= this.view.work.revision && !this.ticket && !this.writing) return
    if (!this.writing) {
      this.writing = this.write()
        .catch(async (reason) => {
          await this.retain(reason)
          if (typeof window !== 'undefined') window.removeEventListener('lingyuan:flush', this.closeBarrier)
          throw reason
        })
        .finally(() => {
          this.writing = undefined
        })
    }
    await this.writing
    if (this.saved < this.view.work.revision) await this.flush()
  }
}

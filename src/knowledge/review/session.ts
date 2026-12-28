import { errorText } from '../../studio/model'
import type { Review } from './model'
import { saveReview } from './library'

type View = { review: Review; status: 'saved' | 'dirty' | 'writing' | 'error'; error: string }

export class ReviewSession {
  private current: View
  private last: Review
  private listeners = new Set<() => void>()
  private scheduled?: ReturnType<typeof setTimeout>
  private saving?: Promise<void>
  constructor(
    readonly scope: string,
    initial: Review,
  ) {
    this.current = { review: initial, status: 'saved', error: '' }
    this.last = initial
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  read = () => this.current
  private update(changes: Partial<View>) {
    this.current = { ...this.current, ...changes }
    for (const subscriber of this.listeners) subscriber()
  }
  write = (patch: Partial<Review> | ((value: Review) => Review)) => {
    const data = this.current.review
    const review = typeof patch === 'function' ? patch(data) : { ...data, ...patch }
    this.update({ review, status: 'dirty', error: '' })
    window.addEventListener('lingyuan:flush', this.barrier)
    clearTimeout(this.scheduled)
    this.scheduled = setTimeout(() => void this.flush().catch(() => {}), 460)
  }
  private barrier = (e: Event) => {
    const details = (e as CustomEvent<{ waitUntil: (task: Promise<void>) => void }>).detail
    details.waitUntil(this.flush())
  }
  private async persist() {
    while (this.current.review !== this.last) {
      const data = this.current.review
      this.update({ status: 'writing' })
      const next = await saveReview(this.scope, { ...data, revision: this.last.revision })
      this.last = next
      if (this.current.review === data) this.update({ review: next })
    }
    this.update({ status: 'saved', error: '' })
  }
  flush = async (): Promise<void> => {
    clearTimeout(this.scheduled)
    if (!this.saving) {
      this.saving = this.persist()
        .catch((error) => {
          this.update({ status: 'error', error: errorText(error) })
          throw error
        })
        .finally(() => {
          this.saving = undefined
          window.removeEventListener('lingyuan:flush', this.barrier)
        })
    }
    await this.saving
    if (this.current.review !== this.last) await this.flush()
  }
}

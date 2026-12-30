import { Capacitor, registerPlugin } from '@capacitor/core'
import { create } from 'zustand'
import { scope, threadById, toast, ui, useData, useStoreStatus, useUI } from '../../core/app'
import { sentences, visible } from './text'

type NativeVoice = {
  readPart(message: { id: string; index: number; speed: number; text: string }): Promise<{ done?: boolean }>
  stopReading(message: { id: string }): Promise<{ offset: number; matched: boolean }>
}
const native = registerPlugin<NativeVoice>('LingyuanReadAloud')
const rates = [0.8, 1, 1.25, 1.5]
type Phase = 'reading' | 'pausing' | 'paused'
type Snapshot = { thread: string; entry: string; index: number; count: number; speed: number; phase: Phase }
export const useReading = create<{ value?: Snapshot }>(() => ({}))

let active: Reading | undefined
function eligible(thread: string, entry: string) {
  const view = ui()
  if (
    view.page !== 'thread' ||
    view.thread !== thread ||
    view.activeDialog ||
    view.sidebar ||
    view.search ||
    !useStoreStatus.getState().ready ||
    document.hidden ||
    !document.hasFocus()
  )
    return
  const current = threadById(thread)
  if (!current || current.sourceUnavailable) return
  const item = current.entries.find((m) => m.id === entry)
  if (item?.role === 'assistant' && item.state === 'done' && !item.windowTask && item.text.trim())
    return item.text
}

function feedback(error: unknown) {
  const e = error as { code?: string; message?: string }
  toast(e?.code === 'READ_ALOUD' && e.message ? e.message : '本机朗读不可用，请检查离线中文语音。', 'alert')
}

class Reading {
  private id?: string
  private index = 0
  private offset = 0
  private speed = 1
  private phase: Phase = 'reading'
  private dispose?: () => void
  private valid?: () => boolean

  constructor(
    readonly thread: string,
    readonly entry: string,
    private parts: string[],
  ) {}

  start(body: HTMLElement, text: string) {
    const owner = scope()
    this.valid = () => owner === scope() && eligible(this.thread, this.entry) === text && visible(body)
    const check = () => {
      if (!this.valid?.()) this.stop()
    }
    // A paged-out or collapsed answer no longer owns playback, even without a route change.
    const observer = new MutationObserver(check)
    for (let node: HTMLElement | null = body; node && node !== document.body; node = node.parentElement) {
      observer.observe(node, {
        childList: true,
        attributeFilter: ['hidden', 'aria-hidden', 'inert', 'open'],
      })
    }
    const leave = () => this.stop()
    const off = [useUI.subscribe(check), useData.subscribe(check), useStoreStatus.subscribe(check)]
    const events = ['blur', 'pagehide', 'lingyuan:scope-leave', 'lingyuan:sign-out']
    for (const name of events) window.addEventListener(name, leave)
    document.addEventListener('visibilitychange', check)
    document.addEventListener('toggle', check, true)
    this.dispose = () => {
      observer.disconnect()
      off.forEach((fn) => fn())
      for (const name of events) window.removeEventListener(name, leave)
      document.removeEventListener('visibilitychange', check)
      document.removeEventListener('toggle', check, true)
    }
    void this.read()
  }

  private publish(phase: Phase) {
    this.phase = phase
    useReading.setState({
      value: {
        thread: this.thread,
        entry: this.entry,
        index: this.index,
        count: this.parts.length,
        speed: this.speed,
        phase,
      },
    })
  }

  private async read() {
    const id = crypto.randomUUID()
    this.id = id
    let index = 0
    try {
      while (this.index < this.parts.length) {
        if (active !== this || this.id !== id) return
        if (!this.valid?.()) return this.stop()
        this.publish('reading')
        const text = this.parts[this.index].slice(this.offset)
        const result = await native.readPart({ id, index: index++, speed: this.speed, text })
        if (active !== this || this.id !== id) return
        if (!result.done) break
        this.index++
        this.offset = 0
      }
      this.stop()
    } catch (error) {
      if (active !== this || this.id !== id) return
      this.stop()
      feedback(error)
    }
  }

  async pause(nextSpeed?: number) {
    if (this.phase === 'paused') {
      if (nextSpeed) {
        this.speed = nextSpeed
        this.publish('paused')
      } else void this.read()
      return
    }
    const id = this.id
    if (!id) return
    // Invalidate this request before stop() can resolve its pending readPart promise.
    this.id = undefined
    this.publish('pausing')
    try {
      const result = await native.stopReading({ id })
      if (active !== this) return
      if (!result.matched) return this.stop()
      const offset = this.offset + result.offset
      if (
        Number.isSafeInteger(offset) &&
        offset >= this.offset &&
        offset < this.parts[this.index].length &&
        !/[\uDC00-\uDFFF]/.test(this.parts[this.index][offset])
      )
        this.offset = offset
      if (nextSpeed) {
        this.speed = nextSpeed
        void this.read()
      } else this.publish('paused')
    } catch (error) {
      if (active !== this) return
      this.id = id
      this.stop()
      feedback(error)
    }
  }

  stop() {
    if (active !== this) return
    active = undefined
    this.dispose?.()
    this.dispose = undefined
    this.valid = undefined
    this.parts = []
    useReading.setState({ value: undefined })
    if (this.id) void native.stopReading({ id: this.id }).catch(() => {})
  }
}

export function beginReading(thread: string, entry: string, body?: HTMLElement) {
  const text = eligible(thread, entry)
  if (!text) return
  if (!Capacitor.isPluginAvailable('LingyuanReadAloud')) return toast('当前客户端不支持本机朗读。', 'alert')
  const parts = body ? sentences(body) : []
  if (!body || !parts.length) return toast('没有可朗读的正文。代码、公式和附件会跳过。', 'alert')
  active?.stop()
  active = new Reading(thread, entry, parts)
  active.start(body, text)
}
export function toggleReading() {
  void active?.pause()
}
export function changeRate() {
  const value = useReading.getState().value
  if (value) void active?.pause(rates[(rates.indexOf(value.speed) + 1) % rates.length])
}
export function stopReading(thread: string) {
  if (active?.thread === thread) active.stop()
}

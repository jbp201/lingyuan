import type { QuoteRequest } from '../../src/code/terminal/contracts'
import { quoteTime, confirmedSelection } from '../../src/code/terminal/selection'
import { isTarget, isTicket, type Screen } from './protocol'

type Pending<T> = {
  owner: T
  id: string
  ticket: string
  expires: number
  ready: boolean
  timer: ReturnType<typeof setTimeout>
}

/** One foreground review. No text is retained here, even while the user
 * edits a selection in the isolated terminal. Only a real surface action
 * routed by the native owner may open or confirm this ticket. */
export class QuoteGate<T> {
  private pending?: Pending<T>
  constructor(
    private valid: (owner: T, id: string) => boolean,
    private panel: (owner: T, request: QuoteRequest) => boolean,
    private screen: (owner: T, msg: Screen) => void,
    private finish: (owner: T) => void,
  ) {}
  private consume() {
    const old = this.pending
    this.pending = undefined
    clearTimeout(old?.timer)
  }
  drop(owner: T, ticket?: string, message?: string) {
    const q = this.pending
    if (!q || q.owner !== owner || (ticket !== undefined && ticket !== q.ticket)) return
    this.consume()
    this.panel(owner, { kind: 'drop', ticket: q.ticket })
    this.screen(owner, { kind: 'quote-drop', ticket: q.ticket })
    if (message) this.screen(owner, { kind: 'notice', message })
  }
  open(owner: T, id: string, ticket: string) {
    if (!isTicket(ticket) || !this.valid(owner, id)) return
    if (this.pending?.ticket === ticket) return
    if (this.pending) this.drop(this.pending.owner)
    const expires = Date.now() + quoteTime
    const timer = setTimeout(() => this.drop(owner, ticket, '核对已过期，请重新选择终端文字。'), quoteTime)
    this.pending = { owner, id, ticket, expires, ready: false, timer }
    if (!this.panel(owner, { kind: 'prepare', ticket, expires })) this.drop(owner, ticket)
  }
  private check(owner: T, ticket: string) {
    const q = this.pending
    if (!q || q.owner !== owner || q.ticket !== ticket) return
    if (Date.now() >= q.expires || !this.valid(owner, q.id)) {
      this.drop(owner, ticket, '终端或项目已变化，未加入草稿。')
      return
    }
    return q
  }
  target(owner: T, ticket: string, target: unknown, project: string) {
    const q = this.check(owner, ticket)
    if (!q || q.ready) return
    if (!isTarget(target)) {
      this.drop(owner, ticket, '请先在项目助手中选择本机对话或新建草稿。')
      return
    }
    q.ready = true
    this.screen(owner, { kind: 'quote-target', id: q.id, ticket, project, target })
  }
  confirm(owner: T, id: string, ticket: string, text: string) {
    const q = this.check(owner, ticket)
    if (!q || !q.ready || q.id !== id) return
    if (!confirmedSelection(text)) {
      this.drop(owner, ticket, '请重新选择并核对终端文字。')
      return
    }
    this.consume()
    this.screen(owner, { kind: 'quote-drop', ticket })
    if (this.panel(owner, { kind: 'append', ticket, expires: q.expires, text })) this.finish(owner)
    else this.screen(owner, { kind: 'notice', message: '助手未接收，请重新选择。' })
  }
}

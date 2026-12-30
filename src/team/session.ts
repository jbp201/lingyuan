import { id, safeError, scope } from '../core/app'
import { engine } from '../core/models'
import { readData, writeData } from '../core/storage'
import type { Attachment } from '../core/types'
import type { RunEvent } from '../engine'
import type { Attempt, Mark, TeamCard, TeamRecord, TeamRequest } from './contracts'
import { costFor, verify, type Plan, type Proposal } from './plans'
import { duplicate, fresh, mergeSeat } from './presets'
import { checkMaterials, summary } from './records'
import { useTeamStatus } from './status'

interface Index {
  current?: string
  cards: TeamCard[]
}
interface View {
  ready: boolean
  current?: TeamRecord
  cards: TeamCard[]
  warning?: string
  busy: boolean
}
type Document = Omit<TeamRecord, 'attachments'>
type Flight = {
  isolated?: boolean
  doc: string
  controller: AbortController
  attempt: Attempt
  frame?: ReturnType<typeof setTimeout>
}
type Edited = Partial<
  Pick<TeamRecord, 'members' | 'mode' | 'preset' | 'sharedSkill' | 'maxTokens' | 'thinking' | 'prompt'>
>

class TeamSession {
  readonly owner: string
  readonly #prefix: string
  #view: View = { ready: false, cards: [], busy: false }
  #watch = new Set<() => void>()
  #cache = new Map<string, TeamRecord>()
  #dirty = new Map<string, TeamRecord>()
  #attachments = new Map<string, Attachment[]>()
  #active = new Map<string, Flight>()
  #timer?: ReturnType<typeof setTimeout>
  #pending?: Promise<void>
  #indexDirty = false
  #catalog?: Promise<void>
  #indexed = false
  #resume?: string
  #boot?: Promise<void>
  #receipt?: string
  #disposed = false
  #ticket = 0

  constructor(owner: string) {
    this.owner = owner
    this.#prefix = 'team/v1/' + encodeURIComponent(owner) + '/'
  }
  get = () => this.#view
  listen = (handler: () => void) => {
    this.#watch.add(handler)
    return () => {
      this.#watch.delete(handler)
    }
  }
  #show(update: Partial<View>) {
    this.#view = { ...this.#view, ...update }
    if (!this.#disposed) for (const handler of this.#watch) handler()
  }
  #live() {
    return this.owner === scope() && !this.#disposed
  }
  #require() {
    if (!this.#live()) throw new Error('账号已切换，请重新打开协作团队。')
    const doc = this.#view.current
    if (!doc || this.#view.busy) throw new Error('请等待协作记录载入。')
    return doc
  }
  warn = (reason?: unknown) => {
    if (this.#live()) this.#show({ warning: reason ? safeError(reason) : undefined })
  }
  #saveSoon() {
    this.#indexDirty = true
    this.#timer ??= setTimeout(() => void this.flush().catch(this.warn), 650)
  }
  #put(record: TeamRecord) {
    const doc = { ...record, updated: Date.now() }
    this.#cache.set(doc.id, doc)
    this.#dirty.set(doc.id, doc)
    const cards = [summary(doc), ...this.#view.cards.filter((card) => card.id !== doc.id)]
    this.#show({ cards, ...(this.#view.current?.id === doc.id ? { current: doc } : {}) })
    this.#saveSoon()
  }
  #select(doc: TeamRecord, modified = false) {
    this.#cache.set(doc.id, doc)
    this.#show({ current: doc, ready: true, busy: false, warning: undefined })
    if (modified) this.#put(doc)
    else if (this.#view.cards.some((card) => card.id === doc.id)) this.#saveSoon()
    this.#releaseUnused()
  }
  #releaseUnused() {
    const live = new Set([...this.#active.values()].map((flight) => flight.doc))
    for (const key of this.#cache.keys()) {
      if (key === this.#view.current?.id || live.has(key) || this.#dirty.has(key)) continue
      this.#cache.delete(key)
      this.#attachments.delete(key)
    }
  }
  async #load(key: string) {
    const known = this.#cache.get(key)
    if (known) return known
    if (!this.#view.cards.some((card) => card.id === key)) throw new Error('当前账号没有这条本机记录。')
    const [body, files] = await Promise.all([
      readData<Document | null>(this.#prefix + 'session/' + key, null),
      readData<Attachment[]>(this.#prefix + 'materials/' + key, []),
    ])
    if (!body || body.id !== key) throw new Error('本机记录已移除。')
    this.#attachments.set(key, files)
    const calls = body.calls.map((call) =>
      call.state === 'running'
        ? {
            ...call,
            state: 'stopped' as const,
            thinking: false,
            error: '上次运行已中断，保留了当时收到的内容。',
          }
        : call,
    )
    return { ...body, calls, attachments: files }
  }
  async #index() {
    const index = await readData<Index>(this.#prefix + 'index', { cards: [] })
    if (!this.#live()) return
    this.#resume = index.current ?? index.cards[0]?.id
    this.#indexed = true
    this.#show({ cards: index.cards.map((card) => ({ ...card, running: 0 })) })
  }
  /** The reply menu needs only the local index, never the active team's
   * draft or its files. Keep both callers on one serialized catalog load. */
  async listReviews() {
    if (!this.#live()) throw Error('账号已切换。')
    this.#catalog ??= this.#index().catch((error) => {
      this.#catalog = undefined
      throw error
    })
    await this.#catalog
    if (!this.#live() || !this.#indexed) throw Error('协作记录尚未载入。')
  }
  async review(key: string) {
    const exists = () => this.#live() && this.#view.cards.some((c) => c.id === key && c.forAnswer)
    if (!exists()) throw Error('本机复核记录已移除。')
    const doc = await this.#load(key)
    if (!exists() || doc.answerReview?.version !== 1) throw Error('本机复核记录已变化。')
    return doc
  }
  async consultResults(link: import('./consult/contract').ConsultLink) {
    await this.listReviews()
    const exists = () => this.#live() && this.#view.cards.some((c) => c.id === link.team)
    if (!exists()) throw Error('该协作记录已移除。')
    const doc = await this.#load(link.team)
    const calls = doc.calls.slice(0, link.members.length)
    if (
      !exists() ||
      doc.mode !== 'roles' ||
      doc.answerReview ||
      calls.length !== link.members.length ||
      calls.some(
        (call, i) =>
          call.id !== link.members[i].id || call.action !== 'initial' || call.role !== link.members[i].role,
      )
    )
      throw Error('本机已找不到这轮分工。')
    return { prompt: doc.prompt, calls }
  }
  async #restore() {
    await this.listReviews()
    if (!this.#live()) return
    const prior = this.#view.cards.some((c) => c.id === this.#resume)
      ? this.#resume
      : this.#view.cards[0]?.id
    const doc = prior ? await this.#load(prior) : fresh()
    if (this.#live()) this.#select(doc)
  }
  async start(request?: TeamRequest) {
    this.#boot ??= this.#restore().catch((error) => {
      if (this.#live()) {
        this.#select(fresh())
        this.warn(error)
      }
    })
    await this.#boot
    if (!this.#live() || !request || request.id === this.#receipt) return
    this.#receipt = request.id
    try {
      if (request.sessionId) await this.open(request.sessionId)
      else {
        const doc = fresh(request.preset, request.mode)
        doc.prompt = request.prompt ?? ''
        doc.attachments = checkMaterials(request.attachments ?? [])
        this.#select(doc, true)
      }
    } catch (error) {
      this.warn(error)
    }
  }

  async open(key: string) {
    const ticket = ++this.#ticket
    this.#show({ busy: true })
    try {
      const doc = await this.#load(key)
      if (this.#live() && ticket === this.#ticket) this.#select(doc)
    } finally {
      if (this.#live() && ticket === this.#ticket) this.#show({ busy: false })
    }
  }
  create(copy = false) {
    const doc = this.#require()
    this.#select(copy ? duplicate(doc) : fresh(), copy)
  }
  edit(fields: Edited) {
    const current = this.#require()
    if (!current.calls.length) this.#put({ ...current, ...fields })
  }
  attach(docId: string, files: Attachment[]) {
    const current = this.#require()
    if (current.id !== docId || current.calls.length) throw new Error('当前问题已更改，请重新选择材料。')
    this.#put({ ...current, attachments: checkMaterials([...current.attachments, ...files]) })
  }
  detach(key: string) {
    const doc = this.#require()
    if (!doc.calls.length)
      this.#put({ ...doc, attachments: doc.attachments.filter((item) => item.id !== key) })
  }
  mark(value: Omit<Mark, 'id'>) {
    const doc = this.#require()
    this.#put({ ...doc, marks: [...doc.marks, { ...value, id: id() }] })
  }
  unmark(key: string) {
    const doc = this.#require()
    this.#put({ ...doc, marks: doc.marks.filter((item) => item.id !== key) })
  }
  delivery(key: string) {
    const doc = this.#require()
    if (doc.calls.some((row) => row.id === key)) this.#put({ ...doc, delivery: key })
  }
  revise(text: string) {
    const doc = this.#require()
    if (doc.delivery) this.#put({ ...doc, drafts: { ...doc.drafts, [doc.delivery]: text } })
  }
  async remove(key: string) {
    if ([...this.#active.values()].some((row) => row.doc === key)) throw new Error('请先停止该问题的运行。')
    if (!this.#view.cards.some((card) => card.id === key)) return
    await this.flush()
    if (!this.#live()) return
    this.#cache.delete(key)
    this.#attachments.delete(key)
    this.#dirty.delete(key)
    this.#show({ cards: this.#view.cards.filter((card) => card.id !== key) })
    if (this.#view.current?.id === key) this.#select(fresh())
    this.#indexDirty = true
    await Promise.all([
      writeData(this.#prefix + 'session/' + key, null),
      writeData(this.#prefix + 'materials/' + key, null),
      this.flush(),
    ])
  }

  #announce() {
    if (!this.#live()) return
    useTeamStatus.setState({
      running: this.#active.size,
      sessionId: this.#active.values().next().value?.doc,
    })
  }
  #publish(flight: Flight) {
    clearTimeout(flight.frame)
    flight.frame = undefined
    const doc = this.#cache.get(flight.doc)
    if (!doc) return
    const calls = doc.calls.map((row) => (row.id === flight.attempt.id ? flight.attempt : row))
    this.#put({ ...doc, calls })
  }
  #end(flight: Flight) {
    this.#active.delete(flight.attempt.id)
    this.#publish(flight)
    this.#announce()
    void this.flush().catch(this.warn)
  }
  stop = (key: string) => {
    const flight = this.#active.get(key)
    if (!flight) return
    flight.attempt = { ...flight.attempt, thinking: false, state: 'stopped', ended: Date.now() }
    flight.controller.abort()
    engine.stop(key)
    this.#end(flight)
  }
  stopAll(key?: string) {
    for (const [id, job] of this.#active) if (!key || job.doc === key) this.stop(id)
  }
  async #run(plan: Plan, flight: Flight) {
    const { request } = plan
    const current = () => this.#live() && this.#active.get(flight.attempt.id) === flight
    const onEvent = (event: RunEvent) => {
      if (!current() || event.runId !== flight.attempt.id) return
      const row = flight.attempt
      if (event.type === 'text') flight.attempt = { ...row, text: row.text + event.delta, thinking: false }
      if (event.type === 'reasoning' && !row.text && !row.thinking)
        flight.attempt = { ...row, thinking: true }
      if (event.type === 'usage')
        flight.attempt = { ...row, usage: event.receipt.usage, receipt: event.receipt.requestId }
      if (event.type === 'context')
        flight.attempt = {
          ...row,
          warning:
            '上下文已缩减，省略 ' + event.omittedChars + ' 字和 ' + event.omittedMessages + ' 条历史消息。',
        }
      if (flight.attempt !== row)
        flight.frame ??= setTimeout(() => {
          if (current()) this.#publish(flight)
        }, 65)
    }
    try {
      const onlyReply = flight.isolated || !!this.#cache.get(flight.doc)?.answerReview
      const result = await engine.run(request, {
        signal: flight.controller.signal,
        tools: [],
        onEvent,
        onlyReply,
      })
      if (!current()) return
      const text = result.text || flight.attempt.text
      const complete = result.status === 'completed' && !!text.trim()
      const state = complete ? 'done' : result.status === 'cancelled' ? 'stopped' : 'failed'
      const round = result.rounds.at(-1)
      flight.attempt = {
        ...flight.attempt,
        state,
        text,
        thinking: false,
        ended: Date.now(),
        error: result.error
          ? safeError(result.error)
          : state === 'failed'
            ? '没有收到完整回复。'
            : undefined,
        usage: result.usage,
        receipt: round?.requestId ?? flight.attempt.receipt,
        estimate: costFor(request.route, result.usage),
      }
    } catch (error) {
      if (current())
        flight.attempt = {
          ...flight.attempt,
          state: 'failed',
          error: safeError(error),
          thinking: false,
          ended: Date.now(),
        }
    } finally {
      if (current()) this.#end(flight)
    }
  }

  launch(proposal: Proposal) {
    this.#launch(proposal, this.#require())
  }

  /** Called only by the reviewed, explicit confirmation in the original
   * conversation. Never select or overwrite the user's open team record. */
  launchReview(proposal: Proposal) {
    const { doc, items, intent } = proposal
    const ref = doc.answerReview?.target
    if (!this.#live() || !this.#indexed || this.#view.busy) throw Error('请等待本机协作记录载入。')
    if (
      !ref ||
      doc.answerReview?.version !== 1 ||
      doc.calls.length ||
      doc.attachments.length ||
      intent.type !== 'initial' ||
      items.length !== doc.members.length ||
      items.length < 1 ||
      items.length > 2 ||
      items.some(
        ({ request, attempt }) =>
          attempt.action !== 'initial' ||
          request.mode !== 'chat' ||
          request.web !== 'off' ||
          request.maxRounds !== 1 ||
          request.materials?.length ||
          request.contextNote ||
          request.messages.length !== 1 ||
          request.messages[0].role !== 'user' ||
          request.messages[0].images?.length ||
          request.messages[0].content !== doc.prompt ||
          request.messages[0].reasoning,
      )
    )
      throw Error('复核的发送范围已变化，请重新核对。')
    if (
      this.#view.cards.some(
        (c) =>
          c.id === doc.id ||
          (c.running && c.forAnswer?.thread === ref.thread && c.forAnswer.answer === ref.answer),
      )
    )
      throw Error('本次复核已提交，或这条回答仍在复核中。')
    this.#launch(proposal, doc)
  }

  /** Start only the user-approved tasks; keep any open team draft intact. */
  checkConsult(proposal: Proposal) {
    const { doc, items, intent } = proposal
    if (!this.#live() || !this.#indexed || this.#view.busy) throw Error('请等待本机协作记录载入。')
    if (
      intent.type !== 'initial' ||
      doc.mode !== 'roles' ||
      doc.calls.length ||
      doc.attachments.length ||
      doc.answerReview ||
      items.length < 2 ||
      items.length > 4 ||
      items.length !== doc.members.length ||
      this.#view.cards.some((c) => c.id === doc.id) ||
      items.some(
        ({ request, attempt }) =>
          attempt.action !== 'initial' ||
          request.mode !== 'chat' ||
          (request.web && request.web !== 'off') ||
          request.maxRounds !== 1 ||
          request.materials?.length ||
          request.contextNote ||
          request.messages.length !== 1 ||
          request.messages[0].role !== 'user' ||
          request.messages[0].images?.length ||
          request.messages[0].content !== doc.prompt ||
          request.messages[0].reasoning,
      )
    )
      throw Error('分工内容已变化，请重新核对。')
    verify(proposal, doc)
    if (this.#active.size + items.length > 4) throw Error('请等待其他并行请求完成，或减少本次成员。')
  }
  async consult(proposal: Proposal, signal: AbortSignal, progress: (doc: TeamRecord) => void) {
    this.checkConsult(proposal)
    const { doc, items } = proposal
    signal.throwIfAborted()
    const selected = new Set(items.map((row) => row.attempt.id))
    return new Promise<TeamRecord>((resolve, reject) => {
      let done = false
      const release = () => {
        done = true
        stopWatching()
        signal.removeEventListener('abort', cancel)
      }
      const cancel = () => {
        if (done) return
        release()
        for (const key of selected) this.stop(key)
        reject(signal.reason ?? new Error('本次分工已停止。'))
      }
      const updated = () => {
        if (done) return
        const latest = this.#cache.get(doc.id)
        if (!latest) return
        const calls = latest.calls.filter((c) => selected.has(c.id))
        if (calls.length !== selected.size) return
        const view = { ...latest, calls }
        progress(view)
        if (calls.every((call) => call.state !== 'running')) {
          release()
          resolve(view)
        }
      }
      const stopWatching = this.listen(updated)
      signal.addEventListener('abort', cancel, { once: true })
      try {
        this.#launch(proposal, doc, true)
        updated()
      } catch (error) {
        if (!done) release()
        reject(error)
      }
    })
  }

  #launch(proposal: Proposal, doc: TeamRecord, isolated = false) {
    verify(proposal, doc)
    if (this.#active.size + proposal.items.length > 4)
      throw new Error('当前还有其他并行请求。请等待完成或先停止部分成员。')
    const calls = [...doc.calls]
    const pending = proposal.items.map((plan) => {
      const attempt = { ...plan.attempt, started: Date.now() }
      const flight: Flight = { doc: doc.id, attempt, isolated, controller: new AbortController() }
      this.#active.set(attempt.id, flight)
      calls.push(attempt)
      return { plan, flight }
    })
    const first = !doc.calls.length
    const members = first
      ? doc.members.map((row) => ({
          ...row,
          binding: calls.find((call) => call.member === row.id)?.binding ?? row.binding,
        }))
      : doc.members
    const draft = pending.find((item) => item.flight.attempt.member === mergeSeat)
    this.#put({ ...doc, calls, members, delivery: draft?.flight.attempt.id ?? doc.delivery })
    this.#announce()
    for (const job of pending) void this.#run(job.plan, job.flight)
  }

  async flush(): Promise<void> {
    for (const job of this.#active.values()) if (job.frame) this.#publish(job)
    clearTimeout(this.#timer)
    this.#timer = undefined
    if (this.#pending) {
      await this.#pending
      return this.flush()
    }
    if (!this.#indexDirty && !this.#dirty.size) return
    const cards = this.#view.cards
    const current = this.#view.current?.id ?? this.#resume
    const dirty = [...this.#dirty.values()]
    const entries: Promise<void>[] = []
    for (const item of dirty) {
      const { attachments, ...body } = item
      entries.push(writeData(this.#prefix + 'session/' + item.id, body))
      if (attachments !== this.#attachments.get(item.id))
        entries.push(writeData(this.#prefix + 'materials/' + item.id, attachments))
    }
    const index: Index = { cards, current: cards.some((row) => row.id === current) ? current : undefined }
    entries.push(writeData(this.#prefix + 'index', index))
    this.#pending = Promise.all(entries)
      .then(() => {
        for (const row of dirty) {
          this.#attachments.set(row.id, row.attachments)
          if (this.#dirty.get(row.id) === row) this.#dirty.delete(row.id)
        }
        if (cards === this.#view.cards && current === (this.#view.current?.id ?? this.#resume))
          this.#indexDirty = false
        this.#releaseUnused()
      })
      .finally(() => {
        this.#pending = undefined
      })
    await this.#pending
  }
  close() {
    this.stopAll()
    this.#disposed = true
    void this.flush().catch(() => undefined)
    this.#watch.clear()
    useTeamStatus.setState({ running: 0, sessionId: undefined })
  }
}

export type Desk = TeamSession
let desk: TeamSession | undefined
export function team(owner: string) {
  if (!desk || desk.owner !== owner) {
    desk?.close()
    desk = new TeamSession(owner)
  }
  return desk
}
function leave() {
  desk?.close()
  desk = undefined
}
window.addEventListener('lingyuan:sign-out', leave)
window.addEventListener('lingyuan:scope-leave', leave)
window.addEventListener('lingyuan:flush', (event) => {
  if (!desk) return
  desk.stopAll()
  const { waitUntil } = (event as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail
  waitUntil(desk.flush())
})
function save() {
  if (desk) void desk.flush().catch(desk.warn)
}
window.addEventListener('pagehide', save)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save()
})

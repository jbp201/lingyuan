import {
  inviteMs,
  moveMs,
  noteLimit,
  permitted,
  staleMs,
  type Movement,
  type Position,
  type SlidePacket,
  type View,
} from './protocol'

export type Target = { key: string; device: string; name: string }
export type Stage = {
  owner: symbol
  position: Position
  current: () => boolean
  perform: (move: Movement) => void
  note: () => string
}
export type Screen = {
  target: Target
  phase: 'waiting' | 'offered' | 'joining' | 'live'
  pending: boolean
  delayed?: boolean
  view?: View
}
type Port = {
  side: 'desktop' | 'android' | 'disabled'
  now: () => number
  uuid: () => string
  online: (peer: Target) => boolean
  send: (peer: Target, frame: SlidePacket) => Promise<void>
  publish: (screen?: Screen, reason?: string) => void
}
type Call = {
  target: Target
  id: string
  phone: string
  phase: Screen['phase']
  expires: number
  lastPulse: number
  view?: View
  sequence: number
  pendingUntil: number
  delayed?: boolean
  revision: number
  order: number
  // The desktop timestamps its own short-lived grants. A phone cannot extend them.
  leases: Map<string, number>
  lease: string
}
const positionChanged = (a: Position, b: Position) =>
  a.black !== b.black ||
  a.picking !== b.picking ||
  a.page !== b.page ||
  a.step !== b.step ||
  a.pages !== b.pages ||
  a.steps !== b.steps

/** Process-local state only. The caller binds this instance to the current profile's LAN channel. */
export class SlideSession {
  private call?: Call
  private stage?: Stage
  private closed = new Set<string>()
  constructor(private port: Port) {}

  private create(target: Target, id: string, phase: Call['phase'], expires: number): Call {
    return {
      target,
      id,
      phase,
      expires,
      phone: '',
      lease: '',
      order: 0,
      revision: 0,
      sequence: 0,
      pendingUntil: 0,
      lastPulse: 0,
      leases: new Map(),
    }
  }
  private emit(s: Call) {
    this.port.publish({
      target: s.target,
      phase: s.phase,
      view: s.view,
      pending: !!s.pendingUntil,
      delayed: s.delayed,
    })
  }
  private post(s: Call, packet: SlidePacket) {
    void this.port.send(s.target, packet).catch(() => {
      if (this.call === s) this.end('连接中断，已停止手机翻页。')
    })
  }
  private valid(s: Call) {
    if (this.call !== s) return false
    if (!this.port.online(s.target) || (this.port.side === 'desktop' && !this.stage?.current())) {
      this.end('连接已断开，手机翻页已结束。')
      return false
    }
    const t = this.port.now()
    if (t >= s.expires || (s.pendingUntil > 0 && t >= s.pendingUntil)) {
      this.end(s.phase === 'live' ? '未收到及时响应，手机翻页已结束。' : '翻页邀请已失效。')
      return false
    }
    return true
  }
  end(reason?: string, notify = true) {
    const s = this.call
    if (!s) return
    this.call = undefined
    this.closed.add(s.id)
    if (this.closed.size > 96) this.closed.delete(this.closed.values().next().value!)
    s.leases.clear()
    s.view = undefined
    this.port.publish(undefined, reason)
    if (notify) this.post(s, { type: 'slide-live', op: 'end', session: s.id })
  }
  unmount(owner: symbol) {
    if (this.stage?.owner === owner) {
      this.end()
      this.stage = undefined
    }
  }
  present(stage: Stage) {
    if (this.port.side !== 'desktop') return
    if (this.stage && this.stage.owner !== stage.owner) this.end()
    this.stage = stage
    const s = this.call
    if (!s || s.phase !== 'live' || !this.valid(s)) return
    const v = s.view
    if (!v || positionChanged(v, stage.position)) {
      const keep = v?.note !== undefined && v.page === stage.position.page
      this.frame(s, !!v?.canBlank, keep)
    }
  }
  invite(target: Target) {
    if (this.call || this.port.side !== 'desktop' || !this.stage?.current() || !this.port.online(target))
      return false
    const s = this.create(target, this.port.uuid(), 'waiting', this.port.now() + inviteMs)
    this.call = s
    this.emit(s)
    this.post(s, { type: 'slide-live', op: 'invite', session: s.id })
    return true
  }
  accept() {
    const s = this.call
    if (!s || s.phase !== 'offered' || !this.valid(s)) return
    s.phone = this.port.uuid()
    s.phase = 'joining'
    s.expires = this.port.now() + staleMs
    this.emit(s)
    this.post(s, { type: 'slide-live', op: 'accept', session: s.id, phone: s.phone })
  }
  options(what: 'notes' | 'blank', on: boolean) {
    const s = this.call
    if (!s || !s.view || this.port.side !== 'desktop' || !this.valid(s)) return
    this.frame(
      s,
      what === 'blank' ? on : s.view.canBlank,
      what === 'notes' ? on : s.view.note !== undefined,
    )
  }
  // Only this projection is allowed onto the wire. Never spread a slide, deck, or workspace.
  private frame(s: Call, canBlank: boolean, shareNote: boolean) {
    const stage = this.stage!
    const { page, pages, step, steps, black, picking } = stage.position
    const view: View = { page, pages, step, steps, black, picking, canBlank }
    if (shareNote && !black && !picking) {
      const raw = stage.note()
      view.note =
        raw.length > noteLimit ? raw.slice(0, noteLimit - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…' : raw
    }
    s.view = view
    s.revision++
    s.pendingUntil = 0
    s.leases.clear()
    this.snapshot(s)
    this.emit(s)
  }
  private snapshot(s: Call) {
    if (!s.view || s.pendingUntil) return
    const now = this.port.now()
    for (const [k, at] of s.leases) if (now - at >= staleMs) s.leases.delete(k)
    const lease = this.port.uuid()
    s.leases.set(lease, now)
    this.post(s, {
      type: 'slide-live',
      session: s.id,
      phone: s.phone,
      op: 'state',
      lease,
      view: s.view,
      order: ++s.order,
      revision: s.revision,
      sequence: s.sequence,
    })
  }
  move(move: Movement) {
    const s = this.call
    if (
      this.port.side !== 'android' ||
      !s ||
      !s.view ||
      s.pendingUntil ||
      !this.valid(s) ||
      this.port.now() >= s.expires - staleMs + moveMs ||
      !permitted(s.view, move)
    )
      return
    s.pendingUntil = this.port.now() + moveMs
    this.emit(s)
    this.post(s, {
      type: 'slide-live',
      op: 'move',
      session: s.id,
      phone: s.phone,
      lease: s.lease,
      move,
      sequence: s.sequence + 1,
      revision: s.revision,
    })
  }
  tick() {
    const s = this.call
    if (!s || !this.valid(s) || this.port.side !== 'android' || !s.view || s.pendingUntil) return
    const now = this.port.now()
    if (!s.delayed && now >= s.expires - staleMs + moveMs) {
      s.delayed = true
      this.emit(s)
    }
    if (now - s.lastPulse >= 1600) {
      s.lastPulse = now
      this.post(s, { type: 'slide-live', op: 'pulse', session: s.id, phone: s.phone, lease: s.lease })
    }
  }
  receive(target: Target, frame: SlidePacket, sent: number) {
    const now = this.port.now()
    if (this.closed.has(frame.session) || !this.port.online(target)) return
    const s = this.call
    if (frame.op === 'invite') {
      if (s || this.port.side !== 'android' || Math.abs(now - sent) >= inviteMs) return
      const offer = this.create(target, frame.session, 'offered', Math.min(now, sent) + inviteMs)
      this.call = offer
      this.emit(offer)
      return
    }
    if (!s || frame.session !== s.id || target.key !== s.target.key || !this.valid(s)) return
    if (frame.op === 'end') {
      this.end('手机翻页已结束。', this.port.side === 'desktop')
      return
    }
    if (!('phone' in frame)) return
    if (this.port.side === 'desktop' && frame.op === 'accept' && s.phase === 'waiting') {
      s.phone = frame.phone
      s.phase = 'live'
      s.expires = now + staleMs
      this.frame(s, false, false)
      return
    }
    if (!s.phone || s.phone !== frame.phone) return
    if (this.port.side === 'android' && frame.op === 'state') {
      if (frame.order <= s.order || frame.sequence < s.sequence || frame.revision < s.revision) return
      const advanced = s.sequence !== frame.sequence
      s.phase = 'live'
      s.lease = frame.lease
      s.delayed = false
      s.expires = now + staleMs
      s.lastPulse = now
      s.order = frame.order
      s.sequence = frame.sequence
      s.revision = frame.revision
      s.view = frame.view
      if (advanced) s.pendingUntil = 0
      this.emit(s)
      return
    }
    if (
      this.port.side !== 'desktop' ||
      s.phase !== 'live' ||
      !s.view ||
      s.pendingUntil ||
      !('lease' in frame)
    )
      return
    const issued = s.leases.get(frame.lease)
    if (issued === undefined || issued > now || now - issued >= staleMs) return
    if (frame.op === 'pulse') {
      if (now - s.lastPulse < 800) return
      s.expires = now + staleMs
      s.lastPulse = now
      this.snapshot(s)
      return
    }
    if (
      frame.op !== 'move' ||
      now - issued >= moveMs ||
      frame.revision !== s.revision ||
      s.sequence + 1 !== frame.sequence ||
      !permitted(s.view, frame.move)
    )
      return
    // Consume before calling the local presenter. A repeated packet can never advance twice.
    s.leases.clear()
    s.sequence = frame.sequence
    s.expires = now + staleMs
    s.pendingUntil = now + moveMs
    this.stage!.perform(frame.move)
  }
}

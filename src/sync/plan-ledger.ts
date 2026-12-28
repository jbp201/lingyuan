import type { Task } from '../planner/contracts'
import { fresh } from '../planner/tasks'
import { collect, sameTask, withShared, type PlanPacket, type SharedTask } from './plan-wire'
import { copyPeer, peerKey, redactShare, type PeerRef } from './wire'

type Phase = 'invite' | 'offered' | 'active' | 'closed' | 'declined'
export type PlanLink = {
  id: string
  peer: PeerRef
  owner: boolean
  task: string
  phase: Phase
  revision: number
  agreed: SharedTask
  pending?: PlanPacket
  attempts: number
  at: number
  conflict?: { revision: number; value: SharedTask; reason?: string }
  issue?: string
}
type WorkStore = {
  get: (id: string) => Task | undefined
  save: (next: Task, previous: number | null) => Promise<Task>
}
export type PlanIO = {
  store: WorkStore
  active: () => boolean
  persist: (links: PlanLink[]) => Promise<void>
  canSend: (p: PeerRef) => boolean
  emit: (p: PeerRef, w: PlanPacket) => Promise<void>
  alert: (title: string) => void
}
const uid = () => crypto.randomUUID()
const retired = (link: PlanLink) => link.phase === 'closed' || link.phase === 'declined'
const samePair = (link: PlanLink, peer: PeerRef) => peerKey(link.peer) === peerKey(peer)
const day = 86400000
export function shareable(t: Task) {
  const value = collect(t)
  const text = JSON.stringify(value)
  if (text.length > 105000) throw new Error('待办说明过长，请缩短后再联动。')
  if (redactShare(text) !== text) throw new Error('内容可能含有访问令牌。请移除令牌后再同步。')
  return value
}
type Changes = Partial<Omit<PlanLink, 'task' | 'peer' | 'id' | 'owner'>>
const shape = (link: PlanLink, edits: Changes, pending?: PlanPacket): PlanLink => ({
  ...link,
  ...edits,
  pending,
  attempts: 0,
  at: Date.now(),
  issue: undefined,
})
const version = (link: PlanLink, accepted?: string, rejected?: string): PlanPacket => ({
  type: 'schedule',
  link: link.id,
  action: 'version',
  value: link.agreed,
  revision: link.revision,
  accepted,
  rejected,
})
const seen = (l: PlanLink): PlanPacket => ({
  type: 'schedule',
  link: l.id,
  action: 'seen',
  revision: l.revision,
})
const join = (l: PlanLink): PlanPacket => ({ type: 'schedule', link: l.id, action: 'join' })

// The device offering a task sequences its versions. The other device can propose edits based
// on a specific revision. Wall clocks and app restart order never decide which edit survives.
export class PlanLedger {
  #links: PlanLink[]
  #io: PlanIO
  #tail: Promise<void> = Promise.resolve()
  constructor(links: PlanLink[], io: PlanIO) {
    this.#links = links
    this.#io = io
  }
  get links() {
    return this.#links
  }
  #serialize<T>(action: () => Promise<T>) {
    const op = this.#tail.then(async () => {
      if (!this.#io.active()) throw new Error('账号已切换，日程联动暂停。')
      return action()
    })
    this.#tail = op.then(
      () => {},
      () => {},
    )
    return op
  }
  flush() {
    return this.#tail
  }
  async #replace(links: PlanLink[]) {
    if (!this.#io.active()) return
    await this.#io.persist(links)
    this.#links = links
  }
  async #record(l: PlanLink) {
    await this.#replace([l, ...this.#links.filter((item) => item.id !== l.id)])
  }
  #lookup(id: string) {
    const link = this.#links.find((l) => l.id === id)
    if (!link) throw new Error('这项联动已失效。')
    return link
  }
  async #publish(link: PlanLink) {
    const mail = link.pending
    const send = mail && this.#io.canSend(link.peer)
    const next = send ? { ...link, at: Date.now(), attempts: link.attempts + 1 } : link
    await this.#record(next)
    if (!send || !mail || !this.#io.active()) return
    try {
      await this.#io.emit(next.peer, mail)
      if (['seen', 'decline', 'end'].includes(mail.action))
        await this.#record({ ...next, pending: undefined })
    } catch {
      await this.#record({ ...next, issue: '未能发出更新，恢复连接后会重试。' })
    }
  }
  async #close(l: PlanLink, phase: 'declined' | 'closed', packet?: PlanPacket) {
    const agreed = collect(fresh(l.agreed.title))
    await this.#publish(shape(l, { phase, agreed, conflict: undefined }, packet))
  }
  offer(task: Task, peer: PeerRef) {
    return this.#serialize(async () => {
      const actual = this.#io.store.get(task.id)
      if (!actual || actual.updated !== task.updated) throw new Error('请重新打开已更新的待办再分享。')
      if (this.#links.some((l) => l.task === task.id && !retired(l)))
        throw new Error('该日程已经关联设备。')
      const value = shareable(actual)
      const id = uid()
      const link: PlanLink = {
        id,
        peer: copyPeer(peer),
        task: task.id,
        owner: true,
        phase: 'offered',
        revision: 1,
        agreed: value,
        at: Date.now(),
        attempts: 0,
      }
      await this.#publish({ ...link, pending: { type: 'schedule', action: 'invite', link: id, value } })
    })
  }
  accept(id: string) {
    return this.#serialize(async () => {
      const l = this.#lookup(id)
      if (l.phase !== 'invite') return
      const prior = this.#io.store.get(l.task)
      if (!prior) {
        const base = { ...fresh(), id: l.task, uid: id + '@sync.lingyuan.local' }
        await this.#io.store.save(withShared(base, l.agreed), null)
      }
      await this.#publish(shape(l, { phase: 'active' }, join(l)))
    })
  }
  detach(id: string) {
    return this.#serialize(async () => {
      const l = this.#lookup(id)
      if (retired(l)) return this.#replace(this.#links.filter((x) => x !== l))
      const no = l.phase === 'invite'
      await this.#close(l, no ? 'declined' : 'closed', {
        type: 'schedule',
        action: no ? 'decline' : 'end',
        link: id,
      })
    })
  }
  #author(l: PlanLink, task: Task) {
    const value = shareable(task)
    if (sameTask(l.agreed, value)) return l
    return shape(l, { revision: l.revision + 1, agreed: value })
  }
  async #sync(l: PlanLink, force: boolean) {
    if (l.phase === 'active' || l.phase === 'offered') {
      const item = this.#io.store.get(l.task)
      if (!item) return this.#close(l, 'closed', { type: 'schedule', action: 'end', link: l.id })
      if (l.phase === 'active' && !l.conflict) {
        if (l.owner) {
          const advanced = this.#author(l, item)
          if (advanced !== l) return this.#publish({ ...advanced, pending: version(advanced) })
        } else if (!l.pending || l.pending.action === 'seen') {
          const value = shareable(item)
          if (!sameTask(l.agreed, value)) {
            return this.#publish(
              shape(
                l,
                {},
                {
                  type: 'schedule',
                  action: 'publish',
                  link: l.id,
                  value,
                  revision: l.revision,
                  proposal: uid(),
                },
              ),
            )
          }
        }
        if (l.issue && !l.pending) await this.#record({ ...l, issue: undefined })
      }
    }
    if (!l.pending || !this.#io.canSend(l.peer)) return
    const pause = Math.min(day, 30000 * 2 ** Math.min(12, Math.max(0, l.attempts - 1)))
    if (force || !l.attempts || Date.now() - l.at >= pause) await this.#publish(l)
  }
  sync(id?: string) {
    return this.#serialize(async () => {
      for (const l of this.#links) {
        if ((id && l.id !== id) || !this.#io.active()) continue
        try {
          await this.#sync(l, !!id)
        } catch (e) {
          const issue = e instanceof Error ? e.message : '日程联动未完成。'
          if (issue !== l.issue) await this.#record({ ...l, issue })
        }
      }
    })
  }
  resolve(id: string, prefer: 'local' | 'remote') {
    return this.#serialize(async () => {
      const l = this.#lookup(id),
        local = this.#io.store.get(l.task),
        next = l.conflict
      if (!next || !local || l.owner) throw new Error('日程已变化，请重新打开。')
      if (prefer === 'remote') await this.#io.store.save(withShared(local, next.value), local.updated)
      const revised = shape(l, { revision: next.revision, agreed: next.value, conflict: undefined })
      if (prefer === 'remote' || sameTask(local, next.value))
        return this.#publish({ ...revised, pending: seen(revised) })
      await this.#publish({
        ...revised,
        pending: {
          type: 'schedule',
          link: id,
          action: 'publish',
          revision: next.revision,
          value: shareable(local),
          proposal: uid(),
        },
      })
    })
  }
  receive(peer: PeerRef, msg: PlanPacket) {
    return this.#serialize(async () => {
      const link = this.#links.find((l) => l.id === msg.link)
      if (!link) {
        if (msg.action !== 'invite' || this.#links.filter((l) => l.phase === 'invite').length >= 60) return
        const l: PlanLink = {
          id: msg.link,
          peer: copyPeer(peer),
          owner: false,
          task: uid(),
          phase: 'invite',
          revision: 1,
          agreed: msg.value,
          at: Date.now(),
          attempts: 0,
        }
        await this.#record(l)
        this.#io.alert('有新的待办联动邀请。')
        return
      }
      if (!samePair(link, peer)) return
      if (retired(link)) {
        if (msg.action === 'invite' || msg.action === 'publish' || msg.action === 'version')
          await this.#io.emit(link.peer, { type: 'schedule', action: 'end', link: link.id })
        return
      }
      if (msg.action === 'end' || (msg.action === 'decline' && link.phase === 'offered')) {
        await this.#close(link, msg.action === 'end' ? 'closed' : 'declined')
        return
      }
      if (msg.action === 'invite') {
        if (!link.owner && link.phase === 'active' && link.pending?.action === 'join')
          await this.#publish(link)
        return
      }
      if (link.phase === 'invite') return
      const local = this.#io.store.get(link.task)
      if (!local) return this.#close(link, 'closed', { type: 'schedule', action: 'end', link: link.id })
      if (link.owner) {
        if (msg.action === 'seen') {
          if (msg.revision === link.revision && link.pending?.action === 'version')
            await this.#record(shape(link, {}))
          return
        }
        if (msg.action !== 'join' && msg.action !== 'publish') return
        if (msg.action === 'publish' && link.phase !== 'active') return
        let l: PlanLink
        try {
          l = this.#author(link, local)
        } catch {
          await this.#record({ ...link, issue: '请移除本机内容中的访问令牌，暂未同步。' })
          return
        }
        let accepted: string | undefined
        if (msg.action === 'publish') {
          if (sameTask(l.agreed, msg.value)) accepted = msg.proposal
          else if (msg.revision === l.revision) {
            try {
              const result = await this.#io.store.save(withShared(local, msg.value), local.updated)
              l = this.#author(l, result)
              accepted = msg.proposal
            } catch {
              const latest = this.#io.store.get(l.task)
              if (!latest) return this.#close(l, 'closed', { type: 'schedule', action: 'end', link: l.id })
              l = this.#author(l, latest)
            }
          }
        }
        return this.#publish(
          shape(
            l,
            { phase: 'active' },
            version(l, accepted, msg.action === 'publish' && !accepted ? msg.proposal : undefined),
          ),
        )
      }
      if (
        msg.action !== 'version' ||
        link.phase !== 'active' ||
        msg.revision < link.revision ||
        (link.conflict && link.conflict.revision > msg.revision)
      )
        return
      const pending = link.pending?.action === 'publish' ? link.pending : undefined
      const acknowledged =
        !!pending && msg.accepted === pending.proposal && sameTask(msg.value, pending.value)
      if (pending && !acknowledged && msg.revision === link.revision && msg.rejected !== pending.proposal)
        return
      const matches = sameTask(local, msg.value)
      const dirty = !sameTask(local, link.agreed)
      if (msg.revision === link.revision && !pending && dirty && !link.conflict) {
        if (link.pending?.action === 'join') await this.#record(shape(link, {}))
        return this.#sync(shape(link, {}), true)
      }
      let problem = ''
      if (!acknowledged && !matches) {
        if (dirty || pending) problem = '两台设备都修改了这项待办。'
        else {
          try {
            await this.#io.store.save(withShared(local, msg.value), local.updated)
          } catch {
            problem = '本机已有相似待办或刚刚保存了修改。'
          }
        }
      }
      if (problem) {
        if (link.conflict?.revision === msg.revision) return
        await this.#record(
          shape(link, { conflict: { revision: msg.revision, value: msg.value, reason: problem } }),
        )
        this.#io.alert('日程有两份不同的修改，请选择要保留的版本。')
        return
      }
      const next = shape(link, { agreed: msg.value, revision: msg.revision, conflict: undefined })
      await this.#publish({ ...next, pending: seen(next) })
      if (acknowledged && !matches) await this.#sync(next, false)
    })
  }
}

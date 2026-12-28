import { create } from 'zustand'
import { readData, writeData } from '../core/storage'
import { scope, toast, warn } from '../core/app'
import { remind } from '../core/notifications'
import { planner } from '../planner/store'
import type { PlanPacket } from './plan-wire'
import { PlanLedger, type PlanLink, type PlanIO } from './plan-ledger'
import { peerKey, type PeerRef } from './wire'

const base = () => ({ links: [] as PlanLink[], ready: false })
export const usePlanLinks = create(base)
let active: PlanLedger | undefined
let watch: (() => void) | undefined
let wake: ReturnType<typeof setTimeout> | undefined
let version = 0
let lastCheck = 0
let devices = ''
function schedule() {
  if (wake) return
  wake = setTimeout(() => {
    wake = undefined
    lastCheck = Date.now()
    const sync = active
    void sync?.sync().catch((e) => {
      if (active === sync) warn(e)
    })
  }, 180)
}
export function refreshPlanLinks(peers: PeerRef[]) {
  const list = peers.map(peerKey).sort().join(',')
  if (active && (list !== devices || Date.now() - lastCheck > 30000)) schedule()
  devices = list
}
export function stopPlanLinks() {
  version++
  watch?.()
  watch = undefined
  clearTimeout(wake)
  wake = undefined
  active = undefined
  devices = ''
  usePlanLinks.setState(base(), true)
}
export async function startPlanLinks(io: Pick<PlanIO, 'canSend' | 'emit'>) {
  stopPlanLinks()
  const setup = version
  const owner = scope()
  const name = 'sync-schedule/v1/' + owner
  const store = planner(owner)
  const [links] = await Promise.all([readData<PlanLink[]>(name, []), store.load()])
  const live = () => version === setup && scope() === owner && store.active()
  if (!live()) return
  active = new PlanLedger(links, {
    ...io,
    active: live,
    store: {
      get: (key) => store.read().items.find((t) => t.id === key),
      save: (n, previous) => store.save(n, previous),
    },
    async persist(entries) {
      await writeData(name, entries)
      if (live()) usePlanLinks.setState({ links: entries })
    },
    alert(title) {
      if (!live()) return
      toast(title)
      remind('灵元设备接力', title, 'tasks')
    },
  })
  let items = store.read().items
  watch = store.subscribe(() => {
    if (items !== store.read().items) {
      items = store.read().items
      schedule()
    }
  })
  usePlanLinks.setState({ links, ready: true })
  schedule()
}

export function pairedPlans() {
  if (!active) throw new Error('正在打开日程，请稍后重试。')
  return active
}
export async function receivePlan(peer: PeerRef, packet: PlanPacket) {
  await pairedPlans().receive(peer, packet)
}
window.addEventListener('lingyuan:flush', (event) => {
  if (active)
    (event as CustomEvent<{ waitUntil: (work: Promise<unknown>) => void }>).detail.waitUntil(active.flush())
})

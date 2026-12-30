import { create } from 'zustand'
import { toast } from '../core/app'
import { isAndroid, isDesktop } from '../platform'
import { local, localSend, updateRoom } from '../sync/local'
import { peerKey, type Peer } from '../sync/wire'
import { slideSlot, type SlidePacket } from './protocol'
import { SlideSession, type Screen, type Target } from './session'

export const useSlides = create<{ choices: Target[]; current?: Screen; reason?: string }>(() => ({
  choices: [],
}))
const set = useSlides.setState
const foreground = () => !document.hidden && document.hasFocus()
const seen = new Set<string>()
let timer: number | undefined

function connected(target: Target) {
  const { host, pc, connected } = local()
  if (!useSlides.getState().choices.some((p) => p.key === target.key)) return false
  if (isDesktop)
    return (
      !!host?.active && host.devices.some((d) => d.id === target.device && Date.now() - d.lastSeen < 30000)
    )
  return (
    isAndroid &&
    connected &&
    !!pc &&
    pc.id === target.device &&
    target.key === ['lan', pc.id, pc.deviceId].join('/')
  )
}
export const slides = new SlideSession({
  side: isDesktop ? 'desktop' : isAndroid ? 'android' : 'disabled',
  now: () => Date.now(),
  uuid: () => crypto.randomUUID(),
  online: (target) => foreground() && connected(target),
  async send(target, body) {
    // Bypass the durable message/report queue. A failed move must never be retried.
    if (body.op !== 'end' && (!foreground() || !connected(target))) throw Error('手机翻页已结束。')
    if (body.op === 'end') {
      const { pc, host } = local()
      if (isDesktop && !host?.devices.some((d) => d.id === target.device)) return
      if (isAndroid && (!pc || target.key !== ['lan', pc.id, pc.deviceId].join('/'))) return
    }
    const id = crypto.randomUUID()
    await localSend(target.device, {
      kind: 'chat',
      id,
      ref: slideSlot(body),
      title: '灵元接力',
      text: JSON.stringify({ v: 1, id, time: Date.now(), body }),
    })
  },
  publish(current, reason) {
    set({ current, reason })
    if (!current) {
      window.clearInterval(timer)
      timer = undefined
      if (isAndroid && reason && foreground()) toast(reason)
    } else if (timer === undefined) {
      timer = window.setInterval(
        () => {
          slides.tick()
          if (isAndroid && foreground() && useSlides.getState().current)
            void updateRoom().catch(() => slides.end())
        },
        isAndroid ? 430 : 600,
      )
    }
  },
})

// Consent is for this show alone. Sharing conversations, running model tasks
// or approving operations are independent grants.
export function slidePeers(peers: Peer[]) {
  const choices = peers
    .filter(
      (p) =>
        p.channel === 'lan' &&
        !!p.linkId &&
        p.online &&
        (isDesktop ? p.platform === 'android' : isAndroid && p.platform === 'desktop'),
    )
    .map((p) => ({ device: p.device, key: peerKey(p), name: p.name }))
  const old = useSlides.getState().choices
  if (
    old.length !== choices.length ||
    old.some((p, i) => p.key !== choices[i].key || p.name !== choices[i].name)
  ) {
    set({ choices })
    slides.tick()
  }
}

export function receiveSlide(peer: Peer, body: SlidePacket, id: string, time: number, slot?: string) {
  if (peer.channel !== 'lan' || !peer.linkId || !peer.online || slot !== slideSlot(body) || seen.has(id))
    return
  const link = useSlides.getState().choices.find((p) => p.key === peerKey(peer))
  if (!link || !foreground()) return
  seen.add(id)
  if (seen.size > 240) seen.delete(seen.values().next().value!)
  slides.receive(link, body, time)
}
function reset() {
  slides.end()
  set({ choices: [], reason: undefined })
}
window.addEventListener('lingyuan:scope-leave', reset)
window.addEventListener('lingyuan:sign-out', reset)
window.addEventListener('pagehide', () => slides.end())
window.addEventListener('blur', () => {
  if (!foreground()) slides.end()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) slides.end()
})

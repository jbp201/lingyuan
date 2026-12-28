import { create } from 'zustand'
import { platform, isAndroid, isDesktop } from '../platform'
import { call } from '../platform/desktop'
import { inBackground, stopStandby, didReceive } from './standby'
import { issueWatch, PairError } from './lan-client'
import { data, id, safeError, scope, toast, warn } from '../core/app'
import {
  base64Decode,
  base64Encode,
  MAX_TRANSFER,
  type Channel,
  type HostAction,
  type HostStatus,
  type Invite,
  type MobileConnection,
  type PacketBody,
} from '../shared/lan'
import { forgetPC, getFile, hello, pair, readChannel, sendPacket, type PendingPair } from './lan-client'

export type LocalState = {
  phoneLoaded?: boolean
  host?: HostStatus
  pc?: Omit<MobileConnection, 'key'>
  connected: boolean
  problem: string
  room?: Channel
  pending?: PendingPair
}
let pc: MobileConnection | undefined
let pairCtrl: AbortController | undefined
let roomRevision: string | undefined
let lastGeneration = 0
let unsubscribe: (() => void) | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let fetching = false
const idle: LocalState = { connected: false, problem: '' }
export const useLocal = create<LocalState>(() => idle)
const set = useLocal.setState
export const local = useLocal.getState
const slot = () => scope() + '.ly.lan'
function updatePC(item: MobileConnection) {
  pc = item
  const { key: _, ...summary } = item
  roomRevision = undefined
  set({ pc: summary, phoneLoaded: true, room: undefined, connected: false, problem: '' })
  changed()
}
function changed() {
  window.dispatchEvent(new CustomEvent('lingyuan:local-update'))
}
export async function hostCommand(command: HostAction) {
  const v = lastGeneration
  const result = await call('host.command', command)
  if (v === lastGeneration) {
    set({ host: result, connected: result.active, problem: '' })
    changed()
  }
  return result
}
export async function watchPC(minutes: number, signal: AbortSignal) {
  const current = pc
  if (!current) throw new Error('电脑未连接。')
  const { ticket, expires, cursor } = await issueWatch(current, minutes, signal)
  if (current !== pc) throw new Error('已切换配对电脑。')
  return {
    channel: 'lan' as const,
    ticket,
    expires,
    cursor,
    host: current.host,
    port: current.port,
    pin: current.pin,
  }
}
export async function updateRoom() {
  const current = pc
  if (!current) return
  if (fetching) return
  fetching = true
  try {
    const room = await readChannel(current, roomRevision)
    if (current !== pc) return
    const wasOffline = !local().connected
    roomRevision = room.revision
    set({ room: { ...room, items: room.items || local().room?.items || [] }, connected: true, problem: '' })
    if (room.items || wasOffline) changed()
    else if (room.cursor) didReceive('lan', room.cursor)
  } catch (e) {
    if (current === pc) {
      // Only the pinned host rejecting the actual pairing can retire it. A
      // timeout, a sleeping PC or an expired notification ticket cannot.
      if (e instanceof PairError && e.code === 401) {
        pc = undefined
        roomRevision = undefined
        set({ room: undefined, pc: undefined, connected: false, problem: '电脑已解除配对，请重新连接。' })
        changed()
        await platform.writeSecret(slot(), null).catch(warn)
        return
      }
      const wasOnline = local().connected
      set({ connected: false, problem: '暂时无法连接电脑，请检查两端的网络和配对状态。' })
      if (wasOnline) changed()
    }
  } finally {
    fetching = false
  }
}
export async function resumeLocal() {
  if (isAndroid && pc) await updateRoom()
  if (isDesktop && local().host?.active) await hostCommand({ op: 'status' })
}
async function refresh() {
  const mine = lastGeneration
  try {
    if (!inBackground()) await resumeLocal()
  } catch (e) {
    set({ problem: safeError(e) })
  }
  if (mine === lastGeneration)
    timer = setTimeout(() => void refresh(), isDesktop ? 8000 : pc && !document.hidden ? 2300 : 8200)
}
export async function initLocal() {
  const v = lastGeneration
  if (unsubscribe) unsubscribe()
  clearTimeout(timer)
  if (isDesktop) {
    await call('host.profile', scope())
    if (v !== lastGeneration) return
    unsubscribe = window.lingyuan?.listen(
      'host.changed',
      () => void hostCommand({ op: 'status' }).catch(warn),
    )
    const status = await hostCommand({ op: 'status' })
    if (v === lastGeneration && data().autoLan && !status.active) {
      try {
        await hostCommand({ op: 'start' })
      } catch (error) {
        if (v === lastGeneration) set({ problem: safeError(error) })
      }
    }
  }
  if (isAndroid) {
    const saved = await platform.readSecret(slot())
    if (v !== lastGeneration) return
    if (saved) updatePC(JSON.parse(saved))
    else {
      set({ phoneLoaded: true })
      changed()
    }
  }
  if (v === lastGeneration) void refresh()
}
export function cancelPair() {
  pairCtrl?.abort()
  set({ pending: undefined })
}
export async function joinPC(invite: Invite) {
  cancelPair()
  const ctrl = (pairCtrl = new AbortController())
  try {
    const item = await pair(invite, (pending) => set({ pending }), ctrl.signal)
    ctrl.signal.throwIfAborted()
    await platform.writeSecret(slot(), JSON.stringify(item))
    updatePC(item)
    await updateRoom()
    toast('已连接 ' + item.name)
  } catch (e) {
    if (!ctrl.signal.aborted) throw e
  } finally {
    if (pairCtrl === ctrl) set({ pending: undefined })
  }
}
export async function reconnectTo(host: string, port: number) {
  if (!pc) return
  const candidate = { ...pc, host, port }
  const next = await hello(candidate)
  if (next.id !== pc.id) throw new Error('电脑身份不一致，请核对设备。')
  await platform.writeSecret(slot(), JSON.stringify(candidate))
  updatePC(candidate)
  await updateRoom()
}
export async function disconnectPC() {
  stopStandby()
  const old = pc
  pc = undefined
  roomRevision = undefined
  lastGeneration++
  await platform.writeSecret(slot(), null)
  set({ room: undefined, pc: undefined, connected: false, problem: '' })
  changed()
  if (old) void forgetPC(old).catch(() => {})
  clearTimeout(timer)
  void refresh()
}
export async function localSend(deviceId: string, packet: PacketBody) {
  if (isDesktop) await hostCommand({ op: 'send', id: deviceId, packet })
  else {
    if (!pc || pc.id !== deviceId) throw new Error('请先配对电脑')
    await sendPacket(pc, packet)
    void updateRoom()
  }
}
export async function localFile(deviceId: string, file: File) {
  if (file.size > MAX_TRANSFER || !file.size) throw new Error('单个文件大小需在 1 字节至 16 MB 之间')
  const content = base64Encode(new Uint8Array(await file.arrayBuffer()))
  await localSend(deviceId, {
    id: id(),
    kind: 'file',
    filename: file.name,
    title: file.name,
    mime: file.type,
    text: '',
    base64: content,
  })
}
export async function downloadLocal(deviceId: string, packetId: string) {
  const body = isDesktop
    ? await call('host.file', { deviceId, id: packetId })
    : pc
      ? (await getFile(pc, packetId)).base64
      : undefined
  if (!body) throw new Error('设备上的这个文件已失效')
  return base64Decode(body)
}
window.addEventListener('lingyuan:scope-leave', () => {
  lastGeneration++
  unsubscribe?.()
  unsubscribe = undefined
  clearTimeout(timer)
  cancelPair()
  if (isDesktop && local().host?.active) void call('host.command', { op: 'stop' }).catch(() => {})
  pc = undefined
  roomRevision = undefined
  set(idle, true)
})

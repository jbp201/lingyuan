import { create } from 'zustand'
import { data, scope, useData, useStoreStatus } from '../core/app'
import { enableNotifications } from '../core/notifications'
import { isAndroid, platform } from '../platform'
import type { RelayDuration, RelaySource } from '../platform/contracts'

type RelayState = { until: number; pending: boolean; held: boolean; channels?: RelaySource['channel'][] }
export const useStandby = create<RelayState>(() => ({ until: 0, pending: false, held: false }))
const update = useStandby.setState
const read = useStandby.getState
let requestedBy: string | undefined
let sequence = 0
let ready = () => false
let watch: (
  minutes: number,
  signal: AbortSignal,
) => Promise<{ sources: RelaySource[]; expected: number }> = async () => ({ sources: [], expected: 0 })
export const inBackground = () => isAndroid && document.hidden
export const standbyActive = () => isAndroid && requestedBy === scope() && read().until > Date.now()
export const waitingForApp = () => inBackground() && read().held
export function holdForApp() {
  update({ held: true })
}
export function stopStandby() {
  if (!isAndroid || (!requestedBy && !read().until && !read().pending)) return
  requestedBy = undefined
  sequence++
  update({ until: 0, pending: false, channels: [] })
  void platform.relaySession?.(0).catch(() => {})
}
function eligible() {
  return (
    !!requestedBy &&
    requestedBy === scope() &&
    useStoreStatus.getState().ready &&
    data().syncConversations &&
    ready()
  )
}

export async function startStandby(minutes: Exclude<RelayDuration, 0>) {
  if (!platform.relaySession || !isAndroid) throw new Error('此功能需要灵元 Android 客户端。')
  if (read().pending || standbyActive()) return
  const current = ++sequence
  requestedBy = scope()
  update({ pending: true })
  try {
    if (!eligible()) throw new Error('请先配对设备并开启任务接力。')
    if (!(await enableNotifications())) throw new Error('需要先启用通知，方便随时查看或停止后台接力。')
    if (current !== sequence) return
    if (!eligible()) throw new Error('配对状态已变化，请重新选择连接。')
    const ctl = new AbortController()
    const timeout = setTimeout(() => ctl.abort(), 4200)
    let sources: RelaySource[]
    let allChannelsWatched = false
    try {
      const requested = await watch(minutes, ctl.signal)
      sources = requested.sources.filter(
        (s) =>
          /^[A-Za-z0-9_-]{43}$/.test(s.ticket) && /^\d{1,16}$/.test(s.cursor) && s.expires > Date.now(),
      )
      allChannelsWatched = sources.length > 0 && sources.length === requested.expected
    } finally {
      clearTimeout(timeout)
    }
    if (current !== sequence || !eligible()) {
      if (current === sequence) stopStandby()
      return
    }
    const { until } = await platform.relaySession(minutes, sources, allChannelsWatched)
    if (current !== sequence || !eligible()) {
      if (current === sequence) stopStandby()
      else if (!requestedBy) void platform.relaySession(0).catch(() => {})
      return
    }
    if (!Number.isFinite(until) || until <= Date.now())
      throw new Error('接力没有启动。请保持灵元在前台再试。')
    update({ until, pending: false, channels: sources.map((s) => s.channel) })
  } catch (e) {
    if (current !== sequence) return
    stopStandby()
    const code = (e as { code?: string })?.code
    if (code === 'NOTICE_PERMISSION' || String(e).includes('NOTICE_PERMISSION'))
      throw new Error('请先在通知设置中允许灵元和任务通知。')
    if (code === 'RELAY_CHANNEL' || String(e).includes('RELAY_CHANNEL'))
      throw new Error('请在系统通知设置中允许「限时后台接力」频道后再试。')
    throw e
  }
}

// Native events only carry the session deadline. The regular pinned and
// encrypted clients retain responsibility for identity, deduplication and delivery.
export function didReceive(channel: RelaySource['channel'], cursor: string) {
  if (!standbyActive() || !read().channels?.includes(channel)) return
  void platform.relayAck?.({ until: read().until, channel, cursor }).catch(() => {})
}
export function bindStandby(paired: () => boolean, receive: () => void, issue: typeof watch) {
  if (!isAndroid) return
  ready = paired
  watch = issue
  platform.onRelayTick?.(({ until }) => {
    if (!until || until <= Date.now()) {
      requestedBy = undefined
      update({ until: 0, pending: false, channels: [] })
      return
    }
    if (!eligible() || !data().notify) {
      stopStandby()
      return
    }
    update({ until })
    if (inBackground()) receive()
  })
  const visible = () => {
    if (document.hidden) return
    if (read().held) update({ held: false })
    if (!requestedBy || read().pending) return
    const current = sequence
    void platform
      .relayStatus?.()
      .then(({ until }) => {
        if (current !== sequence || read().pending) return
        if (until <= Date.now() || !eligible()) stopStandby()
        else update({ until })
      })
      .catch(() => {
        if (current === sequence) stopStandby()
      })
  }
  platform.onResume?.(visible)
  document.addEventListener('visibilitychange', visible)
  useData.subscribe((s, last) => {
    if (
      (last.syncConversations && !s.syncConversations) ||
      (last.notify && !s.notify) ||
      (last.sync && !s.sync)
    )
      stopStandby()
  })
  window.addEventListener('lingyuan:sign-out', stopStandby)
  window.addEventListener('lingyuan:scope-leave', stopStandby)
}

import { create } from 'zustand'
import { platform } from '../platform'
import { endForm, receiveForm } from './form-store'
import type { Pulse, Request, Response, Surface, WindowLevel } from './contracts'

const bridge = platform.kind === 'desktop' ? platform.computer : undefined
export type ComputerState = Omit<Pulse, 'grant'> & { available: boolean; busy: boolean }
export const useComputer = create<ComputerState>(() => ({
  available: !!bridge,
  status: 'off',
  busy: false,
}))
let active: string | undefined
let revision = 0
let binding: Promise<void> | undefined
const get = useComputer.getState
const put = useComputer.setState
export const message = (e: unknown) =>
  e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    : '与本机窗口的连接已中断。'
function update(state: Pulse) {
  const { grant, ...visible } = state
  if (state.status !== 'active') endForm(state.status !== 'paused')
  if (state.status !== 'active') revision++
  active = state.status === 'active' || state.status === 'paused' ? grant : undefined
  put({ ...visible, available: !!bridge, busy: false }, true)
}
bridge?.listen((state) => {
  if (!active || active !== state.grant) return
  if (state.progress) return receiveForm(active, state.progress)
  update(state)
})
export function ownsComputer(owner: string, threadId?: string) {
  const state = get()
  return (
    !!active && state.scope === owner && state.threadId === threadId && (state.expiresAt ?? 0) > Date.now()
  )
}
export function stopComputer() {
  revision++
  active = undefined
  binding = undefined
  update({ status: 'off' })
  if (bridge) void bridge.request({ op: 'stop' }).catch(() => {})
}
export function pauseComputer(reason = '已暂停。请在本机重新确认后继续。') {
  const grant = active
  if (!grant || get().status !== 'active') return
  revision++
  endForm()
  put({ status: 'paused', busy: false, reason })
  if (bridge)
    void bridge.request({ op: 'pause', grant }).catch(() => {
      if (grant === active) stopComputer()
    })
}
if (bridge) {
  for (const type of ['lingyuan:scope-leave', 'lingyuan:sign-out', 'pagehide']) {
    window.addEventListener(type, stopComputer)
  }
}

async function request(command: Request): Promise<Response> {
  if (!bridge) throw Error('需使用受支持的灵元 Windows 桌面端。')
  try {
    return await bridge.request(command)
  } catch (e) {
    throw Error(message(e))
  }
}
async function work(command: Request) {
  if (get().busy) throw Error('正在检查授权窗口，请稍后再试。')
  const before = revision
  put({ busy: true })
  try {
    const response = await request(command)
    if (
      revision !== before &&
      !(command.op === 'execute' && command.grant === active && get().status === 'paused' && response.text)
    )
      throw Error('本次窗口请求已停止。')
    return response
  } finally {
    if (before === revision) put({ busy: false })
  }
}
export async function listWindows(owner: string, minimized = false) {
  return (await work({ op: 'windows', owner, minimized })).windows ?? []
}
export async function restoreWindow(owner: string, choice: string) {
  const { windows } = await work({ op: 'restore', owner, choice })
  if (windows?.length !== 1 || windows[0].minimized || windows[0].id === choice)
    throw Error('窗口未能还原，请手动还原后重新查看。')
  return windows
}
export async function authorize(
  owner: string,
  threadId: string | undefined,
  choice: string,
  level: WindowLevel = 'full',
) {
  const { state } = await work({ op: 'grant', owner, threadId, choice, level })
  if (
    !state?.grant ||
    state.status !== 'active' ||
    state.scope !== owner ||
    state.threadId !== threadId ||
    state.level !== level
  ) {
    stopComputer()
    throw Error('未完成窗口授权，请重试。')
  }
  revision++
  update(state)
}
export async function restrictWindow(level: WindowLevel) {
  if (!active || get().status !== 'active') throw Error('请先在本机确认当前窗口。')
  const { state } = await work({ op: 'restrict', grant: active, level })
  if (state?.status !== 'active' || state.grant !== active || state.level !== level) {
    stopComputer()
    throw Error('无法核对授权范围，请重新选择窗口。')
  }
  update(state)
}
export async function resumeWindow(
  owner: string,
  threadId: string | undefined,
  key?: string,
  restore = false,
) {
  const grant = active
  const before = get()
  if (!grant || before.status !== 'paused' || !ownsComputer(owner, threadId))
    throw Error('请回到原对话核对窗口。')
  if (before.recovery?.key !== key || restore !== (before.recovery?.stage === 'minimized'))
    throw Error('窗口状态已变化，请重新核对。')
  const { state } = await work(
    restore && key
      ? { op: 'restorePaused', grant, owner, threadId, recovery: key }
      : { op: 'resume', grant, owner, threadId, recovery: key },
  )
  if (
    !state ||
    state.grant !== grant ||
    grant !== active ||
    state.scope !== owner ||
    state.threadId !== threadId ||
    state.level !== before.level ||
    state.expiresAt !== before.expiresAt ||
    state.app !== before.app ||
    state.title !== before.title ||
    (state.status === 'active'
      ? restore || before.recovery?.stage === 'manual' || !!state.recovery
      : state.status !== 'paused' || !state.recovery?.key || state.recovery.key === key)
  ) {
    if (grant === active) stopComputer()
    throw Error('无法核对原窗口，请重新授权。')
  }
  if (state.status === 'active') revision++
  update(state)
}
export async function inspectWindow(offset = 0): Promise<Surface> {
  if (!active || get().status !== 'active') throw Error('请先选择并授权一个窗口。')
  const { surface } = await work({ op: 'inspect', grant: active, offset })
  if (!surface) throw Error('没有收到可用的窗口结构。')
  return surface
}

/** Called only when the local composer turns its own draft into a thread.
 * The native side also accepts this transition exactly once. */
export function bindComputer(owner: string, threadId: string) {
  if (!threadId || !active || get().status !== 'active') return false
  if (ownsComputer(owner, threadId)) return true
  if (!ownsComputer(owner)) return false
  const grant = active
  put({ threadId })
  binding = request({ op: 'bind', grant, threadId })
    .then(() => {
      if (get().threadId !== threadId && active === grant) stopComputer()
    })
    .catch(() => {
      if (active === grant) stopComputer()
    })
  return true
}
export function currentGrant(owner: string, threadId: string) {
  if (!threadId || !ownsComputer(owner, threadId) || get().status !== 'active') return
  return active
}
export async function toolRequest(
  command: Extract<Request, { op: 'prepare' | 'execute' }>,
  signal: AbortSignal,
) {
  const before = revision
  await binding
  signal.throwIfAborted()
  if (!active || active !== command.grant || before !== revision || get().status !== 'active')
    throw Error('当前对话的窗口授权已暂停或结束。')
  const result = await work(command)
  signal.throwIfAborted()
  if (
    command.op === 'execute' &&
    result.sent &&
    active === command.grant &&
    before === revision &&
    get().status === 'active'
  )
    put({ sent: result.sent, recent: result.recent })
  return result
}
export function discardTicket(grant: string, ticket: string) {
  if (active === grant) void request({ op: 'drop', grant, ticket }).catch(() => {})
}

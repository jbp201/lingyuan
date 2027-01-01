/** No native window handles, process identifiers or UIA objects cross into
 * the renderer. All ids are short-lived opaque references. */
export const windowChannel = 'lingyuan:window-session'
export const windowUpdates = 'lingyuan:window-status'
export const windowApproval = 'lingyuan:window-approval'
export const lifetime = 5 * 60_000
export const previewLifetime = 75_000
export const maxText = 800
export const actions = {
  invoke: '点击',
  set_value: '替换全部文字',
  toggle: '切换勾选',
  select: '选中',
  expand: '展开',
  collapse: '收起',
  scroll_up: '向上滚动',
  scroll_down: '向下滚动',
  scroll_left: '向左滚动',
  scroll_right: '向右滚动',
} as const
export type Operation = keyof typeof actions
export type Target = {
  id: string
  app: string
  title: string
  placement?: string
  minimized?: boolean
}
export type Control = {
  id: string
  kind: string
  name: string
  state: string
  actions: Operation[]
  x: number
  y: number
  width: number
  height: number
}
export type Surface = {
  width: number
  height: number
  controls: Control[]
  truncated: boolean
  next?: number | null
}
/** Geometry from the already approved observation, for the local review only. */
export type StepMap = {
  width: number
  height: number
  boxes: Pick<Control, 'x' | 'y' | 'width' | 'height'>[]
  selected: number
  x: number
  y: number
  step: number
  expiresAt?: number
}
export type Intent =
  | { action: 'observe'; offset: number; match?: string; interactiveOnly?: boolean }
  | { action: 'point'; x: number; y: number }
  | { action: Operation; control: string; text?: string }
export type Call = { runId: string; callId: string }
export type Request =
  | { op: 'windows'; owner: string; minimized?: boolean }
  | { op: 'restore'; owner: string; choice: string }
  | { op: 'grant'; owner: string; threadId?: string; choice: string }
  | { op: 'bind'; grant: string; threadId: string }
  | { op: 'inspect'; grant: string; offset?: number }
  | { op: 'resume' | 'pause'; grant: string }
  | { op: 'stop' }
  | ({ op: 'prepare'; grant: string; owner: string; threadId: string; intent: Intent } & Call)
  | ({ op: 'execute'; grant: string; ticket: string } & Call)
  | { op: 'drop'; grant: string; ticket: string }
export type Approval = { runId: string; callId: string }
export type Pulse = {
  status: 'active' | 'paused' | 'expired' | 'off'
  grant?: string
  scope?: string
  threadId?: string
  title?: string
  app?: string
  expiresAt?: number
  sent?: number
  reason?: string
}
export type Response = {
  windows?: Target[]
  state?: Pulse
  surface?: Surface
  map?: StepMap
  sent?: number
  ticket?: string
  summary?: string
  detail?: string
  text?: string
  warning?: string
}
export type ComputerBridge = {
  request: (command: Request) => Promise<Response>
  listen: (listener: (state: Pulse) => void) => () => void
}

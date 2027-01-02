import type { Choice, FormIntent, FormPreview, Progress } from './batch'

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
export type WindowLevel = 'view' | 'form' | 'full'
export type SignalKind = 'saved' | 'exported' | 'completed'
export type CheckOptions = {
  amount?: 'small' | 'page'
  checkStatus?: string
  expect?: SignalKind
}
export type ActionRecord = {
  /** Only the local, already approved action heading. No input text or new labels. */
  subject?: string
  step: number
  operation: Operation | 'point'
  small?: boolean
  verdict: 'changed' | 'unchanged' | 'unexpected' | 'unconfirmed' | 'sent'
  detail: string
}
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
  checked?: number
  x: number
  y: number
  step: number
  expiresAt?: number
}
export type Intent =
  | FormIntent
  | { action: 'observe'; offset: number; match?: string; interactiveOnly?: boolean }
  | ({ action: 'point'; x: number; y: number } & CheckOptions)
  | ({ action: Operation; control: string; text?: string } & CheckOptions)
export type Call = { runId: string; callId: string }
/** One local panel decision. Never a native id or a model action. */
export type WindowRecovery = { key: string } & (
  { stage: 'minimized' | 'manual' } | { stage: 'review'; placement: string }
)
export type Request =
  | { op: 'windows'; owner: string; minimized?: boolean }
  | { op: 'restore'; owner: string; choice: string }
  | { op: 'grant'; owner: string; threadId?: string; choice: string; level?: WindowLevel }
  | { op: 'restrict'; grant: string; level: WindowLevel }
  | { op: 'bind'; grant: string; threadId: string }
  | { op: 'inspect'; grant: string; offset?: number }
  | { op: 'pause'; grant: string }
  | { op: 'resume'; grant: string; owner: string; threadId?: string; recovery?: string }
  | { op: 'restorePaused'; grant: string; owner: string; threadId?: string; recovery: string }
  | { op: 'stop' }
  | ({ op: 'prepare'; grant: string; owner: string; threadId: string; intent: Intent } & Call)
  | ({ op: 'execute'; grant: string; ticket: string } & Call)
  | { op: 'drop'; grant: string; ticket: string }
export type Approval = Call & { selection?: Choice }
export type Pulse = {
  recovery?: WindowRecovery
  /** A transient local progress event. No labels, text or control ids. */
  progress?: Progress
  level?: WindowLevel
  recent?: ActionRecord[]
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
  form?: FormPreview
  ok?: boolean
  recent?: ActionRecord[]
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

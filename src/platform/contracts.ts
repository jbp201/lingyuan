import type { WorkspaceAction, WorkspaceReply, WorkspaceOutput } from '../code/contracts'
import type { ComputerBridge } from '../computer/contracts'
export type NativeRequest = {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
  stream?: boolean
  /** Dedicated MCP transport. No station cookies, account or model authentication. */
  mcp?: boolean
  pin?: string // LAN only, lower case SHA-256 hex of server certificate DER, required for paired access
  probe?: boolean // LAN only, no request body or headers, show the server pin for explicit confirmation
}
export type NativeReply = {
  status: number
  headers: Record<string, string>
  cookies?: string[]
  body: string | AsyncIterable<string>
  pin?: string
}
export type NearbyHost = { name: string; host: string; port: number; id?: string }
export type SharedFile = { name: string; bytes: Uint8Array; mime?: string; modified?: number }
/** Pixel coordinates in the upright bitmap seen by the local recognition engine. */
export interface LayoutToken {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  word: number
  confidence?: number
}
export type TextLayout = { width: number; height: number; tokens: LayoutToken[] }
export type SharePayload = {
  text?: string
  file?: SharedFile
  files?: SharedFile[]
  issue?: string
  selection?: boolean
  target?: string
}
export type RelayDuration = 0 | 15 | 30 | 60 | 120
export type RelaySession = { until: number }
export type RelaySource = { ticket: string; expires: number; cursor: string } & (
  { channel: 'account' } | { channel: 'lan'; host: string; port: number; pin: string }
)
export type RelayAcknowledgement = RelaySession & { channel: RelaySource['channel']; cursor: string }
export type NoticeTarget = {
  scope: string
  page: 'thread' | 'tasks' | 'link' | 'usage' | 'planner'
  thread?: string
  taskId?: string
}
export interface PlatformBridge {
  kind: 'android' | 'desktop' | 'browser'
  computer?: ComputerBridge
  readSecret(key: string): Promise<string | null>
  writeSecret(key: string, value: string | null): Promise<void>
  transport(request: NativeRequest, signal: AbortSignal): Promise<NativeReply>
  login(): Promise<{ refresh: string }>
  saveFile(name: string, mime: string, bytes: Uint8Array): Promise<void>
  openUrl(url: string): Promise<void>
  scanPairing?(): Promise<string>
  findHosts?(): Promise<NearbyHost[]>
  deviceName?(): Promise<string>
  installedBuild?(): Promise<{ version: string; code: number }>
  onBack?(callback: () => boolean): () => void
  shareFile?(name: string, mime: string, bytes: Uint8Array): Promise<void>
  onShared?(callback: (data: SharePayload) => void): () => void
  notify?(title: string, body: string, target?: NoticeTarget): Promise<void>
  onNotice?(callback: (target: NoticeTarget) => void): () => void
  onResume?(callback: () => void): () => void
  relaySession?(
    minutes: RelayDuration,
    sources?: RelaySource[],
    allChannelsWatched?: boolean,
  ): Promise<RelaySession>
  relayAck?(options: RelayAcknowledgement): Promise<void>
  relayStatus?(): Promise<RelaySession>
  onRelayTick?(callback: (state: RelaySession) => void): () => void
  notificationPermission?(): Promise<'granted' | 'prompt' | 'denied'>
  requestNotificationPermission?(): Promise<boolean>
  openNotificationSettings?(): Promise<void>
  recognizeText?(bytes: Uint8Array): Promise<string>
  recognizeLayout?(bytes: Uint8Array): Promise<TextLayout>
  dictate?(): Promise<string>
  capturePage?(): Promise<{ name: string; bytes: Uint8Array }>
  onShortcut?(
    callback: (action: 'compose' | 'photo' | 'scan' | 'link' | 'tasks' | 'note') => void,
  ): () => void
  requestWidgetPin?(): Promise<{ status: 'requested' | 'unsupported' }>
  quickTarget?(id?: string): Promise<{ status: 'enabled' | 'off' | 'unsupported' | 'limited' }>
  workspace?<A extends WorkspaceAction>(action: A): Promise<WorkspaceReply<A>>
  onWorkspaceOutput?(listener: (event: WorkspaceOutput) => void): () => void
}

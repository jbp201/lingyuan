import type { NativeRequest, NativeReply, NoticeTarget, SharePayload } from './contracts'
import type { HostAction, HostStatus } from '../shared/lan'
import type { DesktopRecording } from './recording'
import type { ComputerBridge } from '../computer/contracts'
import type { TerminalDock } from '../code/terminal/contracts'
import type { DownloadRequest, DownloadReceipt } from './verified-download'

export type NetworkStop = { stopped: 'cancelled' | 'timeout' | 'closed' }

export type NativeCalls = {
  'secret.read': [string, string | null]
  'secret.write': [{ key: string; value: string | null }, void]
  'session.login': [undefined, { refresh: string }]
  'net.open': [
    { id: string; options: NativeRequest },
    (Omit<NativeReply, 'body'> & { text?: string }) | NetworkStop,
  ]
  'net.read': [string, { done: boolean; text?: string } | NetworkStop]
  'net.abort': [string, void]
  'release.download': [DownloadRequest, DownloadReceipt | null]
  'release.cancel': [string, void]
  'release.show': [string, void]
  'file.deliver': [{ name: string; bytes: Uint8Array }, { name: string; receipt?: string } | null]
  'file.locate': [string, void]
  'file.save': [{ name: string; bytes: Uint8Array; exclusive?: boolean }, boolean]
  'external.open': [string, void]
  'host.command': [HostAction, HostStatus]
  'host.queued': [string, void]
  'host.profile': [string, void]
  'host.file': [{ deviceId: string; id: string }, string | undefined]
  'desktop.name': [undefined, string]
  'desktop.theme': ['light' | 'dark', void]
  'desktop.notify': [{ title: string; body: string; target?: NoticeTarget }, void]
  'desktop.tray': [{ enabled: boolean; pending: number; running: number }, boolean]
  'desktop.version': [undefined, string]
  'desktop.incoming': [undefined, SharePayload | undefined]
  'desktop.closeReady': [string, void]
  workspace: [unknown, unknown]
}
export type NativeTopic = keyof NativeCalls
export interface DesktopAPI {
  pageCheck?: import('../code/page-check/contract').PageCheckBridge
  recording?: DesktopRecording
  computer?: ComputerBridge
  terminal?: TerminalDock
  /** One-use native picker hint, available only during a trusted composer drop. */
  takeFolderDrop?: () => Promise<string>
  request<T extends NativeTopic>(topic: T, args: NativeCalls[T][0]): Promise<NativeCalls[T][1]>
  listen(
    topic: 'host.changed' | 'desktop.command' | 'workspace.event' | 'release.progress',
    callback: (value: unknown) => void,
  ): () => void
}
declare global {
  interface Window {
    lingyuan?: DesktopAPI
  }
}

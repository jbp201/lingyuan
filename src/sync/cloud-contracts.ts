import type { EngineOptions, LinkSession } from '../engine/contracts'

export interface CloudOptions extends Pick<EngineOptions, 'transport' | 'readSecret' | 'writeSecret'> {
  linkSession(signal?: AbortSignal): Promise<LinkSession>
}

export interface CloudProfile {
  userId: number
  name: string
  platform: 'desktop' | 'android'
}

export interface Device {
  id: string
  name: string
  platform: CloudProfile['platform']
  publicKey: string
  lastSeen: number
  linked: boolean
  linkId?: string
}

export interface CloudDevice extends Device {
  trusted: boolean
  keyChanged: boolean
  /** Both sides derive the same 16 hexadecimal digits from the sorted public keys. */
  code: string
  fingerprint: string
}

export interface Invite {
  id: string
  from: string
  to: string
  expires: number
}

export interface CloudMessage {
  id: string
  seq: number
  from: string
  linkId: string
  cipher: string
  at: number
}

export interface SyncResult {
  selfId: string
  devices: Device[]
  invites: Invite[]
  messages: CloudMessage[]
  cursor: number
  more: boolean
}

export interface CloudState {
  userId: number
  selfId: string
  devices: CloudDevice[]
  invites: Invite[]
  /** Last durably handled sequence. A refresh does not acknowledge messages. */
  cursor: number
  more: boolean
}

export interface Delivery {
  id: string
  from: string
  linkId: string
  at: number
  text: string
}

export interface SendOptions {
  expectedLinkId: string
  id?: string
  signal?: AbortSignal
}
export interface SendReceipt {
  id: string
  seq: number
}

export interface PollResult extends CloudState {
  /** Leave this and later messages unacknowledged until the foreground can process them. */
  held?: boolean
  delivered: number
  skipped: number
  rejected: { id: string; reason: 'link' | 'cipher' }[]
}

export type CloudCode =
  | 'offline'
  | 'cancelled'
  | 'identity'
  | 'storage'
  | 'response'
  | 'access'
  | 'request'
  | 'untrusted'
  | 'changed'
  | 'size'
  | 'expired'
  | 'busy'
export class CloudError extends Error {
  constructor(
    readonly code: CloudCode,
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'CloudError'
  }
  get retryable(): boolean {
    return (
      this.code === 'offline' || this.code === 'busy' || this.status === 429 || (this.status ?? 0) >= 500
    )
  }
}

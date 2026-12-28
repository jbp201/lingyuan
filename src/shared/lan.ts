export const LOCAL_PROTOCOL = 1
export const LAN_PORT = 45861
export const LAN_DISCOVERY = 'lingyuan'
export const MAX_TRANSFER = 16 * 1024 * 1024
export const MAX_TEXT = 196_608

export type HostIdentity = {
  protocol: number
  id: string
  name: string
  port: number
  pin: string
}
export type Invite = HostIdentity & {
  host: string
  code: string
  expires: number
}
export type MobileConnection = HostIdentity & {
  host: string
  key: string
  deviceId: string
  paired: number
}

export type PairRequest = {
  id: string
  name: string
  check: string
  address: string
  expires: number
}
export type Access = { autoStart: boolean; review: boolean }
export type Device = {
  id: string
  name: string
  paired: number
  lastSeen: number
  address: string
  access: Access
}
export type PacketKind =
  'text' | 'file' | 'task' | 'result' | 'progress' | 'review' | 'answer' | 'stop' | 'chat' | 'artifact'
export type TaskState = 'queued' | 'running' | 'review' | 'done' | 'stopped' | 'failed'
export interface Packet {
  id: string
  kind: PacketKind
  title: string
  text: string
  ref?: string
  state?: TaskState
  filename?: string
  mime?: string
  size?: number
  at: number
  from: 'phone' | 'desktop'
}
export type PacketBody = Omit<Packet, 'at' | 'from' | 'size'> & { base64?: string }
export type Envelope = Packet & { deviceId: string }
export type HostStatus = {
  active: boolean
  identity?: HostIdentity
  addresses: string[]
  devices: Device[]
  pending: PairRequest[]
  invite?: { code: string; expires: number }
  packets: Envelope[]
  warning?: string
}
export type HostAction =
  | { op: 'status' | 'start' | 'stop' | 'invite' | 'cancelInvite' }
  | { op: 'decide'; id: string; allow: boolean }
  | { op: 'revoke'; id: string }
  | { op: 'access'; id: string; access: Access }
  | { op: 'send'; id: string; packet: PacketBody }
  | { op: 'remove'; id: string; deviceId: string }

export type Channel = { name: string; access: Access; items: Packet[]; cursor?: string }

export function isLanAddress(raw: string) {
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(raw)) return false
  const parts = raw.split('.').map(Number)
  if (parts.some((n) => n > 255) || parts.join('.') !== raw) return false
  const [a, b] = parts
  return (
    a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254)
  )
}
export function pairingUri(invite: Invite) {
  const q = new URLSearchParams({
    v: String(invite.protocol),
    a: invite.host,
    p: String(invite.port),
    i: invite.id,
    f: invite.pin,
    c: invite.code,
    e: String(invite.expires),
    n: invite.name,
  })
  return 'lingyuan://pair?' + q.toString()
}
export function readInvite(value: string): Invite {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('请扫描灵元桌面端显示的配对二维码。')
  }
  const at = (k: string) => url.searchParams.get(k) || ''
  const host = at('a'),
    port = Number(at('p')),
    code = at('c'),
    pin = at('f'),
    id = at('i'),
    expires = Number(at('e'))
  if (
    url.protocol !== 'lingyuan:' ||
    url.host !== 'pair' ||
    Number(at('v')) !== LOCAL_PROTOCOL ||
    !isLanAddress(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !validPin(pin) ||
    !/^[0-9]{8}$/.test(code) ||
    !validId(id) ||
    !Number.isSafeInteger(expires)
  )
    throw new Error('配对二维码格式有误，请在电脑上重新生成。')
  if (expires < Date.now() - 60_000) throw new Error('配对码已过期，请刷新电脑上的二维码。')
  return { protocol: LOCAL_PROTOCOL, id, host, port, code, expires, pin, name: at('n').slice(0, 70) }
}
export function validPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin)
}
export function pinHint(pin: string) {
  return (
    pin
      .slice(0, 16)
      .toUpperCase()
      .match(/.{1,4}/g)
      ?.join(' ') || ''
  )
}
export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(id)
}
export function newId() {
  return globalThis.crypto.randomUUID()
}
export function formatBytes(n: number) {
  return n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : (n / 1048576).toFixed(1) + ' MB'
}
export function base64Encode(bytes: Uint8Array) {
  let parts = ''
  for (let i = 0; i < bytes.byteLength; i += 24576)
    parts += String.fromCharCode(...bytes.subarray(i, i + 24576))
  return btoa(parts)
}
export function base64Decode(str: string) {
  const data = atob(str)
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
  return bytes
}

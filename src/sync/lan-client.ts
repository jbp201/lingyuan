import { platform } from '../platform'
import {
  isLanAddress,
  LOCAL_PROTOCOL,
  validId,
  validPin,
  type Channel,
  type HostIdentity,
  type Invite,
  type MobileConnection,
  type PacketBody,
} from '../shared/lan'

export type LocalEndpoint = { host: string; port: number; pin?: string }
export interface PendingPair {
  check: string
  expires: number
}
export class PairError extends Error {
  constructor(
    message: string,
    public code = 0,
  ) {
    super(message)
  }
}
export function hostAddress(address: string): LocalEndpoint {
  const parts = address
    .trim()
    .replace(/^https:\/\//i, '')
    .replace(/\/$/, '')
    .split(':')
  const host = parts[0],
    port = Number(parts[1] || 45861)
  if (parts.length > 2 || !isLanAddress(host) || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new PairError('请填写电脑上显示的局域网地址和端口。')
  return { host, port }
}
type Method = 'GET' | 'POST' | 'DELETE'
async function request<T>(
  endpoint: LocalEndpoint,
  path: string,
  method: Method = 'GET',
  input?: unknown,
  auth?: string,
  signal?: AbortSignal,
) {
  const { host, port, pin } = endpoint
  const probe = !pin && path === '/v1/hello' && method === 'GET' && !input && !auth
  if (
    !isLanAddress(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (!probe && !validPin(pin))
  )
    throw new PairError('尚未核对设备身份')
  const ctl = new AbortController()
  const cancel = () => ctl.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, path.includes('files') || input ? 75_000 : 12000)
  try {
    const reply = await platform.transport(
      {
        url: 'https://' + host + ':' + port + path,
        probe,
        pin,
        method,
        headers: {
          ...(auth ? { Authorization: auth } : {}),
          ...(input ? { 'Content-Type': 'application/json' } : {}),
        },
        body: input ? JSON.stringify(input) : undefined,
      },
      ctl.signal,
    )
    if (typeof reply.body !== 'string') throw new PairError('无法读取设备回复')
    const data = JSON.parse(reply.body)
    if (reply.status !== 200) throw new PairError(String(data.error || '请检查设备连接'), reply.status)
    if (probe && (!validPin(reply.pin) || reply.pin !== data.pin)) throw new PairError('设备指纹无法核对')
    return data as T
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
export async function hello(target: LocalEndpoint, signal?: AbortSignal) {
  const remote = await request<HostIdentity & { pairing: boolean }>(
    target,
    '/v1/hello',
    'GET',
    undefined,
    undefined,
    signal,
  )
  if (
    remote.protocol !== LOCAL_PROTOCOL ||
    !validId(remote.id) ||
    !validPin(remote.pin) ||
    typeof remote.name !== 'string' ||
    (target.pin && target.pin !== remote.pin)
  )
    throw new PairError('电脑版本不兼容或身份不匹配')
  return { ...remote, host: target.host, port: target.port }
}
export async function pair(invite: Invite, pending: (value: PendingPair) => void, signal: AbortSignal) {
  const remote = await hello(invite, signal)
  if (!remote.pairing || remote.id !== invite.id) throw new PairError('配对码已失效，请在电脑端重新生成。')
  const info = await request<PendingPair & { id: string; ticket: string }>(
    invite,
    '/v1/pair',
    'POST',
    { code: invite.code, name: (await platform.deviceName?.()) || 'Android' },
    undefined,
    signal,
  )
  if (!validId(info.id) || !validId(info.ticket)) throw new PairError('电脑返回的配对信息不正确')
  pending({ check: info.check, expires: info.expires })
  const path = '/v1/pair/' + info.id
  const auth = 'Pair ' + info.ticket
  try {
    const until = Date.now() + 95_000
    while (Date.now() < until) {
      await new Promise<void>((done) => setTimeout(done, 1200))
      signal.throwIfAborted()
      const v = await request<{ state: string; key?: string; deviceId?: string }>(
        invite,
        path,
        'GET',
        undefined,
        auth,
        signal,
      )
      if (v.state === 'denied') throw new PairError('电脑端已拒绝配对')
      if (v.state === 'approved' && validId(v.key) && validId(v.deviceId)) {
        const item: MobileConnection = {
          id: invite.id,
          name: remote.name,
          port: invite.port,
          host: invite.host,
          pin: invite.pin,
          protocol: LOCAL_PROTOCOL,
          paired: Date.now(),
          deviceId: v.deviceId,
          key: v.key,
        }
        return item
      }
    }
    throw new PairError('等待确认超时，请重试。')
  } catch (e) {
    if (signal.aborted) void request(invite, path, 'DELETE', undefined, auth).catch(() => {})
    throw e
  }
}
const auth = (c: MobileConnection) => 'Bearer ' + c.deviceId + '.' + c.key
export const issueWatch = (c: MobileConnection, minutes: number, signal: AbortSignal) =>
  request<{ ticket: string; expires: number; cursor: string }>(
    c,
    '/v1/relay/watch',
    'POST',
    { minutes },
    auth(c),
    signal,
  )
export const readChannel = (c: MobileConnection, rev?: string, signal?: AbortSignal) =>
  request<Channel & { revision: string }>(
    c,
    '/v1/channel' + (rev ? '?revision=' + encodeURIComponent(rev) : ''),
    'GET',
    undefined,
    auth(c),
    signal,
  )
export const sendPacket = (c: MobileConnection, packet: PacketBody, signal?: AbortSignal) =>
  request<{ id: string; at: number }>(c, '/v1/inbox', 'POST', packet, auth(c), signal)
export const getFile = (c: MobileConnection, id: string, signal?: AbortSignal) =>
  request<{ base64: string }>(c, '/v1/files/' + encodeURIComponent(id), 'GET', undefined, auth(c), signal)
export const forgetPC = (c: MobileConnection, signal?: AbortSignal) =>
  request(c, '/v1/device', 'DELETE', undefined, auth(c), signal)

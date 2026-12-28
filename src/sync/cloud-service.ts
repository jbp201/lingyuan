import { check, EngineError, jsonRequest, object, str, type JsonObject } from '../engine/common'
import type { HttpRequest, LinkSession } from '../engine/contracts'
import { CloudError, type CloudOptions, type Device, type Invite, type SyncResult } from './cloud-contracts'
import { publicBytes, validId, validLink, type Identity } from './cloud-box'

const root = 'https://tonkenbyg.com/lingyuan/api/v1'
type Endpoint =
  '/devices' | '/pair' | '/answer' | '/forget' | '/send' | '/relay/watch' | `/sync?after=${number}`

function requestError(error: unknown): CloudError {
  if (error instanceof CloudError) return error
  if (error instanceof EngineError) {
    if (error.status === 401 || error.status === 403)
      return new CloudError('access', '设备身份或登录已失效，请重新连接。', error.status)
    if (error.code === 'network' || error.code === 'timeout')
      return new CloudError('offline', '连接中断，请检查网络后重试。', error.status)
    return new CloudError('request', error.message, error.status)
  }
  return new CloudError('offline', '设备通道暂不可用。')
}

export class DeviceService {
  #session?: LinkSession
  constructor(
    private readonly platform: CloudOptions,
    private readonly identity: Identity,
  ) {}

  async call(
    path: Endpoint,
    method: HttpRequest['method'],
    body: unknown,
    signal: AbortSignal,
  ): Promise<JsonObject> {
    const { id, deviceSecret, userId } = this.identity
    for (let attempt = 0; attempt < 2; attempt++) {
      check(signal)
      if (!this.#session || this.#session.expires <= Date.now() / 1000 + 20) {
        const auth = await this.platform.linkSession(signal).catch((error) => {
          throw requestError(error)
        })
        check(signal)
        if (auth.userId !== userId || !auth.token || auth.expires <= Date.now() / 1000) {
          throw new CloudError('identity', '登录账号已更改，请在当前账号重新连接设备。')
        }
        this.#session = auth
      }
      const { token } = this.#session
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          Authorization: 'Bearer ' + token,
          'X-Lingyuan-Device': id,
          'X-Lingyuan-Key': deviceSecret,
        }
        if (body !== undefined) headers['Content-Type'] = 'application/json'
        const { data } = await jsonRequest(
          this.platform.transport,
          {
            url: root + path,
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
          },
          signal,
          [deviceSecret, token],
        )
        if (
          data.success !== true ||
          !data.data ||
          typeof data.data !== 'object' ||
          Array.isArray(data.data)
        ) {
          throw new CloudError('response', '设备服务响应格式异常。')
        }
        check(signal)
        return object(data.data)
      } catch (error) {
        check(signal)
        if (error instanceof EngineError && error.status === 401) {
          this.#session = undefined
          if (attempt === 0) continue
        }
        throw requestError(error)
      }
    }
    throw new CloudError('access', '请重新登录并连接设备。', 401)
  }
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
function invalid(): never {
  throw new CloudError('response', '设备服务返回了不完整的同步记录。')
}
function list(value: unknown): JsonObject[] {
  if (!Array.isArray(value)) return invalid()
  return value.map(object)
}
export function readInvite(row: JsonObject): Invite {
  if (!validLink(row.id) || !validId(row.from) || !validId(row.to) || !positive(row.expires))
    return invalid()
  return { id: row.id, from: row.from, to: row.to, expires: row.expires }
}

export function syncResult(row: JsonObject, identity: Identity): SyncResult {
  if (row.selfId !== identity.id) throw new CloudError('identity', '返回的设备标识与本机不匹配。')
  if (row.cursor !== 0 && !positive(row.cursor)) return invalid()
  if (typeof row.more !== 'boolean') return invalid()
  const seen = new Set<string>()
  const devices = list(row.devices).map((device): Device => {
    if (
      !validId(device.id) ||
      seen.has(device.id) ||
      !['android', 'desktop'].includes(str(device.platform)) ||
      typeof device.linked !== 'boolean' ||
      (device.linked && device.id !== identity.id && !validLink(device.linkId)) ||
      (device.lastSeen !== 0 && !positive(device.lastSeen))
    )
      return invalid()
    seen.add(device.id)
    const publicKey = str(device.publicKey)
    publicBytes(publicKey)
    return {
      id: device.id,
      name: str(device.name),
      platform: device.platform === 'desktop' ? 'desktop' : 'android',
      publicKey,
      lastSeen: device.lastSeen,
      linked: device.linked,
      linkId: str(device.linkId) || undefined,
    }
  })
  if (devices.find((d) => d.id === identity.id)?.publicKey !== identity.publicKey) {
    throw new CloudError('identity', '服务端设备公钥与本机不一致，连接已拒绝。')
  }
  const invites = list(row.invites).map(readInvite)
  if (invites.some((item) => item.to !== identity.id && item.from !== identity.id)) return invalid()
  const messages = list(row.messages)
    .map((message) => {
      if (
        !positive(message.seq) ||
        !validId(message.id) ||
        !validId(message.from) ||
        !validLink(message.linkId) ||
        typeof message.cipher !== 'string' ||
        !positive(message.at)
      )
        return invalid()
      return {
        seq: message.seq,
        id: message.id,
        from: message.from,
        linkId: message.linkId,
        at: message.at,
        cipher: message.cipher,
      }
    })
    .sort((a, b) => a.seq - b.seq)
  if ((messages.at(-1)?.seq ?? 0) > row.cursor) return invalid()
  for (let i = 1; i < messages.length; i++) {
    const a = messages[i - 1],
      b = messages[i]
    if (
      a.seq === b.seq &&
      (a.id !== b.id || a.from !== b.from || a.linkId !== b.linkId || a.cipher !== b.cipher)
    )
      return invalid()
  }
  return { selfId: identity.id, devices, invites, messages, cursor: row.cursor, more: row.more }
}

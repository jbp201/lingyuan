import { check, interruptible, linkSignals } from '../engine/common'
import {
  CloudError,
  type CloudDevice,
  type CloudOptions,
  type CloudProfile,
  type CloudState,
  type Delivery,
  type Invite,
  type PollResult,
  type SendOptions,
  type SendReceipt,
  type SyncResult,
} from './cloud-contracts'
import {
  newIdentity,
  restoreIdentity,
  seal,
  serializeIdentity,
  shortCode,
  unseal,
  validId,
  validLink,
  verificationFingerprint,
  type Identity,
} from './cloud-box'
import { DeviceService, readInvite, syncResult } from './cloud-service'

export type * from './cloud-contracts'
export { CloudError } from './cloud-contracts'
export { MAX_MESSAGE_BYTES, verificationFingerprint } from './cloud-box'

interface Pin {
  id: string
  publicKey: string
  linkId: string
}
interface Ledger {
  cursor: number
  pins: Pin[]
}
interface Active {
  identity: Identity
  service: DeviceService
  ledger: Ledger
  state: CloudState
  lifetime: AbortController
  polling: boolean
}

const identitySlot = (userId: number) => `ly.cloud.${userId}.device`
const ledgerSlot = (value: Identity) => `ly.cloud.${value.userId}.${value.id}.links`

function storedLedger(raw: string | null): Ledger {
  if (!raw) return { cursor: 0, pins: [] }
  const ledger = JSON.parse(raw) as Ledger
  if (
    !Number.isSafeInteger(ledger.cursor) ||
    ledger.cursor < 0 ||
    !Array.isArray(ledger.pins) ||
    ledger.pins.some((p) => !validId(p.id) || !validLink(p.linkId) || typeof p.publicKey !== 'string')
  ) {
    throw new CloudError('storage', '设备配对记录无法读取。')
  }
  return ledger
}

function matchPin(device: CloudDevice, pin?: Pin): void {
  device.keyChanged = !!pin && pin.publicKey !== device.publicKey
  device.trusted = !!pin && device.linked && pin.linkId === device.linkId && !device.keyChanged
}

function paired(active: Active, id: string, linkId: string): Pin | undefined {
  const found = active.state.devices.find((item) => item.id === id)
  if (!found?.trusted || found.linkId !== linkId || id === active.identity.id) return undefined
  return active.ledger.pins.find(
    (p) => p.id === id && p.linkId === linkId && p.publicKey === found.publicKey,
  )
}

function peer(active: Active, id: string, expectedKey?: string): CloudDevice {
  const target = active.state.devices.find((item) => item.id === id && item.id !== active.identity.id)
  if (!target) throw new CloudError('untrusted', '找不到目标设备，请刷新。')
  if (expectedKey && target.publicKey !== expectedKey)
    throw new CloudError('changed', '对方公钥已更改，请重新核对校验码。')
  return target
}

async function storage<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof CloudError) throw error
    throw new CloudError('storage', '安全存储不可用，无法更新设备会话。')
  }
}

function acknowledged(value: Record<string, unknown>) {
  if (value.ok !== true) throw new CloudError('response', '设备服务没有确认本次操作。')
}

export class CloudClient {
  readonly #platform: CloudOptions
  #current?: Active
  #lifetime?: AbortController
  #tail: Promise<void> = Promise.resolve()

  constructor(platform: CloudOptions) {
    this.#platform = platform
  }
  get state(): CloudState | null {
    return this.#current ? structuredClone(this.#current.state) : null
  }

  #require(): Active {
    if (!this.#current) throw new CloudError('offline', '请先连接本机设备。')
    return this.#current
  }

  #serial<T>(operation: () => Promise<T>): Promise<T> {
    const job = this.#tail.then(operation)
    this.#tail = job.then(
      () => undefined,
      () => undefined,
    )
    return job
  }

  async #scope<T>(
    lifetime: AbortController,
    external: AbortSignal | undefined,
    job: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const action = new AbortController()
    const unlink = linkSignals(action, lifetime.signal, external)
    try {
      check(action.signal)
      return await interruptible(job(action.signal), action.signal)
    } catch (error) {
      if (action.signal.aborted) throw new CloudError('cancelled', '设备操作已取消。')
      throw error
    } finally {
      unlink()
    }
  }

  async #operate<T>(
    external: AbortSignal | undefined,
    job: (active: Active, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const active = this.#require()
    return this.#scope(active.lifetime, external, (signal) =>
      this.#serial(async () => {
        check(signal)
        return job(active, signal)
      }),
    )
  }

  disconnect(): void {
    this.#lifetime?.abort()
    this.#lifetime = undefined
    this.#current?.identity.secretKey.fill(0)
    this.#current = undefined
  }

  async #load(userId: number): Promise<{ identity: Identity; ledger: Ledger }> {
    return storage(async () => {
      const slot = identitySlot(userId)
      const raw = await this.#platform.readSecret(slot)
      const identity = raw ? restoreIdentity(raw, userId) : newIdentity(userId)
      if (!raw) await this.#platform.writeSecret(slot, serializeIdentity(identity))
      const ledger = storedLedger(await this.#platform.readSecret(ledgerSlot(identity)))
      return { identity, ledger }
    })
  }

  async #commit(active: Active, ledger: Ledger, signal: AbortSignal): Promise<void> {
    check(signal)
    await storage(() => this.#platform.writeSecret(ledgerSlot(active.identity), JSON.stringify(ledger)))
    active.ledger = ledger
    active.state.cursor = ledger.cursor
    for (const device of active.state.devices)
      matchPin(
        device,
        ledger.pins.find((pin) => pin.id === device.id),
      )
  }

  async #update(active: Active, page: SyncResult, signal: AbortSignal) {
    const devices = await Promise.all(
      page.devices.map(async (item) => {
        const fingerprint =
          item.id === active.identity.id
            ? ''
            : await verificationFingerprint(active.identity.publicKey, item.publicKey)
        const device = {
          ...item,
          trusted: false,
          keyChanged: false,
          code: shortCode(fingerprint),
          fingerprint,
        }
        matchPin(
          device,
          active.ledger.pins.find((pin) => pin.id === item.id),
        )
        return device
      }),
    )
    check(signal)
    active.state = {
      userId: active.identity.userId,
      selfId: page.selfId,
      devices,
      invites: page.invites,
      cursor: active.ledger.cursor,
      more: page.more,
    }
  }

  async connect(profile: CloudProfile, signal?: AbortSignal): Promise<CloudState> {
    const { userId, name, platform } = profile
    if (
      !Number.isSafeInteger(userId) ||
      userId < 1 ||
      !name.trim() ||
      !['android', 'desktop'].includes(platform)
    ) {
      throw new CloudError('identity', '请选择有效的登录账号和设备名称。')
    }
    this.disconnect()
    const lifetime = new AbortController()
    this.#lifetime = lifetime
    return this.#scope(lifetime, signal, (s) =>
      this.#serial(async () => {
        check(s)
        const { identity, ledger } = await this.#load(userId)
        check(s)
        const service = new DeviceService(this.#platform, identity)
        const active: Active = {
          identity,
          ledger,
          service,
          lifetime,
          polling: false,
          state: {
            userId,
            selfId: identity.id,
            devices: [],
            invites: [],
            cursor: ledger.cursor,
            more: false,
          },
        }
        const response = await service.call(
          '/devices',
          'POST',
          { name: name.trim(), platform, publicKey: identity.publicKey },
          s,
        )
        await this.#update(active, syncResult(response, identity), s)
        check(s)
        this.#current = active
        return structuredClone(active.state)
      }),
    )
  }

  async #pull(active: Active, signal: AbortSignal): Promise<SyncResult> {
    const response = await active.service.call(
      `/sync?after=${active.ledger.cursor}`,
      'GET',
      undefined,
      signal,
    )
    const page = syncResult(response, active.identity)
    if (page.more && page.cursor <= active.ledger.cursor)
      throw new CloudError('response', '服务端同步游标未推进。')
    await this.#update(active, page, signal)
    return page
  }

  watch(minutes: number, signal?: AbortSignal) {
    return this.#operate(signal, async (active, s) => {
      const value = await active.service.call('/relay/watch', 'POST', { minutes }, s)
      if (
        typeof value.ticket !== 'string' ||
        typeof value.cursor !== 'string' ||
        typeof value.expires !== 'number'
      )
        throw new CloudError('response', '未能启用原生提醒。')
      return {
        channel: 'account' as const,
        ticket: value.ticket,
        cursor: value.cursor,
        expires: value.expires,
      }
    })
  }
  refresh(signal?: AbortSignal): Promise<CloudState> {
    return this.#operate(signal, async (active, s) => {
      await this.#pull(active, s)
      return structuredClone(active.state)
    })
  }

  async #pin(active: Active, id: string, pin: Pin | undefined, signal: AbortSignal) {
    const pins = active.ledger.pins.filter((p) => p.id !== id)
    if (pin) pins.push(pin)
    await this.#commit(active, { ...active.ledger, pins }, signal)
  }

  async invite(to: string, signal?: AbortSignal, expectedPublicKey?: string): Promise<Invite> {
    const current = this.#require()
    const expected = expectedPublicKey ?? peer(current, to).publicKey
    return this.#operate(signal, async (active, s) => {
      const device = peer(active, to, expected)
      if (device.linked) throw new CloudError('changed', '设备已建立关联，请先解除旧配对。')
      const invite = readInvite(await active.service.call('/pair', 'POST', { to }, s))
      if (invite.from !== active.identity.id || invite.to !== to || invite.expires <= Date.now() / 1000) {
        throw new CloudError('response', '配对邀请与所选设备不符。')
      }
      await this.#pin(active, to, { id: to, publicKey: device.publicKey, linkId: invite.id }, s)
      active.state.invites = [...active.state.invites.filter((item) => item.id !== invite.id), invite]
      return { ...invite }
    })
  }

  async answer(
    id: string,
    allow: boolean,
    signal?: AbortSignal,
    expectedPublicKey?: string,
  ): Promise<void> {
    const current = this.#require()
    const shown = current.state.invites.find((item) => item.id === id && item.to === current.identity.id)
    if (!shown) throw new CloudError('expired', '邀请已失效，请刷新。')
    const expected = expectedPublicKey ?? peer(current, shown.from).publicKey
    return this.#operate(signal, async (active, s) => {
      const request = active.state.invites.find(
        (item) => item.id === id && item.to === active.identity.id && item.from === shown.from,
      )
      if (!request || request.expires <= Date.now() / 1000) throw new CloudError('expired', '邀请已过期。')
      const device = peer(active, request.from, expected)
      acknowledged(await active.service.call('/answer', 'POST', { id, allow }, s))
      if (allow)
        await this.#pin(active, device.id, { id: device.id, publicKey: device.publicKey, linkId: id }, s)
      active.state.invites = active.state.invites.filter((item) => item.id !== id)
    })
  }

  forget(id: string, signal?: AbortSignal): Promise<void> {
    return this.#operate(signal, async (active, s) => {
      if (!validId(id) || id === active.identity.id) throw new CloudError('identity', '此设备编号无效。')
      await this.#pin(active, id, undefined, s)
      acknowledged(await active.service.call('/forget', 'POST', { id }, s))
      active.state.invites = active.state.invites.filter((item) => item.from !== id && item.to !== id)
      const device = active.state.devices.find((d) => d.id === id)
      if (device) {
        device.linked = false
        delete device.linkId
      }
    })
  }

  async removeDevice(signal?: AbortSignal): Promise<void> {
    const current = this.#require()
    await this.#operate(signal, async (active, s) => {
      acknowledged(await active.service.call('/devices', 'DELETE', undefined, s))
      await storage(async () => {
        await this.#platform.writeSecret(ledgerSlot(active.identity), null)
        await this.#platform.writeSecret(identitySlot(active.identity.userId), null)
      })
    })
    if (current === this.#current) this.disconnect()
  }

  send(to: string, text: string, options: SendOptions): Promise<SendReceipt> {
    const { expectedLinkId, id = crypto.randomUUID(), signal } = options
    return this.#operate(signal, async (active, s) => {
      if (!validId(id)) throw new CloudError('request', '消息需要一个有效 UUID。')
      const target = paired(active, to, expectedLinkId)
      if (!target) throw new CloudError('untrusted', '配对已改变，未发送这条消息。')
      const cipher = seal(active.identity, target, id, text)
      const receipt = await active.service.call(
        '/send',
        'POST',
        { id, to, linkId: expectedLinkId, cipher },
        s,
      )
      if (
        receipt.id !== id ||
        typeof receipt.seq !== 'number' ||
        !Number.isSafeInteger(receipt.seq) ||
        receipt.seq < 1
      ) {
        throw new CloudError('response', '未取得这条消息的有效回执。')
      }
      return { id, seq: receipt.seq }
    })
  }

  async #ack(active: Active, seq: number, signal: AbortSignal): Promise<void> {
    await this.#serial(async () => {
      if (seq > active.ledger.cursor) await this.#commit(active, { ...active.ledger, cursor: seq }, signal)
    })
  }

  // Do not hold the state queue while delivering. A handler may send a reply before acknowledging.
  async poll(
    deliver: (message: Delivery) => Promise<void | false>,
    signal?: AbortSignal,
  ): Promise<PollResult> {
    const active = this.#require()
    if (active.polling) throw new CloudError('busy', '正在接收上一批消息。')
    active.polling = true
    try {
      return await this.#scope(active.lifetime, signal, async (s) => {
        const page = await this.#serial(() => this.#pull(active, s))
        let delivered = 0
        let skipped = 0
        const rejected: PollResult['rejected'] = []
        for (const message of page.messages) {
          check(s)
          if (message.seq <= active.ledger.cursor) {
            skipped++
            continue
          }
          const origin = paired(active, message.from, message.linkId)
          const text = origin ? unseal(active.identity, origin, message) : null
          if (text === null) {
            rejected.push({ id: message.id, reason: origin ? 'cipher' : 'link' })
            skipped++
          } else {
            const handled = await deliver({
              id: message.id,
              from: message.from,
              linkId: message.linkId,
              at: message.at,
              text,
            })
            if (handled === false) {
              return {
                ...structuredClone(active.state),
                more: false,
                held: true,
                delivered,
                skipped,
                rejected,
              }
            }
            delivered++
          }
          check(s)
          await this.#ack(active, message.seq, s)
        }
        if (page.cursor > active.ledger.cursor) await this.#ack(active, page.cursor, s)
        return { ...structuredClone(active.state), more: page.more, delivered, skipped, rejected }
      })
    } finally {
      active.polling = false
    }
  }
}

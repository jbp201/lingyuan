import { createServer, type Server } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  randomBytes,
  randomInt,
  randomUUID,
  X509Certificate,
  createHash,
  timingSafeEqual,
} from 'node:crypto'
import Bonjour from 'bonjour-service'
import {
  isLanAddress,
  LOCAL_PROTOCOL,
  LAN_PORT,
  LAN_DISCOVERY,
  MAX_TRANSFER,
  type HostAction,
  type HostStatus,
  type HostIdentity,
  type PairRequest,
} from '../../src/shared/lan'
import type { Secrets } from '../vault'
import { addresses, DeviceBook, getKeys } from './store'
import { Exchange, LinkFault, objectData } from './exchange'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const token = () => randomBytes(32).toString('base64url')
const code = (length: number) =>
  randomInt(10 ** length)
    .toString()
    .padStart(length, '0')
const same = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(hash(a), 'hex'), Buffer.from(hash(b), 'hex'))

type Decision = {
  state: 'pending' | 'denied' | 'approved'
  entry: PairRequest
  ticket: string
  deviceId?: string
  key?: string
}
function send(res: ServerResponse, value: unknown, status = 200) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
    Connection: 'close',
  })
  res.end(body)
}
async function body(req: IncomingMessage, max = 4096) {
  if (!req.headers['content-type']?.startsWith('application/json'))
    throw new LinkFault(415, '需要 JSON 格式')
  let n = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    n += chunk.length
    if (n > max) throw new LinkFault(413, '内容过大')
    chunks.push(chunk)
  }
  try {
    return objectData(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  } catch {
    throw new LinkFault(400, '无法读取消息内容')
  }
}
function listen(server: Server, port: number, host: string) {
  return new Promise<void>((resolve, reject) => {
    const onError = (e: Error) => {
      server.off('listening', ready)
      reject(e)
    }
    const ready = () => {
      server.off('error', onError)
      resolve()
    }
    server.once('listening', ready).once('error', onError).listen(port, host)
  })
}

export class LinkHost {
  private server?: Server
  private mdns?: Bonjour
  private identity?: HostIdentity
  private invite?: { code: string; expires: number; attempts: number }
  private requests = new Map<string, Decision>()
  private watches = new Map<string, { device: string; expires: number; pending?: boolean }>()
  private clearWatch(device: string) {
    for (const [key, watch] of this.watches) if (watch.device === device) this.watches.delete(key)
  }
  private book: DeviceBook
  private exchange = new Exchange()
  private boot?: Promise<void>
  private warning = ''
  private activeUploads = 0
  private revision = 0
  private run = randomUUID()
  constructor(
    private vault: Secrets,
    private emit: () => void,
    private localOnly = false,
  ) {
    this.book = new DeviceBook(vault)
  }
  private changed() {
    this.revision++
    this.emit()
  }
  private prune() {
    const now = Date.now()
    if (this.invite && this.invite.expires <= now) this.invite = undefined
    for (const [id, v] of this.requests) if (v.entry.expires <= now) this.requests.delete(id)
    for (const [key, v] of this.watches) if (v.expires <= now) this.watches.delete(key)
  }
  snapshot(): HostStatus {
    this.prune()
    return {
      active: !!this.server?.listening,
      identity: this.identity,
      addresses: this.localOnly ? ['10.0.2.2'] : addresses(),
      devices: this.book.all(),
      packets: this.exchange.list(),
      warning: this.warning || undefined,
      invite: this.invite ? { code: this.invite.code, expires: this.invite.expires } : undefined,
      pending: Array.from(this.requests.values())
        .filter((v) => v.state === 'pending')
        .map((v) => v.entry),
    }
  }
  readFile(deviceId: string, id: string) {
    return this.exchange.body(deviceId, id)
  }
  signalQueued(deviceId: string) {
    this.prune()
    if (!this.server?.listening || !this.book.get(deviceId)) return
    for (const watch of this.watches.values()) {
      if (watch.device !== deviceId || watch.pending) continue
      watch.pending = true
      this.exchange.signal(deviceId)
    }
  }
  async action(a: HostAction): Promise<HostStatus> {
    this.prune()
    if (a.op === 'status') return this.snapshot()
    if (a.op === 'start' || a.op === 'invite') {
      if (!this.server?.listening) {
        this.boot ??= this.start().finally(() => {
          this.boot = undefined
        })
        await this.boot
      }
      if (a.op === 'invite') this.invite = { code: code(8), expires: Date.now() + 180_000, attempts: 0 }
    } else if (a.op === 'cancelInvite') this.invite = undefined
    else if (a.op === 'stop') {
      await this.boot
      this.stop()
    } else if (a.op === 'decide') {
      const pair = this.requests.get(a.id)
      if (pair?.state !== 'pending') throw new Error('请求已过期')
      if (!a.allow) pair.state = 'denied'
      else {
        const key = token(),
          deviceId = randomUUID()
        await this.book.save({
          id: deviceId,
          name: pair.entry.name,
          paired: Date.now(),
          address: pair.entry.address,
          lastSeen: Date.now(),
          access: { autoStart: false, review: false },
          digest: hash(key),
        })
        pair.state = 'approved'
        pair.deviceId = deviceId
        pair.key = key
        pair.entry.expires = Date.now() + 75_000
      }
    } else if (a.op === 'revoke') await this.revoke(a.id)
    else if (a.op === 'access') {
      const device = this.book.get(a.id)
      if (!device) throw new Error('该设备已解除配对')
      await this.book.save({
        ...device,
        access: { autoStart: !!a.access.autoStart, review: !!a.access.review },
      })
    } else if (a.op === 'send') {
      if (!this.server?.listening || !this.book.get(a.id)) throw new Error('请先连接要接收内容的设备')
      this.exchange.send(a.id, a.packet, 'desktop')
    } else if (a.op === 'remove') this.exchange.remove(a.deviceId, a.id)
    this.changed()
    return this.snapshot()
  }
  private async revoke(id: string) {
    this.clearWatch(id)
    for (const [pairId, p] of this.requests) if (p.deviceId === id) this.requests.delete(pairId)
    await this.book.forget(id)
    this.exchange.remove(id)
  }
  private async start() {
    this.run = randomUUID()
    this.warning = ''
    const keys = await getKeys(this.vault)
    await this.book.load()
    const cert = new X509Certificate(keys.cert)
    const server = createServer(
      {
        key: keys.key,
        cert: keys.cert,
        minVersion: 'TLSv1.2',
        requestTimeout: 75_000,
        headersTimeout: 15_000,
        handshakeTimeout: 12_000,
        maxHeaderSize: 8192,
      },
      (req, res) => {
        void this.handle(req, res).catch((e: unknown) => {
          if (res.destroyed || res.headersSent) return
          send(
            res,
            { error: e instanceof LinkFault ? e.message : '设备服务暂时不可用' },
            e instanceof LinkFault ? e.status : 500,
          )
        })
      },
    )
    server.maxConnections = 24
    const bind = this.localOnly ? '127.0.0.1' : '0.0.0.0'
    try {
      await listen(server, LAN_PORT, bind)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e
      await listen(server, 0, bind)
    }
    this.server = server
    const address = server.address()
    if (typeof address !== 'object' || !address) throw new Error('无法开启本地设备连接')
    const port = address.port
    this.identity = {
      id: keys.id,
      name: keys.name,
      protocol: LOCAL_PROTOCOL,
      port,
      pin: cert.fingerprint256.replaceAll(':', '').toLowerCase(),
    }
    server.on('error', () => {
      this.warning = '局域网监听中断，请重新连接'
      this.stop()
      this.emit()
    })
    if (!this.localOnly) this.advertise(this.identity)
  }
  private advertise(identity: HostIdentity) {
    const announceFailure = () => {
      if (!this.server?.listening) return
      this.warning = '当前网络不支持自动发现，仍可用二维码或手动配对。'
      this.emit()
    }
    try {
      this.mdns = new Bonjour({}, announceFailure)
      this.mdns
        .publish({
          name: '灵元 ' + identity.name.slice(0, 36) + ' ' + identity.id.slice(0, 4),
          type: LAN_DISCOVERY,
          protocol: 'tcp',
          port: identity.port,
          txt: { id: identity.id, v: '1' },
          disableIPv6: true,
        })
        .on('error', announceFailure)
    } catch {
      announceFailure()
    }
  }
  stop() {
    const mdns = this.mdns
    this.mdns = undefined
    try {
      mdns?.unpublishAll(() => mdns.destroy())
    } catch {
      mdns?.destroy()
    }
    const s = this.server
    this.server = undefined
    s?.close()
    s?.closeAllConnections()
    this.invite = undefined
    this.identity = undefined
    this.requests.clear()
    this.watches.clear()
    this.exchange.reset()
  }
  private authorize(req: IncomingMessage) {
    const auth = req.headers.authorization || ''
    const match = /^Bearer ([a-zA-Z0-9_-]{8,96})\.([a-zA-Z0-9_-]{43})$/.exec(auth)
    const client = match && this.book.get(match[1])
    if (!client || !same(client.digest, hash(match![2])))
      throw new LinkFault(401, '该设备未配对或配对已解除')
    const now = Date.now(),
      notify = now - client.lastSeen > 20_000
    client.lastSeen = now
    client.address = req.socket.remoteAddress || ''
    if (notify) this.emit()
    return client
  }
  private async handle(req: IncomingMessage, res: ServerResponse) {
    const ip = req.socket.remoteAddress ?? ''
    if (!isLanAddress(ip) && ip !== '127.0.0.1') throw new LinkFault(403, '仅支持局域网')
    if (req.headers.origin || !this.server?.listening) throw new LinkFault(403, '请用灵元客户端连接')
    const url = new URL(req.url || '/', 'https://lingyuan.local')
    const path = url.pathname
    const method = req.method
    this.prune()
    if (path === '/v1/hello' && method === 'GET')
      return send(res, { ...this.identity, pairing: !!this.invite })
    if (path === '/v1/pair' && method === 'POST') {
      const data = await body(req)
      const invite = this.invite
      if (!invite || invite.expires < Date.now()) throw new LinkFault(410, '请在电脑上重新生成配对码')
      if (typeof data.code !== 'string' || !same(data.code, invite.code)) {
        if (++invite.attempts >= 6) {
          this.invite = undefined
          this.emit()
        }
        throw new LinkFault(403, '配对码不正确')
      }
      if (this.book.all().length >= 16)
        throw new LinkFault(409, '这台电脑的配对设备数量已达上限，请先解除旧设备')
      const name =
        String(data.name || 'Android')
          .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
          .slice(0, 50)
          .trim() || 'Android'
      const entry: PairRequest = {
        id: randomUUID(),
        name,
        check: code(4),
        address: ip,
        expires: Date.now() + 90_000,
      }
      const ticket = token()
      this.requests.set(entry.id, { entry, ticket, state: 'pending' })
      this.invite = undefined
      this.emit()
      return send(res, { id: entry.id, check: entry.check, expires: entry.expires, ticket })
    }
    if (path.startsWith('/v1/pair/') && (method === 'GET' || method === 'DELETE')) {
      const pairId = path.slice('/v1/pair/'.length)
      const pair = this.requests.get(pairId)
      if (!pair || !same(req.headers.authorization || '', 'Pair ' + pair.ticket))
        throw new LinkFault(404, '配对请求已过期')
      if (method === 'DELETE') {
        this.requests.delete(pairId)
        if (pair.deviceId) await this.revoke(pair.deviceId)
        this.emit()
        return send(res, { ok: true })
      }
      if (pair.state === 'denied') return send(res, { state: 'denied' })
      if (pair.state === 'approved')
        return send(res, { state: 'approved', deviceId: pair.deviceId, key: pair.key })
      return send(res, { state: 'pending' })
    }
    if (path === '/v1/relay/status' && (method === 'GET' || method === 'DELETE')) {
      const match = /^Relay ([a-zA-Z0-9_-]{43})$/.exec(req.headers.authorization || '')
      const key = match ? hash(match[1]) : ''
      const grant = this.watches.get(key)
      if (!grant || !this.book.get(grant.device)) throw new LinkFault(401, '限时提醒已停止')
      if (method === 'DELETE') {
        this.watches.delete(key)
        return send(res, { ok: true })
      }
      return send(res, { cursor: this.exchange.cursor(grant.device) })
    }
    const client = this.authorize(req)
    for (const [pid, entry] of this.requests) if (entry.deviceId === client.id) this.requests.delete(pid)
    if (path === '/v1/relay/watch' && method === 'POST') {
      const { minutes } = await body(req, 384)
      const current = this.authorize(req)
      if (typeof minutes !== 'number' || ![15, 30, 60, 120].includes(minutes))
        throw new LinkFault(400, '请选择接力时长')
      const ticket = token()
      const expires = Date.now() + minutes * 60000
      this.clearWatch(current.id)
      this.watches.set(hash(ticket), { device: current.id, expires })
      return send(res, { ticket, expires, cursor: this.exchange.cursor(current.id) })
    }
    if (path === '/v1/channel' && method === 'GET') {
      // Only an authenticated channel poll resumes message delivery. Status
      // tickets must never refresh presence, expose packets or confirm reads.
      for (const watch of this.watches.values()) if (watch.device === client.id) watch.pending = false
      const revision = this.run + '-' + this.revision
      const value = {
        revision,
        access: client.access,
        name: this.identity?.name,
        cursor: this.exchange.cursor(client.id),
      }
      return send(
        res,
        url.searchParams.get('revision') === revision
          ? value
          : { ...value, items: this.exchange.publicFor(client.id) },
      )
    }
    if (path === '/v1/inbox' && method === 'POST') {
      if (this.activeUploads >= 3) throw new LinkFault(429, '正在接收其他文件，请稍后重试')
      this.activeUploads++
      try {
        const data = await body(req, Math.ceil(MAX_TRANSFER / 3) * 4 + MAX_TEXT_BYTES)
        const current = this.authorize(req)
        if (data.kind === 'answer' && !current.access.review) throw new LinkFault(403, '本机未允许远程审核')
        const packet = this.exchange.send(current.id, data, 'phone')
        this.changed()
        return send(res, { id: packet.id, at: packet.at })
      } finally {
        this.activeUploads--
      }
    }
    if (path.startsWith('/v1/files/') && method === 'GET') {
      const value = this.exchange.body(client.id, path.slice('/v1/files/'.length))
      if (!value) throw new LinkFault(404, '文件已过期，请重新发送')
      return send(res, { base64: value })
    }
    if (path === '/v1/device' && method === 'DELETE') {
      await this.revoke(client.id)
      this.changed()
      return send(res, { ok: true })
    }
    throw new LinkFault(404, '未找到对应的设备服务')
  }
}
const MAX_TEXT_BYTES = 1024 * 1024

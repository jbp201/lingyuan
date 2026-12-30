import { controlSlot, pulseSlot, inviteMs, staleMs, readSlide } from '../../src/slide-remote/protocol'
import {
  MAX_TEXT,
  MAX_TRANSFER,
  validId,
  type Envelope,
  type Packet,
  type PacketBody,
} from '../../src/shared/lan'

const slideFrame = (p: Envelope) => p.kind === 'chat' && (p.ref === controlSlot || p.ref === pulseSlot)
const transferLimit = MAX_TRANSFER * 5
const mobileKinds = ['task', 'text', 'file', 'answer', 'stop', 'artifact', 'chat']
const desktopKinds = ['text', 'file', 'review', 'progress', 'result', 'artifact', 'chat']
const states = ['queued', 'running', 'done', 'review', 'stopped', 'failed']

export class LinkFault extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function objectData(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LinkFault(400, '需要提供对象')
  return value as Record<string, unknown>
}
function clip(value: unknown, max = 128) {
  return typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f]/g, ' ')
        .trim()
        .slice(0, max)
    : ''
}
export class Exchange {
  private packets: Envelope[] = []
  private blobs = new Map<string, string>()
  private cursors = new Map<string, number>()
  cursor(deviceId: string) {
    return String(this.cursors.get(deviceId) ?? 0)
  }
  signal(deviceId: string) {
    this.cursors.set(deviceId, (this.cursors.get(deviceId) ?? 0) + 1)
  }
  private used = 0
  private pruneSlides() {
    const now = Date.now()
    this.packets = this.packets.filter((p) => {
      if (!slideFrame(p) || now - p.at < staleMs) return true
      if (p.from !== 'desktop' || now - p.at >= inviteMs) return false
      try {
        return readSlide(JSON.parse(p.text)?.body)?.op === 'invite'
      } catch {
        return false
      }
    })
  }
  list() {
    this.pruneSlides()
    return this.packets.slice()
  }
  publicFor(id: string): Packet[] {
    this.pruneSlides()
    return this.packets.filter((v) => v.deviceId === id).map(({ deviceId: _, ...p }) => p)
  }
  body(deviceId: string, id: string) {
    return this.blobs.get(deviceId + '/' + id)
  }
  send(deviceId: string, value: unknown, side: 'desktop' | 'phone'): Envelope {
    const raw = objectData(value)
    const { id, kind, text, ref, base64, state } = raw as Partial<PacketBody>
    if (!validId(id) || !kind || !(side === 'phone' ? mobileKinds : desktopKinds).includes(kind))
      throw new LinkFault(400, '消息类型有误')
    const existing = this.packets.find((p) => p.id === id && p.deviceId === deviceId)
    if (existing) {
      if (existing.from !== side || existing.kind !== kind) throw new LinkFault(409, '消息编号已使用')
      return existing
    }
    if (
      typeof text !== 'string' ||
      text.length > MAX_TEXT ||
      (!text.trim() && kind !== 'file' && kind !== 'stop')
    ) {
      throw new LinkFault(400, '请填写内容，过长的文本可作为文件发送')
    }
    if (ref && !validId(ref)) throw new LinkFault(400, '引用不存在')
    if (kind === 'answer' || kind === 'stop') {
      const origin = this.packets.find((p) => p.id === ref && p.deviceId === deviceId)
      if (!origin || origin.kind !== (kind === 'answer' ? 'review' : 'task'))
        throw new LinkFault(404, '原任务已失效')
      if (kind === 'answer' && !['allow', 'deny'].includes(text)) throw new LinkFault(400, '无效的审核意见')
    }
    const packet: Envelope = {
      deviceId,
      id,
      kind,
      from: side,
      at: Date.now(),
      title: clip(raw.title),
      text: text.trim(),
    }
    if (ref) packet.ref = ref
    if (state && side === 'desktop' && states.includes(state)) packet.state = state
    if (kind === 'task') packet.state = 'queued'
    if (kind === 'file') {
      if (
        typeof base64 !== 'string' ||
        !base64 ||
        base64.length % 4 !== 0 ||
        base64.length > Math.ceil(MAX_TRANSFER / 3) * 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
      )
        throw new LinkFault(400, '文件不可用，可发送 16 MB 以内的单个文件')
      const size = Buffer.byteLength(base64, 'base64')
      if (size > MAX_TRANSFER) throw new LinkFault(413, '单个文件上限为 16 MB')
      if (size + this.used > transferLimit) throw new LinkFault(413, '请先在电脑上保存并清理已接收的文件')
      packet.filename = clip(raw.filename, 200).replace(/[\\\/:*?"<>|]/g, '_') || '灵元文件'
      packet.size = size
      packet.mime = clip(raw.mime) || 'application/octet-stream'
      this.blobs.set(deviceId + '/' + id, base64)
      this.used += size
    }
    const msgWeight = Buffer.byteLength(JSON.stringify(packet))
    if (msgWeight > 900 * 1024) {
      if (kind === 'file') this.dropBlob(packet)
      throw new LinkFault(413, '本条内容较长，请作为文件发送')
    }
    if ((kind === 'progress' || kind === 'chat') && ref)
      this.packets = this.packets.filter(
        (p) => p.deviceId !== deviceId || p.kind !== kind || p.from !== side || p.ref !== ref,
      )
    this.packets.push(packet)
    if (
      side === 'desktop' &&
      !slideFrame(packet) &&
      ['chat', 'review', 'progress', 'result', 'text', 'file'].includes(kind)
    )
      this.signal(deviceId)
    let total = 0
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const p = this.packets[i]
      total += p.text.length + p.title.length + 200
      if (i < this.packets.length - 200 || total > 2_000_000) {
        const removed = this.packets.splice(0, i + 1)
        for (const item of removed) this.dropBlob(item)
        break
      }
    }
    return packet
  }
  private dropBlob(p: Envelope) {
    if (p.size && this.blobs.delete(p.deviceId + '/' + p.id)) this.used -= p.size
  }
  remove(deviceId: string, id?: string) {
    if (!id) this.cursors.delete(deviceId)
    this.packets = this.packets.filter((p) => {
      if (p.deviceId !== deviceId || (id && p.id !== id)) return true
      this.dropBlob(p)
      return false
    })
  }
  reset() {
    this.packets = []
    this.cursors.clear()
    this.blobs.clear()
    this.used = 0
  }
}

export const limit = 180000
export type Request = {
  kind: 'request'
  ticket: string
  title: string
  note: string
  base: string
  issued: number
}
export type Reply = {
  kind: 'reply'
  ticket: string
  title: string
  note: string
  base: string
  issued: number
  revised: string
  comment: string
  returned: number
}
export type Packet = Request | Reply
function word(value: unknown, top: number) {
  if (typeof value !== 'string' || value.length > top) throw Error('返修单文字缺失或超出上限。')
  return value
}
function time(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > 8640000000000000)
    throw Error('返修单的时间无效。')
  return value
}
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('无法读取返修单。')
  return value as Record<string, unknown>
}
export function parsePacket(source: unknown): Packet {
  const raw = record(source)
  if (
    raw.format !== 'lingyuan.paper-review' ||
    raw.version !== 1 ||
    !['request', 'reply'].includes(String(raw.kind))
  )
    throw Error('请选择灵元导出的返修单或回稿。')
  const ticket = word(raw.ticket, 40)
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(ticket)) throw Error('找不到返修单的关联编号。')
  const part = {
    ticket,
    title: word(raw.title, 140).trim(),
    base: word(raw.base, limit),
    note: word(raw.note, 1200),
    issued: time(raw.issued),
  }
  if (!part.title || !part.base.trim()) throw Error('返修单标题或原文为空。')
  if (raw.kind === 'request') return { kind: 'request', ...part }
  const revised = word(raw.revised, limit)
  if (!revised.trim()) throw Error('回稿正文为空。可在说明中注明整段删除建议。')
  return { kind: 'reply', ...part, revised, comment: word(raw.comment, 1600), returned: time(raw.returned) }
}
export async function openPacket(file: File) {
  if (file.size > 2400000) throw Error('文件超过返修单大小上限。请选择原始返修文件。')
  let parsed
  try {
    parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
  } catch {
    throw Error('文件未能完整读取。请确认来自灵元的返修功能。')
  }
  return parsePacket(parsed)
}
export function packetFile(packet: Packet) {
  // Project paths, local IDs, author data, note anchors and neighboring text are device-only.
  const allowed = parsePacket({ format: 'lingyuan.paper-review', version: 1, ...packet })
  const text = JSON.stringify({ format: 'lingyuan.paper-review', version: 1, ...allowed })
  const name = allowed.title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, 52)
  return new File(
    [text],
    (allowed.kind === 'reply' ? '回稿-' : '返修-') +
      name +
      '-' +
      allowed.ticket.slice(0, 6) +
      '.lyproof.json',
    { type: 'application/json' },
  )
}
export function responseTo(request: Request, revised: string, comment: string): Reply {
  return { ...request, kind: 'reply', revised, comment, returned: Date.now() }
}
export function corresponds(a: Request, b: Packet) {
  return (
    a.ticket === b.ticket &&
    a.base === b.base &&
    a.issued === b.issued &&
    a.title === b.title &&
    a.note === b.note
  )
}

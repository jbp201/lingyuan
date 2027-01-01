import { Inflate } from 'fflate'

/** All displayed errors are fixed strings. Never expose a file name, JSON
 * excerpt, archive comment or the message of a decoder exception. */
export class ArchiveError extends Error {}
export type Sink = (data: Uint8Array) => void
export type Source = (consume: Sink) => Promise<void>
export const shardName = /^conversations(?:[-_](\d{1,6}))?\.json$/
export const sessionId = /^[A-Za-z0-9_-]{1,180}$/
const sessions = 'chat_sessions/'
export function sessionKey(name: string) {
  if (!name.startsWith(sessions) || !name.endsWith('.json')) return
  const key = name.slice(sessions.length, -5)
  if (sessionId.test(key)) return key
}

const MiB = 1024 * 1024
const maxJSON = 512 * MiB
const block = 64 * 1024
const read16 = (d: DataView, p: number) => d.getUint16(p, true)
const read32 = (d: DataView, p: number) => d.getUint32(p, true)
const read64 = (d: DataView, p: number) => {
  const n = Number(d.getBigUint64(p, true))
  if (!Number.isSafeInteger(n)) throw invalid()
  return n
}
const invalid = () => new ArchiveError('无法核对 ZIP 目录或内容。请重新选择未经加密的完整导出文件。')
const limit = () => new ArchiveError('本次对话 JSON 超过 512 MiB。请解压后分次选择较小的对话 JSON。')

async function range(file: File, offset: number, length: number) {
  if (offset < 0 || length < 0 || offset > file.size - length) throw invalid()
  const buf = await file.slice(offset, offset + length).arrayBuffer()
  if (buf.byteLength !== length) throw invalid()
  return new DataView(buf)
}

async function chunks(file: File, at: number, size: number, consume: Sink) {
  for (let i = 0; i < size; i += block) {
    const d = await range(file, at + i, Math.min(block, size - i))
    consume(new Uint8Array(d.buffer))
  }
}

export async function isZip(file: File) {
  return file.size >= 4 && read32(await range(file, 0, 4), 0) === 0x04034b50
}
export function plainJSON(file: File): Source {
  if (file.size > maxJSON) throw limit()
  return (consume) => chunks(file, 0, file.size, consume)
}

// Only fetch the tail, central directory and selected local entries. In
// particular a large media member must not turn into an ArrayBuffer.
async function directory(file: File) {
  let end = file.size - 22
  let record = await range(file, end, 22)
  if (read32(record, 0) !== 0x06054b50 || read16(record, 20) !== 0) {
    const length = Math.min(file.size, 65535 + 22)
    const tail = await range(file, file.size - length, length)
    let p = length - 22
    while (p >= 0 && (read32(tail, p) !== 0x06054b50 || p + 22 + read16(tail, p + 20) !== length)) p--
    if (p < 0) throw invalid()
    end = file.size - length + p
    record = new DataView(tail.buffer, p, 22)
  }
  if (read32(record, 4) !== 0 || read16(record, 8) !== read16(record, 10)) throw invalid()
  let count = read16(record, 10),
    size = read32(record, 12),
    offset = read32(record, 16)
  if (size === 0xffffffff || offset === 0xffffffff || offset + size !== end) {
    // Single-disk ZIP64. A directory beyond a 4 GiB attachment can still
    // point to tiny JSON members.
    const locator = await range(file, end - 20, 20)
    if (read32(locator, 0) !== 0x07064b50 || read32(locator, 4) !== 0 || read32(locator, 16) !== 1)
      throw invalid()
    const location = read64(locator, 8)
    const ext = await range(file, location, 56)
    if (
      read32(ext, 0) !== 0x06064b50 ||
      read64(ext, 4) < 44 ||
      location + 12 + read64(ext, 4) !== end - 20 ||
      read32(ext, 16) !== 0 ||
      read32(ext, 20) !== 0 ||
      read64(ext, 24) !== read64(ext, 32)
    )
      throw invalid()
    count = read64(ext, 32)
    size = read64(ext, 40)
    offset = read64(ext, 48)
    end = location
  }
  if (offset + size !== end || count * 46 > size) throw invalid()
  if (count > 100_000 || size > 16 * MiB)
    throw new ArchiveError('ZIP 的文件目录过大。请解压后只选择对话 JSON。')
  return { count, offset, table: await range(file, offset, size) }
}

type Entry = {
  name: string
  size: number
  packed: number
  offset: number
  flags: number
  method: number
  crc: number
  attrs: number
}

function sizes(d: DataView, p: number, from: number, end: number) {
  let size = read32(d, p + 24),
    packed = read32(d, p + 20),
    offset = read32(d, p + 42)
  if ([size, packed, offset].includes(0xffffffff)) {
    for (let pos = from; pos + 4 <= end;) {
      const tag = read16(d, pos),
        next = pos + 4 + read16(d, pos + 2)
      if (next > end) throw invalid()
      if (tag === 1) {
        let i = pos + 4
        const take = () => {
          if (i + 8 > next) throw invalid()
          i += 8
          return read64(d, i - 8)
        }
        if (size === 0xffffffff) size = take()
        if (packed === 0xffffffff) packed = take()
        if (offset === 0xffffffff) offset = take()
        return { size, packed, offset }
      }
      pos = next
    }
    throw invalid()
  }
  return { size, packed, offset }
}

const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let n = 0; n < 8; n++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})

async function unpack(file: File, item: Entry, end: number, consume: Sink) {
  const { offset, method, flags, size, packed, crc } = item
  if (
    (flags & ~0x080e) !== 0 ||
    (method !== 0 && method !== 8) ||
    (method === 0 && size !== packed) ||
    item.attrs >>> 28 === 10 ||
    offset + 30 + item.name.length > end
  )
    throw invalid()
  const local = await range(file, offset, 30 + item.name.length)
  const localFlags = read16(local, 6),
    length = read16(local, 26)
  const start = offset + 30 + length + read16(local, 28)
  if (
    read32(local, 0) !== 0x04034b50 ||
    read16(local, 8) !== method ||
    length !== item.name.length ||
    start > end - packed ||
    (localFlags !== flags && localFlags !== (flags | 8))
  )
    throw invalid()
  for (let i = 0; i < length; i++) if (local.getUint8(30 + i) !== item.name.charCodeAt(i)) throw invalid()
  if (localFlags & 8) {
    // A streaming writer (including fflate.Zip) can mark the descriptor
    // only in the local header. Require its own CRC and both sizes as well.
    const available = end - start - packed
    if (available < 12) throw invalid()
    const desc = await range(file, start + packed, Math.min(24, available))
    const matches = (p: number) =>
      desc.byteLength >= p + 12 &&
      read32(desc, p) === crc &&
      ((read32(desc, p + 4) === packed && read32(desc, p + 8) === size) ||
        (desc.byteLength >= p + 20 && read64(desc, p + 4) === packed && read64(desc, p + 12) === size))
    if (!(read32(desc, 0) === 0x08074b50 && matches(4)) && !matches(0)) throw invalid()
  } else if (
    read32(local, 14) !== crc ||
    ![size, 0xffffffff].includes(read32(local, 22)) ||
    ![packed, 0xffffffff].includes(read32(local, 18))
  )
    throw invalid()
  let received = 0,
    check = 0xffffffff
  const emit: Sink = (bytes) => {
    received += bytes.length
    if (received > size) throw invalid()
    for (let i = 0; i < bytes.length; i++) check = (check >>> 8) ^ table[(check ^ bytes[i]) & 255]
    consume(bytes)
  }
  if (method === 0) await chunks(file, start, packed, emit)
  else {
    // Keep even a high-ratio deflate stream bounded before checking the
    // actual output length. No allocation uses the claimed expanded size.
    const stream = new Inflate(emit)
    await chunks(file, start, packed, (bytes) => {
      for (let i = 0; i < bytes.length; i += 2048) stream.push(bytes.subarray(i, i + 2048), false)
    })
    stream.push(new Uint8Array(0), true)
  }
  if (received !== size || (check ^ 0xffffffff) >>> 0 !== crc) throw invalid()
}

function candidate(name: string) {
  if (name === 'manifest.json' || name === 'chat_session_index.json' || shardName.test(name)) return true
  return sessionKey(name) !== undefined
}

export async function chatFiles(file: File) {
  const { count, table: d, offset } = await directory(file)
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const members = new Map<string, Entry>()
  const offsets = new Float64Array(count + 1)
  offsets[count] = offset
  let pointer = 0
  let root: string | undefined
  for (let index = 0; index < count; index++) {
    const p = pointer
    if (p + 46 > d.byteLength || read32(d, p) !== 0x02014b50 || read16(d, p + 34) !== 0) throw invalid()
    const length = read16(d, p + 28),
      begin = p + 46 + length,
      end = begin + read16(d, p + 30)
    pointer = end + read16(d, p + 32)
    if (pointer > d.byteLength) throw invalid()
    const fields = sizes(d, p, begin, end)
    if (fields.offset >= offset) throw invalid()
    offsets[index] = fields.offset
    if (!length || length > 320) continue
    const name = decoder.decode(new Uint8Array(d.buffer, p + 46, length))
    // Only canonical export paths (or a named export folder). Never use
    // filenames pulled out of an attachment or a user-supplied JSON path.
    const prefix = /^(?:chatgpt[_ -]export|deepseek[_-]data)[\w .-]{0,80}\//i.exec(name)?.[0] ?? ''
    const path = name.slice(prefix.length)
    if (!candidate(path)) continue
    if ((root !== undefined && prefix !== root) || members.has(path))
      throw new ArchiveError('ZIP 内有同名记录或多个导出目录。请选择一份原始导出。')
    root = prefix
    members.set(path, {
      name,
      ...fields,
      flags: read16(d, p + 8),
      method: read16(d, p + 10),
      crc: read32(d, p + 16),
      attrs: read32(d, p + 38),
    })
  }
  if (pointer !== d.byteLength) throw invalid()
  offsets.sort()
  // Limit each selected member to the next local header even if the
  // enclosing archive advertises an inconsistent compressed length.
  const bounds = new Map<number, number>()
  for (const item of members.values()) bounds.set(item.offset, 0)
  for (let i = 0; i < count; i++) {
    if (offsets[i] === offsets[i + 1]) throw invalid()
    if (bounds.has(offsets[i])) bounds.set(offsets[i], offsets[i + 1])
  }
  let remaining = maxJSON
  const selected = new Map<string, Source>()
  for (const [path, item] of members)
    selected.set(path, async (consume) => {
      const cost = Math.max(item.size, item.packed)
      if (cost > remaining) throw limit()
      remaining -= cost
      await unpack(file, item, bounds.get(item.offset)!, consume)
    })
  return selected
}

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { object, type JSONMap } from './json'
import { texts, visible, type VisibleMessage } from './messages'
import { sessionId } from './zip'

export type ImportedChat = {
  source: 'deepseek' | 'chatgpt'
  key: string
  title: string
  created: number
  updated: number
  messages: VisibleMessage[]
  omitted: number
}
type Node = { parent: string | null; message: JSONMap | undefined }
type IndexRow = { id: string; created: number; updated: number }

function time(value: unknown) {
  let n = 0
  if (typeof value === 'string' && /^\d{9,13}(?:\.\d{1,9})?$/.test(value)) value = Number(value)
  if (typeof value === 'number') n = Math.round(value < 100_000_000_000 ? value * 1000 : value)
  else if (
    typeof value === 'string' &&
    value.length <= 48 &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  )
    n = Date.parse(value.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isSafeInteger(n) && n > 0 && n <= 253_402_300_799_999 ? n : 0
}

export function indexRow(raw: unknown): IndexRow | undefined {
  const item = object(raw)
  if (item && typeof item.id === 'string' && sessionId.test(item.id))
    return {
      id: item.id,
      created: time(item.inserted_at),
      updated: time(item.updated_at),
    }
}
function invalid(): never {
  throw Error('所选消息链不完整。')
}
function label(id: unknown): string {
  if (typeof id === 'string' && id.length <= 512 && id.trim()) return id
  if (typeof id === 'number' && Number.isSafeInteger(id) && id >= 0) return String(id)
  return invalid()
}

function keyOf(source: ImportedChat['source'], id: unknown, messages: VisibleMessage[]) {
  const hash = sha256.create()
  const encoder = new TextEncoder()
  const add = (value: unknown) => hash.update(encoder.encode(JSON.stringify(value)))
  if (id != null && id !== '') add([source, 'id', label(id)])
  else {
    add([source, 'text'])
    for (const m of messages) add([m.role, m.text, m.at])
  }
  return bytesToHex(hash.digest())
}

// Only follow the chosen node's parent links. A sibling branch, tool result
// or image must never be used as a substitute for a missing message.
function select(raw: JSONMap, index: IndexRow | undefined, loss: { omitted: number; truncated: boolean }) {
  const nodes = new Map<string, Node>()
  const messages = raw.messages
  const v3 = Array.isArray(messages)
  let tip: string | undefined
  let legacy = false
  let newest = -1
  if (v3) {
    if (typeof raw.id !== 'string' || !sessionId.test(raw.id) || (index && index.id !== raw.id)) invalid()
    if (messages.length > 30_000) invalid()
    for (const msg of messages) {
      const m = object(msg)
      if (!m || typeof m.id !== 'number' || (m.parent_id !== null && typeof m.parent_id !== 'number'))
        invalid()
      const id = label(m.id)
      if (nodes.has(id)) invalid()
      newest = Math.max(newest, m.id)
      nodes.set(id, { parent: m.parent_id === null ? null : label(m.parent_id), message: m })
    }
    if (raw.current_message_id != null) {
      tip = label(raw.current_message_id)
      if (!nodes.has(tip)) {
        tip = undefined
        loss.truncated = true
      }
    }
    // DeepSeek v3 defines greatest id as the fallback for absent or
    // unavailable current_message_id. Array order is not a chronology.
    tip ??= String(newest)
  } else {
    const mapping = object(raw.mapping)
    if (!mapping || index) invalid()
    const parents = new Set<string>()
    let hasAuthor = false
    for (const [id, value] of Object.entries(mapping)) {
      const n = object(value)
      if (!n || nodes.size >= 30_000 || (n.id != null && label(n.id) !== id)) invalid()
      const parent = n.parent == null ? null : label(n.parent)
      const message = object(n.message)
      if (parent !== null) parents.add(parent)
      if (message) {
        if (object(message.author)) hasAuthor = true
        if (Array.isArray(message.fragments)) legacy = true
        if (/^\d{1,15}$/.test(id)) newest = Math.max(newest, Number(id))
      }
      nodes.set(label(id), { parent, message })
    }
    if (hasAuthor) legacy = false
    if (!hasAuthor && !legacy) invalid()
    const active = raw.current_node ?? (legacy ? raw.current_message_id : null)
    if (active != null) tip = label(active)
    else {
      const leaves = Array.from(nodes.keys()).filter((id) => !parents.has(id))
      if (leaves.length === 1) tip = leaves[0]
      else if (legacy && newest >= 0 && leaves.includes(String(newest))) {
        tip = String(newest)
        loss.truncated = true
      } else invalid()
    }
  }
  const chain: JSONMap[] = []
  const seen = new Set<string>()
  let at: string | null = tip
  while (at !== null) {
    const node = nodes.get(at)
    if (!node || seen.has(at)) invalid()
    seen.add(at)
    if (node.message) chain.push(node.message)
    at = node.parent
  }
  for (const [id, n] of nodes) if (n.message && !seen.has(id)) loss.omitted++
  const format = v3 ? 'v3' : legacy ? 'legacy' : 'chatgpt'
  return { chain: chain.reverse(), format } as const
}

export function conversation(raw: unknown, index?: IndexRow) {
  const data = object(raw)
  if (!data) invalid()
  const loss = { omitted: 0, truncated: false }
  const { chain, format } = select(data, index, loss)
  const source: ImportedChat['source'] = format === 'chatgpt' ? 'chatgpt' : 'deepseek'
  const messages = texts(chain, format, loss, (m) =>
    time(source === 'chatgpt' ? m.create_time : m.inserted_at),
  )
  if (!messages.length) return { ...loss, chat: undefined }
  let title =
    typeof data.title === 'string' ? visible(data.title, loss, 8192).replace(/\s+/gu, ' ').trim() : ''
  if (title.length > 240) {
    title = title.slice(0, 239).replace(/[\ud800-\udbff]$/u, '') + '…'
    loss.omitted++
    loss.truncated = true
  }
  const created =
    (source === 'chatgpt' ? time(data.create_time) : time(data.inserted_at)) ||
    index?.created ||
    messages.find((m) => m.at)?.at ||
    0
  let updated = Math.max(
    created,
    source === 'chatgpt' ? time(data.update_time) : index?.updated || time(data.updated_at),
  )
  let previous = created
  for (const message of messages) {
    if (!message.at) message.at = previous
    previous = message.at
    updated = Math.max(updated, previous)
  }
  const id = source === 'chatgpt' ? (data.conversation_id ?? data.id) : data.id
  const chat: ImportedChat = {
    source,
    key: keyOf(source, id, messages),
    title: title || '未命名对话',
    created,
    updated,
    messages,
    omitted: loss.omitted,
  }
  return { ...loss, chat }
}

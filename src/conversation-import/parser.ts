import { conversation, indexRow, type ImportedChat } from './conversation'
import { object, records, single } from './json'
import { ArchiveError, chatFiles, isZip, plainJSON, sessionKey, shardName, type Source } from './zip'

export type { ImportedChat } from './conversation'
export type ArchiveResult = {
  rows: ImportedChat[]
  /** Whole records skipped, including duplicates and unreadable shards. */
  skipped: number
  /** Excluded messages, branches, fragments and protected text. */
  omitted: number
  /** A limit, incomplete answer or broken input affected the result. */
  truncated: boolean
}

const maxRows = 1000,
  maxMessages = 30_000,
  maxChars = 6_000_000
const size = (chat: ImportedChat) => chat.messages.reduce((n, m) => n + m.text.length, chat.title.length)
type Indexed = NonNullable<ReturnType<typeof indexRow>>

class Batch {
  rows = new Map<string, ImportedChat>()
  skipped = 0
  omitted = 0
  truncated = false
  messages = 0
  chars = 0

  get full() {
    return this.rows.size >= maxRows || this.messages >= maxMessages || this.chars >= maxChars
  }
  missing(count = 1) {
    this.skipped += count
    this.truncated = true
  }
  add(value: unknown, index?: Indexed) {
    let parsed: ReturnType<typeof conversation>
    try {
      parsed = conversation(value, index)
    } catch {
      this.missing()
      return
    }
    const { chat } = parsed
    if (!chat) {
      this.skipped++
      this.omitted += parsed.omitted
      this.truncated ||= parsed.truncated
      return
    }
    const existing = this.rows.get(chat.key)
    if (
      existing &&
      (existing.updated > chat.updated ||
        (existing.updated === chat.updated && existing.messages.length >= chat.messages.length))
    ) {
      this.skipped++
      return
    }
    const chars = this.chars + size(chat) - (existing ? size(existing) : 0)
    const messages = this.messages + chat.messages.length - (existing?.messages.length ?? 0)
    if ((!existing && this.rows.size >= maxRows) || messages > maxMessages || chars > maxChars) {
      this.missing()
      return
    }
    if (existing) this.skipped++
    this.rows.set(chat.key, chat)
    this.chars = chars
    this.messages = messages
    this.omitted += parsed.omitted - (existing?.omitted ?? 0)
    this.truncated ||= parsed.truncated
  }
  async load(source: Source) {
    await records(
      source,
      (value, standalone) => {
        if (this.full) {
          this.missing()
          return
        }
        const wrapped = standalone ? object(value)?.conversations : undefined
        if (Array.isArray(wrapped))
          for (const row of wrapped) {
            if (this.full) this.missing()
            else this.add(row)
          }
        else this.add(value)
      },
      () => this.full,
    )
  }
  result(): ArchiveResult {
    const rows = Array.from(this.rows.values()).sort((a, b) => b.updated - a.updated)
    const { skipped, omitted, truncated } = this
    return { rows, skipped, omitted, truncated }
  }
}

async function deepseek(files: Map<string, Source>) {
  const meta = files.get('manifest.json'),
    index = files.get('chat_session_index.json')
  if (!meta || !index) throw new ArchiveError('缺少 DeepSeek 导出清单或会话索引。请重新选择完整 ZIP。')
  if ((await single(meta)).export_format_version !== 3)
    throw new ArchiveError('当前仅支持第 3 版 DeepSeek 分会话 ZIP。也可选择旧版 conversations.json。')
  const batch = new Batch()
  const entries = new Map<string, Indexed>()
  await records(index, (value, standalone) => {
    if (standalone) throw new ArchiveError('DeepSeek 会话索引格式不正确。请重新导出后再试。')
    const item = indexRow(value)
    if (!item) {
      batch.missing()
      return
    }
    if (entries.has(item.id)) {
      batch.skipped++
      return
    }
    entries.set(item.id, item)
  })
  const ordered = Array.from(entries.values()).sort(
    (a, b) => b.updated - a.updated || b.created - a.created,
  )
  for (const [i, item] of ordered.entries()) {
    if (batch.full || i >= 3000) {
      batch.missing(ordered.length - i)
      break
    }
    const source = files.get('chat_sessions/' + item.id + '.json')
    if (!source) {
      batch.missing()
      continue
    }
    // No session is trusted until its local header, size, CRC and identity
    // have been checked. Files not listed by the index are never opened.
    try {
      batch.add(await single(source), item)
    } catch {
      batch.missing()
    }
  }
  for (const name of files.keys()) {
    const key = sessionKey(name)
    if (key && !entries.has(key)) batch.missing()
  }
  return batch
}

async function fromZip(file: File) {
  const files = await chatFiles(file)
  const parts = Array.from(files.keys()).filter((name) => shardName.test(name))
  const v3 =
    files.has('chat_session_index.json') ||
    Array.from(files.keys()).some((n) => n.startsWith('chat_sessions/'))
  if (v3) {
    if (parts.length) throw new ArchiveError('ZIP 中包含多份不同格式的导出。请分别选择原始导出文件。')
    return deepseek(files)
  }
  if (!parts.length)
    throw new ArchiveError('ZIP 里没有找到对话记录。请选择原始导出 ZIP 或其中的 conversations JSON。')
  const ordinal = (name: string) => Number(shardName.exec(name)?.[1] ?? -1)
  parts.sort((a, b) => ordinal(a) - ordinal(b))
  let batch = new Batch()
  let previous = -1
  for (const [i, name] of parts.entries()) {
    if (i >= 2048 || batch.full) {
      batch.missing(parts.length - i)
      break
    }
    const n = ordinal(name)
    // Treat a first 001 like a first 000. A gap inside the sequence is
    // observable, while neither a single file nor its name proves a total.
    if (previous >= 0 && n > previous + 1) batch.missing(n - previous - 1)
    previous = n
    // Commit an individual shard only once its stream has passed validation.
    // A bad checksum cannot leave a prefix of that file in the result.
    const pending = Object.assign(new Batch(), batch, { rows: new Map(batch.rows) })
    try {
      await pending.load(files.get(name)!)
      batch = pending
    } catch (error) {
      if (parts.length === 1) throw error
      batch.missing()
    }
  }
  return batch
}

/** Pure local import, suitable for a disposable module Worker. No attachment
 * extraction, dynamic code, persistence, requests or other side effects. */
export async function parseArchive(file: File): Promise<ArchiveResult> {
  try {
    if (!file || !Number.isSafeInteger(file.size) || file.size <= 0)
      throw new ArchiveError('文件为空，请选择对话 JSON 或 ZIP。')
    if (await isZip(file)) return (await fromZip(file)).result()
    const batch = new Batch()
    await batch.load(plainJSON(file))
    return batch.result()
  } catch (error) {
    if (error instanceof ArchiveError) throw error
    throw new ArchiveError('无法完整读取这份导出。请确认文件为未加密的 ZIP 或 UTF-8 对话 JSON。')
  }
}

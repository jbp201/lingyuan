import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { parseArchive, type ImportedChat } from './parser'
import type { Candidate, Packet, ParseResult } from './model'

const emit = (value: Packet) => postMessage(value)
const encoder = new TextEncoder()

// Changes in export timestamps and filenames alone do not create new copies.
function revision(chat: ImportedChat) {
  const value = sha256.create()
  value.update(encoder.encode(JSON.stringify([chat.source, chat.title])))
  for (const m of chat.messages) value.update(encoder.encode(JSON.stringify([m.role, m.text])))
  return bytesToHex(value.digest())
}

async function read(files: File[]) {
  if (!files.length || files.length > 64) throw Error('一次请选择一个导出包或最多 64 个 JSON 文件。')
  const index = new Map<string, Candidate>()
  const result: ParseResult = {
    rows: [],
    skipped: 0,
    omitted: 0,
    truncated: false,
    duplicates: 0,
    failed: [],
  }
  let chars = 0,
    count = 0,
    firstError = ''
  for (const [i, file] of files.entries()) {
    emit({ status: 'reading', current: i + 1 })
    if (index.size >= 1000 || chars >= 6_000_000 || count >= 30_000) {
      result.truncated = true
      result.failed.push(i + 1)
      continue
    }
    let parsed
    try {
      parsed = await parseArchive(file)
    } catch (error) {
      result.failed.push(i + 1)
      if (!firstError && error instanceof Error) firstError = error.message
      result.truncated = true
      continue
    }
    result.omitted += parsed.omitted
    result.skipped += parsed.skipped
    if (parsed.truncated) result.truncated = true
    for (const chat of parsed.rows) {
      const prev = index.get(chat.key)
      if (prev) {
        result.duplicates++
        if (
          prev.updated > chat.updated ||
          (prev.updated === chat.updated && prev.messages.length >= chat.messages.length)
        )
          continue
      }
      const size = (record: ImportedChat) =>
        record.messages.reduce((n, m) => n + m.text.length, record.title.length)
      const nextChars = chars + size(chat) - (prev ? size(prev) : 0)
      const nextCount = count + chat.messages.length - (prev?.messages.length ?? 0)
      if ((!prev && index.size >= 1000) || nextChars > 6_000_000 || nextCount > 30_000) {
        result.skipped++
        result.truncated = true
        continue
      }
      chars = nextChars
      count = nextCount
      index.set(chat.key, { ...chat, revision: revision(chat) })
    }
  }
  result.rows = [...index.values()].sort((a, b) => b.updated - a.updated)
  if (!result.rows.length)
    throw Error(firstError || '没有可导入的文字对话。请选用原始导出文件，确认含有可见问答。')
  return result
}

self.onmessage = (event: MessageEvent<File[]>) => {
  void read(event.data)
    .then((value) => emit({ status: 'ok', value }))
    .catch((error: unknown) =>
      emit({
        status: 'failed',
        message: error instanceof Error ? error.message : '未能完整读取文件，请重新选择。',
      }),
    )
}

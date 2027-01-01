import { ArchiveError, type Source } from './zip'

const invalid = () => new ArchiveError('对话 JSON 不完整或不是 UTF-8 文本。请重新选择原始导出文件。')

// Frame only top-level records. JSON.parse remains responsible for JSON
// syntax. Neither a whole numbered shard nor its full message tree array has
// to coexist in memory with the imported chats.
export async function records(
  source: Source,
  visit: (value: unknown, single: boolean) => void,
  full?: () => boolean,
) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let mode: 'start' | 'list' | 'single' | 'end' = 'start'
  let count = 0
  let quoted = false,
    escaped = false,
    depth = 0,
    hasItem = false,
    afterComma = false
  let chars = 0,
    tokens = 0,
    excess = false
  const parts: string[] = []
  function save(part: string) {
    chars += part.length
    if (chars > 8 * 1024 * 1024) excess = true
    if (!excess && part) parts.push(part)
  }
  function finish() {
    if (!hasItem) throw invalid()
    if (++count > 100_000) throw new ArchiveError('一个 JSON 中的记录超过 10 万条，请拆分后再试。')
    let value: unknown
    if (!excess && !full?.()) {
      try {
        value = JSON.parse(parts.join(''))
      } catch {
        /* One bad row can be reported without exposing the input. */
      }
    }
    parts.length = 0
    hasItem = excess = false
    chars = tokens = 0
    visit(value, mode === 'single')
  }
  function scan(text: string) {
    let begin = 0
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      if (quoted) {
        if (escaped) escaped = false
        else if (c === 92) escaped = true
        else if (c === 34) quoted = false
        continue
      }
      if (c === 32 || c === 10 || c === 13 || c === 9) continue
      if (mode === 'end') throw invalid()
      if (mode === 'start') {
        if (c === 91) {
          mode = 'list'
          begin = i + 1
          continue
        }
        if (c !== 123) throw new ArchiveError('请选择 DeepSeek 或 ChatGPT 导出的 ZIP 或对话 JSON。')
        mode = 'single'
        begin = i
      }
      if (mode === 'list' && !depth && (c === 44 || c === 93)) {
        if (hasItem) {
          save(text.slice(begin, i))
          finish()
        } else if (afterComma || c === 44) throw invalid()
        afterComma = c === 44
        if (c === 93) mode = 'end'
        begin = i + 1
        continue
      }
      hasItem = true
      if (c === 34) quoted = true
      else if (c === 123 || c === 91) depth++
      else if (c === 125 || c === 93) {
        if (--depth < 0) throw invalid()
        if (mode === 'single' && !depth) {
          save(text.slice(begin, i + 1))
          finish()
          mode = 'end'
          begin = i + 1
        }
      }
      // Also bound many tiny objects and deep nesting before JSON.parse.
      if (c === 44 || c === 58 || c === 123 || c === 91) tokens++
      if (depth > 96 || tokens > 350_000) excess = true
    }
    if (hasItem) save(text.slice(begin))
  }
  await source((bytes) => scan(decoder.decode(bytes, { stream: true })))
  scan(decoder.decode())
  const done = () => mode === 'end'
  if (!done()) throw invalid()
}

export type JSONMap = Record<string, unknown>
export function object(value: unknown): JSONMap | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as JSONMap
}
export async function single(source: Source) {
  let item: JSONMap | undefined
  await records(source, (value, standalone) => {
    if (!standalone) throw invalid()
    item = object(value)
  })
  if (!item) throw invalid()
  return item
}

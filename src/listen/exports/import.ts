import { cueCharacters, transcriptLimits as max, type Cue, type Transcript } from './model'
import { timing } from './time'
import { capacity, field, freshId, object, readCue, transcriptOf } from './validate'

const format = 'lingyuan.transcript'
const version = 1
interface Block {
  line: number
  rows: string[]
}
interface Part {
  text: string
  speaker?: string
}
function invalid(line: number, message: string): never {
  throw new Error(`第 ${line} 行 · ${message}`)
}
function decode(bytes: Uint8Array, srt: boolean) {
  const text = (encoding: string) => new TextDecoder(encoding, { fatal: true }).decode(bytes)
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return text('utf-16le')
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return text('utf-16be')
    return text('utf-8')
  } catch {
    if (srt) {
      try {
        const value = text('gb18030')
        if (/[\p{Script=Han}]/u.test(value)) return value
      } catch {}
    }
    throw new Error('文件编码无法识别。请另存为 UTF-8 后重试。')
  }
}

// Scan blocks incrementally. A malformed or oversized file must not allocate an
// array for every line, and diagnostics always refer to the original line number.
function* blocks(text: string): Generator<Block> {
  let row = 1,
    start = 0,
    list: string[] = []
  for (let at = 0; at < text.length; row++) {
    let end = text.indexOf('\n', at)
    if (end < 0) end = text.length
    const line = text.slice(at, end)
    at = end + 1
    if (!line.trim()) {
      if (list.length) yield { line: start, rows: list }
      list = []
      continue
    }
    if (!list.length) start = row
    if (list.length > max.cues * 2) invalid(start, '未找到字幕分隔空行，请检查文件格式。')
    list.push(line)
  }
  if (list.length) yield { line: start, rows: list }
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: '\u00A0',
  lrm: '\u200E',
  rlm: '\u200F',
  quot: '"',
  apos: "'",
}
function plain(text: string) {
  return text.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|nbsp|lrm|rlm|quot|apos);/gi,
    (raw: string, code: string) => {
      const key = code.toLowerCase()
      if (key[0] !== '#') return entities[key] ?? raw
      const value = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1))
      return value >= 32 &&
        value <= 0x10ffff &&
        (value < 0xd800 || value > 0xdfff) &&
        value !== 0x7f &&
        value !== 0xffff &&
        value !== 0xfffe
        ? String.fromCodePoint(value)
        : raw
    },
  )
}
/** Use a small token reader, never an HTML renderer or innerHTML. Explicit WebVTT
 * voices are fields, not text prefixes. Multiple voices share the original time. */
function payload(body: string, vtt: boolean): Part[] {
  const parts: Part[] = []
  let active: string | undefined,
    at = 0,
    whitespace = ''
  function add(value: string) {
    if (!value) return
    const text = plain(value)
    if (!text.trim()) {
      whitespace += text
      return
    }
    const prior = parts.at(-1)
    if (prior && prior.speaker === active) prior.text += whitespace + text
    else {
      if (parts.length >= max.cues) capacity(parts.length + 1, 0)
      parts.push({ text: (parts.length ? '' : whitespace) + text, ...(active ? { speaker: active } : {}) })
    }
    whitespace = ''
  }
  for (const tag of body.matchAll(/<([^<>\n]{1,2048})>/g)) {
    add(body.slice(at, tag.index))
    at = tag.index + tag[0].length
    const value = tag[1].trim()
    const voice = vtt && /^v(?:\.[^.\s]+)*(?:[ \t]+(.+))?$/i.exec(value)
    if (voice) {
      const speaker = plain(voice[1] ?? '').trim()
      active = speaker ? field(speaker, max.speaker, '发言人') : undefined
    } else if (vtt && /^\/v$/i.test(value)) active = undefined
    else if (/^br\s*\/?$/i.test(value)) add('\n')
    else if (vtt && /^rt(?:\.[^\s]+)?$/i.test(value)) add('（')
    else if (vtt && /^\/rt$/i.test(value)) add('）')
    else if (/^\/?(b|u|i|s|strong|em)(?:\.[^\s]+)?$/i.test(value)) continue
    else if (!vtt && /^\/?font(?:\s+[^>]+)?$/i.test(value)) continue
    else if (
      vtt &&
      (/^\/?(c|lang|ruby)(?:\.[^\s]+)?(?:\s+.+)?$/i.test(value) ||
        /^(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}$/.test(value))
    )
      continue
    else add(tag[0])
  }
  add(body.slice(at))
  if (!parts.length) return [{ text: '', ...(active ? { speaker: active } : {}) }]
  if (whitespace) parts[parts.length - 1].text += whitespace
  return parts
}
function subtitle(text: string, title: string, vtt: boolean): Transcript {
  const cues: Cue[] = []
  let count = 0,
    duration = 0,
    seen = false
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (input.includes('\0')) throw new Error('文件含有空字符，请检查字幕编码。')
  if (vtt && !/^WEBVTT(?:[ \t\n]|$)/.test(input)) invalid(1, 'WebVTT 文件需以 WEBVTT 开头。')
  for (const block of blocks(input)) {
    const { rows, line } = block
    if (vtt && !seen) {
      seen = true
      for (const [i, r] of rows.entries()) {
        if (/^X-TIMESTAMP-MAP\s*=/i.test(r.trim()))
          invalid(line + i, '这是带时间映射的媒体分片，请先合并为独立 WebVTT 文件。')
        if (r.includes('-->')) invalid(line + i, '文件头与第一条字幕间需要空行。')
      }
      continue
    }
    if (vtt && /^(?:NOTE(?:[ \t]|$)|(?:STYLE|REGION)[ \t]*$)/.test(rows[0])) {
      if (rows.some((r) => r.includes('-->'))) invalid(line, '注释或样式与字幕间缺少空行。')
      continue
    }
    const hasId = !rows[0].includes('-->')
    const n = hasId ? 1 : 0
    if (!rows[n] || (!vtt && hasId && !/^\d+$/.test(rows[0].trim())))
      invalid(line, '未找到有效的字幕编号或时间行。')
    if (rows[n].length > 4096) invalid(line + n, '时间行过长，可能缺少换行。')
    try {
      const { start, end } = timing(rows[n], vtt)
      for (let j = n + 1; j < rows.length; j++) {
        if (/^\s*(?:\d+:)?\d{2}:\d{2}[.,]\d+[ \t]*-->/.test(rows[j]))
          throw new Error(`第 ${line + j} 行前缺少分隔空行。`)
      }
      const parts = payload(rows.slice(n + 1).join('\n'), vtt)
      for (const segment of parts) {
        const cue = readCue({ ...segment, start, end }, freshId())
        count += cueCharacters(cue)
        capacity(cues.length + 1, count)
        cues.push(cue)
      }
      duration = Math.max(duration, end)
    } catch (e) {
      invalid(line + n, e instanceof Error ? e.message : '此条字幕损坏。')
    }
  }
  if (!cues.length) throw new Error('没有找到带时间码的字幕。')
  cues.sort((a, b) => a.start - b.start)
  const now = Date.now()
  return { id: freshId(), title, duration, created: now, updated: now, cues }
}

/** A work copy is explicit and lossless for supported fields. IDs belong to
 * the local store, so duplicates and re-imports always get independent IDs. */
export function workCopy(input: Transcript) {
  const { id: _id, cues, ...record } = transcriptOf(input, false)
  return JSON.stringify({
    format,
    version,
    record: { ...record, cues: cues.map(({ id: _cue, ...cue }) => cue) },
  })
}
function readCopy(text: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('JSON 不完整，请检查工作副本。')
  }
  const data = object(parsed)
  if (data.format !== format || data.version !== version)
    throw new Error('请选择灵元导出的 .lytranscript.json 文字稿工作副本。')
  return transcriptOf(data.record)
}
export async function importTranscript(file: File): Promise<Transcript> {
  const srt = /\.srt$/i.test(file.name),
    vtt = /\.vtt$/i.test(file.name)
  if (!srt && !vtt && !/\.json$/i.test(file.name))
    throw new Error('请选择 .srt、.vtt 或 .lytranscript.json 文件。')
  if (file.size > max.bytes) throw new Error('单个字幕或文字稿文件不能超过 24 MB。')
  const text = decode(new Uint8Array(await file.arrayBuffer()), srt)
  if (!srt && !vtt) return readCopy(text)
  const title = file.name
    .replace(/\.(?:srt|vtt)$/i, '')
    .trim()
    .slice(0, max.title)
    .replace(/[\ud800-\udbff]$/, '')
  return subtitle(text, field(title || '导入字幕', max.title, '标题'), vtt)
}

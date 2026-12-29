import { cueCharacters, transcriptLimits as max, type Cue, type Transcript } from './model'
import { milliseconds } from './time'

export const freshId = () => crypto.randomUUID()
export function field(value: unknown, limit: number, key: string) {
  if (typeof value !== 'string') throw new Error(key + '需要是文字。')
  if (value.length > limit) throw new Error(`${key}不能超过 ${limit.toLocaleString()} 字符。`)
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\p{Surrogate}]/u.test(value))
    throw new Error(key + '含有无法导出的控制字符，请检查编码。')
  return value
}
export function object(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('文字稿结构不完整。')
  return raw as Record<string, unknown>
}
export function readCue(raw: unknown, id: string): Cue {
  const data = object(raw)
  const start = milliseconds(data.start, '开始时间'),
    end = milliseconds(data.end, '结束时间')
  if (end < start) throw new Error('结束时间不能早于开始时间。')
  const cue: Cue = { id, start, end, text: field(data.text, max.text, '正文') }
  for (const [name, label] of [
    ['speaker', '发言人'],
    ['owner', '负责人'],
    ['due', '期限'],
    ['note', '备注'],
  ] as const) {
    const value = data[name]
    if (value !== undefined) cue[name] = field(value, max[name], label)
  }
  for (const key of ['verified', 'pinned'] as const)
    if (data[key] !== undefined) {
      if (typeof data[key] !== 'boolean') throw new Error('核对状态或星标格式不符合约定。')
      cue[key] = data[key]
    }
  if (data.score !== undefined) {
    if (typeof data.score !== 'number' || !Number.isFinite(data.score) || data.score < 0 || data.score > 1)
      throw new Error('识别分数需要在 0 和 1 之间。')
    cue.score = data.score
  }
  if (data.mark !== undefined) {
    if (data.mark !== 'decision' && data.mark !== 'action' && data.mark !== 'question')
      throw new Error('无法识别此段的会议标记。')
    cue.mark = data.mark
  }
  return cue
}
export function capacity(size: number, characters: number) {
  if (size > max.cues) throw new Error('超过 10,000 段，请拆分后处理。')
  if (characters > max.characters)
    throw new Error('各段正文、姓名、负责人、期限和备注合计不能超过 300 万字符。')
}
function date(raw: unknown) {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw > 8640000000000000)
    throw new Error('文字稿日期不正确。')
  return raw
}

/** Pick explicitly supported fields only, including on export. Never spread a
 * work object into an exchange file, as it could also hold device-specific data. */
export function transcriptOf(raw: unknown, reset = true): Transcript {
  const data = object(raw)
  if (!Array.isArray(data.cues)) throw new Error('文字稿中缺少片段列表。')
  const duration = milliseconds(data.duration, '总时长')
  capacity(data.cues.length, 0)
  let count = 0
  const cues = data.cues.map((value, i) => {
    try {
      const cue = readCue(value, reset ? freshId() : field(object(value).id, 512, '片段标识'))
      if (cue.end > duration) throw new Error('片段超出文字稿总时长。')
      count += cueCharacters(cue)
      capacity(i + 1, count)
      return cue
    } catch (e) {
      throw new Error(`第 ${i + 1} 段 · ${e instanceof Error ? e.message : '请检查片段内容。'}`)
    }
  })
  return {
    id: reset ? freshId() : field(data.id, 512, '文字稿标识'),
    title: field(data.title, max.title, '标题'),
    ...(data.mediaName === undefined ? {} : { mediaName: field(data.mediaName, max.mediaName, '媒体名') }),
    duration,
    created: date(data.created),
    updated: date(data.updated),
    cues,
  }
}

import { transcriptLimits as limits, type Cue, type Transcript } from './exports/model'
import { capacity, readCue } from './exports/validate'
import { transcriptCharacters } from './exports/model'
import { timecode } from './exports/time'
import { joined } from './speech/segment'

export function duration(ms: number) {
  const n = Math.max(0, Math.floor(ms / 1000))
  const sec = String(n % 60).padStart(2, '0'),
    min = String(Math.floor(n / 60) % 60).padStart(2, '0')
  return (n >= 3600 ? String(Math.floor(n / 3600)).padStart(2, '0') + ':' : '') + min + ':' + sec
}
export function clockValue(input: string) {
  const match = /^(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(input.trim())
  if (!match || Number(match[2]) >= 60) throw Error('请输入 时:分:秒.毫秒，例如 00:01:24.500。')
  return (
    (Number(match[1] || '0') * 3600 + Number(match[2]) * 60 + Number(match[3])) * 1000 +
    Number((match[4] || '').padEnd(3, '0'))
  )
}
export const emptyCue = (start: number, end: number, text = ''): Cue => ({
  id: crypto.randomUUID(),
  start,
  end,
  text,
})
const fileText = (value: string, size: number) =>
  value
    .replace(/[\u0000-\u001f\u007f\ufffe\uffff\p{Surrogate}]/gu, ' ')
    .trim()
    .slice(0, size)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim()
export function manualIssue(ms: number) {
  if (!Number.isSafeInteger(ms) || ms <= 0) return '请先确认音轨有可读取的时长。'
  return ms > limits.duration ? '录音超过手动分段的 12 小时上限，请拆分后再打开。' : ''
}
export function recordOf(title: string, length: number, cues: Cue[], mediaName?: string): Transcript {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title: fileText(title, limits.title) || '新文字稿',
    mediaName: mediaName ? fileText(mediaName, limits.mediaName) || undefined : undefined,
    duration: Math.max(length, cues.at(-1)?.end || 0),
    created: now,
    updated: now,
    cues,
  }
}
export function changeRows(record: Transcript, rows: Cue[]) {
  const updated = { ...record, cues: rows, duration: Math.max(record.duration, ...rows.map((x) => x.end)) }
  capacity(rows.length, transcriptCharacters(updated))
  // Validate changed fields while the editor is still open. Never replace a
  // saved cue with a draft that the local store cannot serialize.
  for (let i = 0; i < rows.length; i++) if (rows[i] !== record.cues[i]) readCue(rows[i], rows[i].id)
  return updated
}
export function replaceCue(record: Transcript, previous: Cue | null, cue: Cue) {
  if (cue.end <= cue.start || cue.start < 0 || cue.end > limits.duration)
    throw Error('结束时间须晚于开始时间，且不超过 12 小时。')
  if (record.mediaName && cue.end > record.duration) throw Error('片段超出关联录音时长。')
  const rows = previous
    ? record.cues.map((it) => (it.id === previous.id ? cue : it))
    : [...record.cues, cue]
  return changeRows(
    record,
    rows.sort((a, b) => a.start - b.start),
  )
}
export function splitCue(record: Transcript, item: Cue, index: number, position?: number) {
  if (index <= 0 || index >= item.text.length) throw Error('请先把光标放进文字中间。')
  const a = item.text.slice(0, index).trimEnd(),
    b = item.text.slice(index).trimStart()
  if (!a.trim() || !b.trim() || /[\uD800-\uDBFF]$/.test(a)) throw Error('请在两段完整文字之间分开。')
  const point = position ?? Math.round(item.start + ((item.end - item.start) * index) / item.text.length)
  if (point <= item.start || point >= item.end) throw Error('分段时间必须位于这段录音内。')
  const first = { ...item, text: a, end: point, verified: false }
  const second = {
    ...emptyCue(point, item.end, b),
    speaker: item.speaker,
    score: item.score,
    verified: false,
  }
  return changeRows(
    record,
    record.cues.flatMap((c) => (c.id === item.id ? [first, second] : [c])),
  )
}
export function combine(record: Transcript, item: Cue, next: Cue) {
  if (record.cues[record.cues.indexOf(item) + 1]?.id !== next.id) throw Error('请选择相邻的两段。')
  if (item.speaker && next.speaker && item.speaker !== next.speaker)
    throw Error('发言人不同，请先核对发言人。')
  if ((['mark', 'owner', 'due'] as const).some((key) => item[key] && next[key] && item[key] !== next[key]))
    throw Error('标记、负责人或期限不一致，请先核对。')
  const text = joined(item.text + ' ' + next.text)
  const note = [item.note, next.note].filter(Boolean).join('\n')
  if (text.length > limits.text || note.length > limits.note) throw Error('合并内容超出单段容量。')
  const scores = [item.score, next.score].filter((v): v is number => typeof v === 'number')
  const prior = {
    ...item,
    text,
    end: Math.max(item.end, next.end),
    speaker: item.speaker || next.speaker,
    score: scores.length ? Math.min(...scores) : undefined,
    mark: item.mark || next.mark,
    owner: item.owner || next.owner,
    due: item.due || next.due,
    note,
    verified: false,
    pinned: !!item.pinned || !!next.pinned,
  }
  return changeRows(
    record,
    record.cues.filter((c) => c.id !== next.id).map((c) => (c.id === item.id ? prior : c)),
  )
}
export function sample(): Transcript {
  const source: [number, number, string, string, Partial<Cue>?][] = [
    [900, 5900, '主持人', '这次我们先核对图书馆的观察记录，再安排下周的分工。', { verified: true }],
    [6600, 11000, '记录员', '下午两点，两区合计有五十四个座位在用。', { score: 0.77, pinned: true }],
    [
      12000,
      16800,
      '主持人',
      '周六再补一次记录，看看周末有什么不同。',
      { mark: 'decision', verified: true },
    ],
    [
      18100,
      23000,
      '记录员',
      '我来整理时段表，周五下午交初稿。',
      { mark: 'action', owner: '记录员', due: '周五下午', note: '交付前先复查总座位数。' },
    ],
    [24700, 28100, '主持人', '阅览区临时闭馆的时段如何统计？', { mark: 'question' }],
  ]
  return recordOf(
    '演练 · 观察小组讨论',
    29000,
    source.map(([start, end, who, text, more]) => ({
      ...emptyCue(start, end, text),
      speaker: who,
      ...more,
    })),
  )
}
export function cueRange(cue: Cue) {
  return timecode(cue.start) + ' – ' + timecode(cue.end)
}

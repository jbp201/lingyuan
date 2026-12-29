import type { Cue } from '../exports/model'
import type { FrameResult, Word } from './codec'

/** Keep the engine's literal wording. Numeric homophones are flagged for review,
 * never guessed from surrounding phrases. */
export function joined(value: string) {
  return value
    .replace(/<unk>|\[unk\]/gi, '〔未听清〕')
    .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1')
    .trim()
}
const stamp = (seconds: number) => Math.max(0, Math.round(seconds * 1000))
export function toCues(piece: FrameResult, since: number, until: number): Cue[] {
  const collection: Cue[] = []
  const push = (raw: string, start: number, end: number, score?: number) => {
    const text = joined(raw)
    if (!text) return
    const from = Math.min(until, Math.max(since, start))
    const to = Math.min(until, Math.max(from + 1, end))
    if (to <= from) return
    collection.push({ id: crypto.randomUUID(), text, start: from, end: to, score })
    since = to
  }
  const words = piece.words?.filter((t) => t.word && isFinite(t.start) && t.end > t.start) || []
  if (!words.length) {
    if (piece.text) push(piece.text, since, until)
    return collection
  }
  let part: Word[] = []
  const emit = () => {
    if (!part.length) return
    const confidence = part.map((row) => row.conf).filter(Number.isFinite)
    push(
      part.map((row) => row.word).join(' '),
      stamp(part[0].start),
      stamp(part.at(-1)!.end),
      confidence.length ? Math.max(0, Math.min(1, Math.min(...confidence))) : undefined,
    )
    part = []
  }
  let length = 0
  for (const word of words) {
    const last = part.at(-1)
    if (
      last &&
      (word.start - last.end >= 0.42 || word.end - part[0].start >= 7.2 || length + word.word.length > 29)
    ) {
      emit()
      length = 0
    }
    part.push(word)
    length += word.word.length
  }
  emit()
  return collection
}
export function flags(cue: Cue) {
  const concerns: string[] = []
  if (!cue.text.trim()) concerns.push('空段')
  if (cue.end <= cue.start) concerns.push('时长')
  if ((cue.score !== undefined && cue.score < 0.84) || /未听清|[\uFFFD]/.test(cue.text))
    concerns.push('听辨')
  if (
    /(?:\d|[零〇一二两三四五六七八九十百千万亿]+[个名位人组套份元块克点分秒周年月日天号成倍次页米台张万亿])|百分之|[周星期礼拜][一二三四五六日天]|上午|中午|下午|明天|前天|后天|今天|周末|晚上|截止|期限/.test(
      cue.text,
    )
  )
    concerns.push('数字与时间')
  return concerns
}

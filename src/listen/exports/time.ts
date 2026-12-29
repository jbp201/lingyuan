import { transcriptLimits } from './model'

const pad = (value: number, digits = 2) => String(value).padStart(digits, '0')

export function timecode(ms: number, separator: '.' | ',' = '.') {
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.floor(ms / 60000) % 60
  const seconds = Math.floor(ms / 1000) % 60
  return [hours, minutes, seconds].map((part) => pad(part)).join(':') + separator + pad(ms % 1000, 3)
}

export const span = (a: number, b: number) => timecode(a) + ' – ' + timecode(b)
export function milliseconds(n: unknown, name: string) {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > transcriptLimits.duration)
    throw new Error(name + '应为 0 至 12 小时内的整数毫秒。')
  return n
}
const fraction = (digits?: string) => Number((digits || '').padEnd(3, '0'))
function hms(hours: string | undefined, minutes: string, seconds: string, sub?: string) {
  if (+minutes >= 60 || +seconds >= 60) throw new Error('分、秒必须在 00 至 59 之间。')
  return ((Number(hours || 0) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + fraction(sub)
}

/** User-entered range, either seconds or a natural mm:ss[.ms] / hh:mm:ss[.ms] clock. */
export function rangeTime(input: string) {
  const text = input.normalize('NFKC').trim()
  const plain = /^(\d{1,6})(?:[.,](\d{1,3}))?$/.exec(text)
  if (plain) return milliseconds(Number(plain[1]) * 1000 + fraction(plain[2]), '范围时间')
  const value = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text)
  if (!value) throw new Error('请填写秒数或时分秒，例如 92.5 或 00:01:32.500。')
  return milliseconds(hms(value[1], value[2], value[3], value[4]), '范围时间')
}

function timestamp(value: string, vtt: boolean) {
  const match = (
    vtt ? /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/ : /^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{1,3})$/
  ).exec(value)
  if (!match)
    throw new Error(vtt ? 'WebVTT 时间应为 00:00:00.000 或 00:00.000。' : 'SRT 时间应为 00:00:00,000。')
  return milliseconds(hms(match[1], match[2], match[3], match[4]), '字幕时间')
}
export function timing(line: string, vtt: boolean) {
  const marker = line.indexOf('-->')
  if (marker < 0 || marker !== line.lastIndexOf('-->')) throw new Error('字幕时间行需要一处 --> 分隔符。')
  const first = line.slice(0, marker).trim()
  const tail = line.slice(marker + 3).trim()
  const offset = tail.search(/[ \t]/)
  const last = offset < 0 ? tail : tail.slice(0, offset)
  if (
    offset >= 0 &&
    !tail
      .slice(offset)
      .trim()
      .split(/[ \t]+/)
      .every((v) => /^[\w-]+:[^\s]+$/.test(v))
  )
    throw new Error('时间行末尾有无法识别的设置。字幕正文应另起一行。')
  const start = timestamp(first, vtt),
    end = timestamp(last, vtt)
  if (end <= start) throw new Error('结束时间必须晚于开始时间。')
  return { start, end }
}

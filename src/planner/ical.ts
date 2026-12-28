import type { ImportSet, Task } from './contracts'
import { addDays, allDay, dateValid, localInstant } from './dates'
import { fresh, normalize, step, uid } from './tasks'

interface Property {
  value: string
  params: Record<string, string>
}
type EventBlock = { kind: 'VEVENT' | 'VTODO'; values: Map<string, Property>; alarm: boolean }

function property(line: string) {
  const head: string[] = []
  let quote = false,
    from = 0,
    split = -1
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quote = !quote
    if (!quote && (line[i] === ';' || line[i] === ':')) {
      head.push(line.slice(from, i))
      if (line[i] === ':') {
        split = i
        break
      }
      from = i + 1
    }
  }
  if (split <= 0) return
  const [name, ...fields] = head
  const params: Record<string, string> = Object.create(null)
  for (const field of fields) {
    const at = field.indexOf('=')
    if (at > 0) params[field.slice(0, at).toUpperCase()] = field.slice(at + 1).replace(/^"|"$/g, '')
  }
  return { name: name.toUpperCase(), params, value: line.slice(split + 1) }
}
export const calendarLimits = {
  fileBytes: 32 * 1024 * 1024,
  fileItems: 20_000,
  partBytes: 8 * 1024 * 1024,
  partItems: 5000,
}
const encoder = new TextEncoder()
const checkSize = (bytes: number) => {
  if (bytes > calendarLimits.fileBytes) throw new Error('单个日历超过 32 MiB，请按时间段拆分后导入。')
}

const aliases = new Map([
  ['China Standard Time', 'Asia/Shanghai'],
  ['Tokyo Standard Time', 'Asia/Tokyo'],
  ['Eastern Standard Time', 'America/New_York'],
  ['Pacific Standard Time', 'America/Los_Angeles'],
  ['GMT Standard Time', 'Europe/London'],
  ['Central European Standard Time', 'Europe/Warsaw'],
])
const zones = new Map<string, Intl.DateTimeFormat>()
function inZone(stamp: number, zone: string) {
  const key = aliases.get(zone) ?? zone
  let formatter = zones.get(key)
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: key,
        calendar: 'gregory',
        numberingSystem: 'latn',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    } catch {
      throw new Error('此设备无法识别时区 ' + zone + '，请先转成 UTC。')
    }
    zones.set(key, formatter)
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(stamp).map((item) => [item.type, Number(item.value)]),
  )
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
}

// RFC 5545 §3.3.5 uses the first occurrence in a fold and the offset before a gap.
function zoned(wall: number, zone: string) {
  const offsets = [-86400000, 0, 86400000].map((delta) => inZone(wall + delta, zone) - wall - delta)
  const choices = [...new Set(offsets)]
    .map((offset) => wall - offset)
    .filter((time) => inZone(time, zone) === wall)
  return new Date(choices.length ? Math.min(...choices) : wall - offsets[0]).toISOString()
}
function readMoment(field: Property) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(field.value.trim())
  if (!match) throw new Error('日期格式不受支持。')
  const [, year, month, day, hour, minute, second = '00', utc] = match
  const date = year + '-' + month + '-' + day
  if (!dateValid(date)) throw new Error('日期无效。')
  if (!hour) return date
  if (+hour > 23 || +minute > 59 || +second > 59) throw new Error('时分秒无效。')
  const value = date + 'T' + hour + ':' + minute + ':' + second
  const wall = Date.parse(value + 'Z')
  if (utc) return new Date(wall).toISOString()
  const zone = field.params.TZID
  return zone ? zoned(wall, zone) : value
}
function duration(start: string, raw: string) {
  const match = /^\+?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/.exec(raw)
  if (!match) throw new Error('不支持的日程时长。')
  const [, weeks, days, h, m, s] = match
  const span = Number(weeks || 0) * 7 + Number(days || 0)
  const seconds = Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(s || 0)
  if (allDay(start) && seconds) throw new Error('全天日程需使用整天时长。')
  if (allDay(start)) return addDays(start, span)
  return new Date(localInstant(start) + (span * 86400 + seconds) * 1000).toISOString()
}
const unescapeText = (text = '') =>
  text.replace(/\\([\\,;nN])/g, (_, ch) => (ch.toLowerCase() === 'n' ? '\n' : ch))
const read = (item: EventBlock, key: string) => unescapeText(item.values.get(key)?.value ?? '').trim()
const series = (item: EventBlock) =>
  ['RRULE', 'EXRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID'].some((key) => item.values.has(key))

function parseOne(entry: EventBlock) {
  const event = entry.kind === 'VEVENT'
  const first = event
    ? entry.values.get('DTSTART')
    : (entry.values.get('DUE') ?? entry.values.get('DTSTART'))
  if (event && !first) throw new Error('未提供开始时间。')
  const start = first ? readMoment(first) : undefined
  const end = event ? entry.values.get('DTEND') : undefined
  const task = fresh(read(entry, 'SUMMARY').replace(/[\r\n]+/g, ' ') || '未命名日程', start)
  if (end) task.end = readMoment(end)
  else if (start && event && entry.values.has('DURATION'))
    task.end = duration(start, read(entry, 'DURATION'))
  task.details = unescapeText(entry.values.get('DESCRIPTION')?.value)
  task.location = read(entry, 'LOCATION') || undefined
  task.zone = first?.params.TZID
  task.uid = read(entry, 'UID') || undefined
  if (task.uid && (task.uid.length > 512 || /[\p{Cc}]/u.test(task.uid))) throw new Error('日历编号无效。')
  const status = (read(entry, 'X-LINGYUAN-STATE') || read(entry, 'STATUS')).toUpperCase()
  const completed = entry.values.get(event ? 'X-LINGYUAN-COMPLETED' : 'COMPLETED')
  let inferred = ''
  if (status === 'COMPLETED' || (!event && completed && !status)) {
    task.state = 'done'
    const stamp = completed ?? entry.values.get('LAST-MODIFIED') ?? entry.values.get('DTSTAMP')
    if (stamp) {
      const time = readMoment(stamp)
      if (allDay(time)) throw new Error('完成时间缺少时分秒。')
      const ms = read(entry, 'X-LINGYUAN-COMPLETED-MS')
      task.completed = localInstant(time) + (completed && /^\d{1,3}$/.test(ms) ? Number(ms) : 0)
    }
    if (!completed) {
      inferred =
        '未提供完成时间，按' +
        (entry.values.has('LAST-MODIFIED') ? '最后修改' : stamp ? '日历记录' : '导入') +
        '时间记入'
    }
  } else if (status === 'IN-PROCESS') task.state = 'doing'
  const priority = Number(read(entry, 'PRIORITY'))
  if (priority > 0 && priority < 5) task.priority = 'high'
  if (priority > 5) task.priority = 'low'
  task.milestone = read(entry, 'X-LINGYUAN-MILESTONE') === 'TRUE'
  const notes = read(entry, 'X-LINGYUAN-STEPS')
  if (notes) {
    const list = JSON.parse(notes)
    if (
      !Array.isArray(list) ||
      list.length > 80 ||
      list.some((item) => typeof item?.title !== 'string' || typeof item.done !== 'boolean')
    )
      throw new Error('步骤清单格式异常。')
    task.checklist = list.map((item) => step(item.title, item.done))
  }
  const due = !event && entry.values.has('DUE') && entry.values.has('DTSTART')
  return {
    task: normalize(task),
    warning: [
      task.zone ? '已从 ' + task.zone + ' 换算为本地时间' : '',
      due ? '按截止时间导入' : '',
      inferred,
    ]
      .filter(Boolean)
      .join(' · '),
  }
}
type Revision = { sequence: number; stamp: string; item?: ReturnType<typeof parseOne>; alarm: boolean }

/** Carry only one physical and one unfolded property between byte chunks. A later
 * recurrence exception can invalidate an earlier event with the same UID. */
class CalendarReader {
  #physical = ''
  #logical = ''
  #depth = 0
  #active?: EventBlock
  #count = 0
  #cancel = false
  #repeated = 0
  #duplicates = 0
  #series = new Set<string>()
  #records = new Map<string | number, Revision>()
  #issues: string[] = []
  #record(entry: EventBlock) {
    const name = read(entry, 'UID')
    if (series(entry)) {
      if (name) this.#series.add(name)
      this.#repeated++
      return
    }
    const key = name || this.#count
    const sequence = Number(read(entry, 'SEQUENCE')) || 0
    const stamp = read(entry, 'LAST-MODIFIED') || read(entry, 'DTSTAMP')
    const old = this.#records.get(key)
    if (old) {
      this.#duplicates++
      if (sequence < old.sequence || (sequence === old.sequence && stamp < old.stamp)) return
    }
    const cancelled = read(entry, 'STATUS').toUpperCase() === 'CANCELLED'
    try {
      const item = cancelled ? undefined : parseOne(entry)
      this.#records.set(key, { sequence, stamp, item, alarm: entry.alarm })
    } catch (error) {
      this.#issues.push(
        '第 ' + this.#count + ' 项 · ' + (error instanceof Error ? error.message : '格式无法识别。'),
      )
    }
  }
  #consume(line: string) {
    const field = property(line)
    if (!field) return
    const entry = this.#active
    if (field.name === 'BEGIN') {
      const kind = field.value.toUpperCase()
      if (entry) {
        this.#depth++
        if (kind === 'VALARM') entry.alarm = true
      } else if (kind === 'VEVENT' || kind === 'VTODO') {
        if (++this.#count > calendarLimits.fileItems)
          throw new Error('单个日历最多导入 20,000 项，请分批选择。')
        this.#active = { kind, values: new Map(), alarm: false }
        this.#depth = 0
      }
    } else if (!entry) {
      if (field.name === 'METHOD' && field.value.trim().toUpperCase() === 'CANCEL') this.#cancel = true
    } else if (field.name === 'END') {
      if (this.#depth) this.#depth--
      else if (field.value.toUpperCase() === entry.kind) {
        this.#record(entry)
        this.#active = undefined
      }
    } else if (!this.#depth && !entry.values.has(field.name)) entry.values.set(field.name, field)
  }
  feed(chunk: string) {
    const text = this.#physical + chunk
    let at = 0
    for (const end of text.matchAll(/\r\n|\n|\r(?=[\s\S])/g)) {
      const piece = text.slice(at, end.index!)
      at = end.index! + end[0].length
      if (piece[0] === ' ' || piece[0] === '\t') this.#logical += piece.slice(1)
      else {
        this.#consume(this.#logical)
        this.#logical = piece
      }
      if (this.#logical.length > 262144) throw new Error('单个日历字段过长，请移除内嵌附件后导入。')
    }
    this.#physical = text.slice(at)
    if (this.#physical.length > 262144) throw new Error('个别日历行过长，请检查换行符和附件。')
  }
  finish(): ImportSet {
    this.feed('\n')
    this.#consume(this.#logical)
    if (this.#cancel) return { rows: [], issues: ['此日历为取消通知，未导入或删除任何事项。'] }
    if (this.#active) throw new Error('日历文件末尾不完整，请检查导出结果。')
    if (!this.#count) throw new Error('未找到 VEVENT 或 VTODO 日历条目。')
    const result: ImportSet = { rows: [], issues: [] }
    let cancelled = 0,
      alarms = 0
    for (const [key, record] of this.#records) {
      if (typeof key === 'string' && this.#series.has(key)) this.#repeated++
      else if (!record.item) cancelled++
      else {
        result.rows.push(record.item)
        if (record.alarm) alarms++
      }
    }
    if (this.#repeated) result.issues.push('不支持重复规则与例外日期，已跳过 ' + this.#repeated + ' 项。')
    if (this.#duplicates)
      result.issues.push('文件内有 ' + this.#duplicates + ' 项使用相同日历编号，按版本和修改时间合并。')
    if (cancelled) result.issues.push('已忽略 ' + cancelled + ' 项已取消日程。')
    if (alarms) result.issues.push('已忽略 ' + alarms + ' 项外部闹钟。需要提醒时请在灵元单独开启。')
    result.issues.push(...this.#issues)
    return result
  }
}

export function parseCalendar(input: string): ImportSet {
  checkSize(new Blob([input]).size)
  const reader = new CalendarReader()
  reader.feed(input.replace(/^\uFEFF/, ''))
  return reader.finish()
}

export async function readCalendar(
  source: Blob | Uint8Array,
  signal?: AbortSignal,
  progress?: (percent: number) => void,
) {
  const bytes = source instanceof Uint8Array ? source.byteLength : source.size
  checkSize(bytes)
  const reader = new CalendarReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const chunk = 128 * 1024
  let updated = performance.now()
  for (let at = 0; at < bytes; at += chunk) {
    signal?.throwIfAborted()
    const end = Math.min(bytes, at + chunk)
    const part =
      source instanceof Uint8Array ? source.subarray(at, end) : await source.slice(at, end).arrayBuffer()
    signal?.throwIfAborted()
    let text: string
    try {
      text = decoder.decode(part, { stream: end < bytes })
    } catch {
      throw new Error('日历文本编码无法识别，请先保存为 UTF-8。')
    }
    reader.feed(text)
    if (performance.now() - updated > 20) {
      progress?.(Math.floor((100 * end) / bytes))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      updated = performance.now()
    }
  }
  signal?.throwIfAborted()
  return reader.finish()
}

const escapeText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/([,;])/g, '\\$1')
const utcString = (date: Date) =>
  date
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replace(/[-:]/g, '')
function propertyTime(name: string, stamp: string) {
  if (allDay(stamp)) return name + ';VALUE=DATE:' + stamp.replace(/-/g, '')
  if (stamp.endsWith('Z')) return name + ':' + utcString(new Date(stamp))
  const local = stamp.length === 16 ? stamp + ':00' : stamp.slice(0, 19)
  return name + ':' + local.replace(/[-:]/g, '')
}
function folded(line: string) {
  let output = '',
    bytes = 0
  for (const character of line) {
    const n = character.codePointAt(0)!
    const count = n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4
    if (bytes + count > 75) {
      output += '\r\n '
      bytes = 1
    }
    output += character
    bytes += count
  }
  return output
}

const beginning =
  'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Lingyuan//Planner//ZH\r\nCALSCALE:GREGORIAN\r\n'
const ending = 'END:VCALENDAR\r\n'
function component(task: Task, stamp: string) {
  const kind = task.start ? 'VEVENT' : 'VTODO'
  const lines = [
    'BEGIN:' + kind,
    'UID:' + escapeText(uid(task)),
    'DTSTAMP:' + stamp,
    'LAST-MODIFIED:' + utcString(new Date(task.updated)),
    'SUMMARY:' + escapeText(task.title),
  ]
  if (task.start) {
    lines.push(propertyTime('DTSTART', task.start))
    const end = task.end ?? (allDay(task.start) ? addDays(task.start, 1) : undefined)
    if (end) lines.push(propertyTime('DTEND', end))
  }
  if (task.details) lines.push('DESCRIPTION:' + escapeText(task.details))
  if (task.location) lines.push('LOCATION:' + escapeText(task.location))
  lines.push('PRIORITY:' + { high: '1', normal: '5', low: '9' }[task.priority])
  const status = { todo: 'NEEDS-ACTION', doing: 'IN-PROCESS', done: 'COMPLETED' }[task.state]
  lines.push((kind === 'VTODO' ? 'STATUS:' : 'X-LINGYUAN-STATE:') + status)
  // RFC 5545 COMPLETED belongs to VTODO and only accepts UTC at second precision.
  if (task.state === 'done' && task.completed != null) {
    const date = new Date(task.completed)
    lines.push((kind === 'VTODO' ? 'COMPLETED:' : 'X-LINGYUAN-COMPLETED:') + utcString(date))
    if (date.getUTCMilliseconds()) lines.push('X-LINGYUAN-COMPLETED-MS:' + date.getUTCMilliseconds())
  }
  if (task.milestone) lines.push('X-LINGYUAN-MILESTONE:TRUE')
  if (task.checklist.length)
    lines.push(
      'X-LINGYUAN-STEPS:' +
        escapeText(JSON.stringify(task.checklist.map((row) => ({ title: row.title, done: row.done })))),
    )
  lines.push('END:' + kind)
  return lines.map(folded).join('\r\n') + '\r\n'
}
export function calendarText(tasks: Task[], now = new Date()) {
  const stamp = utcString(now)
  return beginning + tasks.map((task) => component(task, stamp)).join('') + ending
}

export interface CalendarPart {
  from: number
  to: number
  bytes: number
  stamp: string
}
const envelope = beginning.length + ending.length
/** Plan on fully folded UTF-8 bytes. Never split a VEVENT or VTODO, and do not
 * retain an extra copy of the entire collection while a user picks a part. */
export async function calendarParts(tasks: Task[], signal?: AbortSignal) {
  const stamp = utcString(new Date())
  const parts: CalendarPart[] = []
  let from = 0,
    bytes = envelope,
    updated = performance.now()
  for (const [i, task] of tasks.entries()) {
    signal?.throwIfAborted()
    const length = encoder.encode(component(task, stamp)).length
    if (length + envelope > calendarLimits.partBytes) throw new Error('事项过大，请缩短说明和执行清单。')
    if (i - from >= calendarLimits.partItems || bytes + length > calendarLimits.partBytes) {
      parts.push({ from, to: i, bytes, stamp })
      from = i
      bytes = envelope
    }
    bytes += length
    if (performance.now() - updated > 22) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      updated = performance.now()
    }
  }
  if (tasks.length) parts.push({ from, to: tasks.length, bytes, stamp })
  return parts
}
export async function encodePart(tasks: Task[], part: CalendarPart, signal?: AbortSignal) {
  const result = new Uint8Array(part.bytes)
  let at = 0,
    updated = performance.now()
  const write = (value: string) => {
    const { read, written } = encoder.encodeInto(value, result.subarray(at))
    if (read !== value.length) throw new Error('日程内容已更改，请重新打开导出。')
    at += written
  }
  write(beginning)
  for (let i = part.from; i < part.to; i++) {
    signal?.throwIfAborted()
    write(component(tasks[i], part.stamp))
    if (performance.now() - updated > 22) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      updated = performance.now()
    }
  }
  write(ending)
  if (at !== result.length) throw new Error('日程内容已更改，请重新打开导出。')
  return result
}

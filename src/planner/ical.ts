import type { ImportSet, Task } from './contracts'
import { addDays, allDay, dateValid, localInstant } from './dates'
import { fresh, normalize, step, uid } from './tasks'

interface Property {
  value: string
  params: Record<string, string>
}
type EventBlock = { kind: 'VEVENT' | 'VTODO'; values: Map<string, Property>; alarm: boolean }

function property(line: string) {
  let quote = false,
    split = -1
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quote = !quote
    if (!quote && line[i] === ':') {
      split = i
      break
    }
  }
  if (split <= 0) return
  const [name, ...fields] = line.slice(0, split).split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  const params: Record<string, string> = Object.create(null)
  for (const field of fields) {
    const at = field.indexOf('=')
    if (at > 0) params[field.slice(0, at).toUpperCase()] = field.slice(at + 1).replace(/^"|"$/g, '')
  }
  return { name: name.toUpperCase(), params, value: line.slice(split + 1) }
}
function blocks(text: string) {
  const found: EventBlock[] = []
  let active: EventBlock | undefined,
    depth = 0
  for (const line of text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')) {
    const field = property(line)
    if (!field) continue
    const kind = field.value.toUpperCase()
    if (field.name === 'BEGIN') {
      if (active) {
        depth++
        if (kind === 'VALARM') active.alarm = true
      } else if (kind === 'VEVENT' || kind === 'VTODO') {
        if (found.length >= 1000) throw new Error('一次最多导入 1,000 项日程，请分批选择。')
        active = { kind, values: new Map(), alarm: false }
        depth = 0
      }
    } else if (active && field.name === 'END') {
      if (depth) depth--
      else if (kind === active.kind) {
        found.push(active)
        active = undefined
      }
    } else if (active && !depth && !active.values.has(field.name)) active.values.set(field.name, field)
  }
  if (active) throw new Error('日历文件末尾不完整，请检查导出结果。')
  if (!found.length) throw new Error('未找到 VEVENT 或 VTODO 日历条目。')
  return found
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
  const task = fresh(read(entry, 'SUMMARY').replace(/\s+/g, ' ') || '未命名日程', start)
  if (end) task.end = readMoment(end)
  else if (start && event && entry.values.has('DURATION'))
    task.end = duration(start, read(entry, 'DURATION'))
  task.details = read(entry, 'DESCRIPTION')
  task.location = read(entry, 'LOCATION') || undefined
  task.zone = first?.params.TZID
  task.uid = read(entry, 'UID') || undefined
  if (task.uid && (task.uid.length > 512 || /[\p{Cc}]/u.test(task.uid))) throw new Error('日历编号无效。')
  const status = read(entry, 'X-LINGYUAN-STATE') || read(entry, 'STATUS')
  if (status === 'COMPLETED' || (!event && entry.values.has('COMPLETED'))) task.state = 'done'
  if (status === 'IN-PROCESS') task.state = 'doing'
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
  return normalize(task)
}
export function parseCalendar(input: string): ImportSet {
  if (input.length > 5 * 1024 * 1024) throw new Error('请选择 5 MiB 以内的日历文件。')
  if (/^METHOD:CANCEL\s*$/im.test(input))
    return { rows: [], issues: ['此日历为取消通知，未导入或删除任何事项。'] }
  const entries = blocks(input)
  const recurring = new Set(
    entries
      .filter(series)
      .map((item) => read(item, 'UID'))
      .filter(Boolean),
  )
  const result: ImportSet = { rows: [], issues: [] }
  let repeats = 0,
    cancelled = 0,
    alarms = 0
  entries.forEach((entry, i) => {
    if (series(entry) || recurring.has(read(entry, 'UID'))) {
      repeats++
      return
    }
    if (read(entry, 'STATUS') === 'CANCELLED') {
      cancelled++
      return
    }
    try {
      const task = parseOne(entry)
      if (entry.alarm) alarms++
      const due = entry.kind === 'VTODO' && entry.values.has('DUE') && entry.values.has('DTSTART')
      result.rows.push({
        task,
        warning: [task.zone ? '已从 ' + task.zone + ' 换算为本地时间' : '', due ? '按截止时间导入' : '']
          .filter(Boolean)
          .join(' · '),
      })
    } catch (error) {
      result.issues.push(
        '第 ' + (i + 1) + ' 项 · ' + (error instanceof Error ? error.message : '格式无法识别。'),
      )
    }
  })
  if (repeats)
    result.issues.unshift('不支持重复规则与例外日期，已跳过 ' + repeats + ' 项；不会把系列误当成单次日程。')
  if (cancelled) result.issues.push('已忽略 ' + cancelled + ' 项已取消日程。')
  if (alarms) result.issues.push('已忽略 ' + alarms + ' 项外部闹钟。需要提醒时请在灵元单独开启。')
  return result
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
  return name + ':' + stamp.replace(/[-:]/g, '')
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

export function calendarText(tasks: Task[], now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lingyuan//Planner//ZH', 'CALSCALE:GREGORIAN']
  for (const task of tasks) {
    const kind = task.start ? 'VEVENT' : 'VTODO'
    lines.push(
      'BEGIN:' + kind,
      'UID:' + escapeText(uid(task)),
      'DTSTAMP:' + utcString(now),
      'LAST-MODIFIED:' + utcString(new Date(task.updated)),
      'SUMMARY:' + escapeText(task.title),
    )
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
    if (task.milestone) lines.push('X-LINGYUAN-MILESTONE:TRUE')
    if (task.checklist.length)
      lines.push(
        'X-LINGYUAN-STEPS:' +
          escapeText(JSON.stringify(task.checklist.map((row) => ({ title: row.title, done: row.done })))),
      )
    lines.push('END:' + kind)
  }
  lines.push('END:VCALENDAR')
  return lines.map(folded).join('\r\n') + '\r\n'
}

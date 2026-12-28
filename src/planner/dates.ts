import type { Schedule, Task } from './contracts'

export const pad = (value: number) => String(value).padStart(2, '0')
export const weekNames = ['一', '二', '三', '四', '五', '六', '日']
export const weekday = (day: string) => weekNames[(dateAt(day).getDay() + 6) % 7]
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const dateKey = (date = new Date()) =>
  [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
export const timeKey = (date: Date) => pad(date.getHours()) + ':' + pad(date.getMinutes())
export const allDay = (value?: string) => !!value && value.length === 10
export const dayOf = (value?: string) => (value ? (allDay(value) ? value : dateKey(new Date(value))) : '')
export const timeOf = (value?: string) => (value && !allDay(value) ? timeKey(new Date(value)) : '')
export const dateAt = (day: string, clock = '12:00') => new Date(day + 'T' + clock)
export const localInstant = (value: string) =>
  allDay(value) ? dateAt(value, '00:00').getTime() : Date.parse(value)
export function dateValid(value: string) {
  return /^(?:[1-9]\d{3})-\d\d-\d\d$/.test(value) && dateKey(dateAt(value)) === value
}
export function timed(day: string, clock: string) {
  if (!dateValid(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock))
    throw new Error('请填写有效的日期和时间。')
  const date = dateAt(day, clock)
  if (dateKey(date) !== day || timeKey(date) !== clock)
    throw new Error('本地时区不存在这个时刻，请选择其他时间。')
  return date.toISOString()
}
export function addDays(day: string, count: number) {
  const date = dateAt(day)
  date.setDate(date.getDate() + count)
  return dateKey(date)
}
export function gap(first: string, last: string) {
  return Math.round((Date.parse(last) - Date.parse(first)) / 86400000)
}
export const monday = (day: string) => addDays(day, -((dateAt(day).getDay() + 6) % 7))
export function monthMove(day: string, n: number) {
  const date = dateAt(day)
  const d = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + n)
  date.setDate(Math.min(d, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
  return dateKey(date)
}
export function calendarDays(day: string, month: boolean) {
  const first = month ? day.slice(0, 8) + '01' : day
  const start = monday(first)
  const count = month ? Math.max(35, Math.ceil(gap(start, monthMove(first, 1)) / 7) * 7) : 7
  return Array.from({ length: count }, (_, i) => addDays(start, i))
}
export function lastDay(task: Schedule) {
  if (!task.end) return dayOf(task.start)
  return allDay(task.end) ? addDays(task.end, -1) : dateKey(new Date(localInstant(task.end) - 1))
}
export const overlaps = (task: Schedule, from: string, to = from) =>
  !!task.start && dayOf(task.start) <= to && lastDay(task) >= from
export function deadline(task: Schedule) {
  if (!task.start) return Infinity
  if (task.end) return localInstant(task.end)
  return allDay(task.start) ? localInstant(addDays(task.start, 1)) : localInstant(task.start)
}
export function reminderAt(task: Task) {
  if (task.remindBefore === undefined || !task.start || task.state === 'done') return Infinity
  const start = allDay(task.start) ? dateAt(task.start, '09:00').getTime() : localInstant(task.start)
  return start - task.remindBefore * 60_000
}
export const overdue = (task: Task, now = Date.now()) => task.state !== 'done' && deadline(task) <= now
export function bucket(task: Task, today: string, now: number) {
  if (task.state === 'done') return 'done'
  if (!task.start) return 'unscheduled'
  if (overdue(task, now)) return 'overdue'
  if (overlaps(task, today)) return 'today'
  return gap(today, dayOf(task.start)) <= 7 ? 'upcoming' : 'later'
}
export const shortDay = (key: string) => Number(key.slice(5, 7)) + '月' + Number(key.slice(8)) + '日'
export const longDay = (key: string) => key.slice(0, 4) + '年' + shortDay(key)
export function dateLabel(task: Schedule, year = false) {
  if (!task.start) return '未排期'
  const first = dayOf(task.start)
  const day = year ? longDay(first) : shortDay(first)
  const primary = [day, timeOf(task.start)].filter(Boolean).join(' ')
  if (!task.end) return primary
  const last = allDay(task.end) ? lastDay(task) : dayOf(task.end)
  const final = [
    first === last ? '' : !year && first.slice(0, 4) === last.slice(0, 4) ? shortDay(last) : longDay(last),
    timeOf(task.end),
  ]
    .filter(Boolean)
    .join(' ')
  return final ? primary + ' – ' + final : primary
}
export function stamp(task: Schedule, on: string) {
  if (!task.start) return '未排期'
  if (allDay(task.start)) return '全天'
  const start = dayOf(task.start)
  const end = dayOf(task.end)
  if (start === on && end === on) return timeOf(task.start) + '–' + timeOf(task.end)
  if (start === on) return timeOf(task.start)
  if (end === on) return '至 ' + timeOf(task.end)
  return '持续中'
}
export function reschedule(task: Task, day?: string): Task {
  if (!day) return { ...task, start: undefined, end: undefined, zone: undefined, remindBefore: undefined }
  if (!dateValid(day)) throw new Error('改期日期无效。')
  const previous = task.start
  if (!previous || allDay(previous))
    return {
      ...task,
      start: day,
      end: previous && task.end ? addDays(day, gap(previous, task.end)) : undefined,
    }
  const start = timed(day, timeOf(previous))
  const end = task.end
    ? new Date(localInstant(start) + localInstant(task.end) - localInstant(previous)).toISOString()
    : undefined
  return { ...task, start, end, zone: undefined }
}

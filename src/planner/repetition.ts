import type { Schedule, Task } from './contracts'
import {
  addDays,
  allDay,
  dateAt,
  dateValid,
  dayOf,
  gap,
  localInstant,
  monthMove,
  timed,
  timeOf,
} from './dates'
import { step } from './tasks'

export const periods = {
  once: '仅这一次',
  daily: '每天',
  weekdays: '周一至周五',
  weekly: '每周',
  alternate: '每两周',
  monthly: '每月同日',
}
export type Period = keyof typeof periods
export const maxCount = 52

/** Expand local wall clock values, never add a fixed number of hours across a DST change.
 * Month arithmetic is always relative to the original date, so Jan 31 -> Feb 28 -> Mar 31. */
export function occurrences(base: Schedule, repeat: Period, count: number): Schedule[] {
  if (repeat === 'once') return [base]
  const first = dayOf(base.start)
  if (!first || !dateValid(first)) throw new Error('请先填写重复日程的开始日期。')
  if (!Number.isInteger(count) || count < 2 || count > maxCount)
    throw new Error('请输入 2 到 ' + maxCount + ' 次，包含首次安排。')
  const weekday = (day: string) => ![0, 6].includes(dateAt(day).getDay())
  if (repeat === 'weekdays' && !weekday(first)) throw new Error('请选择周一至周五中的一天作为开始日期。')
  const offset = base.end ? gap(first, dayOf(base.end)) : 0
  const slots: Schedule[] = [base]
  const instant = (day: string, source: string) => {
    if (!dateValid(day)) throw new Error('重复安排超出日期范围，请减少次数。')
    if (allDay(source)) return day
    const clock = timeOf(source)
    try {
      return timed(day, clock)
    } catch {
      throw new Error(day + ' ' + clock + ' 在本机时区不存在，请调整时间。')
    }
  }
  let day = first
  for (let i = 1; i < count; i++) {
    if (repeat === 'monthly') day = monthMove(first, i)
    else if (repeat === 'weekdays') {
      do {
        day = addDays(day, 1)
      } while (!weekday(day))
    } else day = addDays(day, repeat === 'daily' ? 1 : repeat === 'weekly' ? 7 : 14)
    const start = instant(day, base.start!)
    const end = base.end ? instant(addDays(day, offset), base.end) : undefined
    if (end && localInstant(end) <= localInstant(start))
      throw new Error(day + ' 的结束时间不晚于开始时间，请核对。')
    slots.push({ start, end })
  }
  return slots
}

function interval(slot: Schedule) {
  if (!slot.start || allDay(slot.start)) return
  const from = localInstant(slot.start)
  return { from, to: slot.end ? localInstant(slot.end) : from + 1 }
}

/** All-day dates are not blocked out. Adjacent time ranges may touch. */
export function conflicts(slots: Schedule[], items: Task[], self: string) {
  const existing = items.flatMap((item) => {
    if (item.id === self || item.state === 'done') return []
    const time = interval(item)
    return time ? [{ ...time, title: '《' + item.title + '》' }] : []
  })
  return slots.map((slot, i) => {
    const time = interval(slot)
    if (!time) return
    const row = existing.find((item) => item.from < time.to && time.from < item.to)
    existing.push({ ...time, title: '本次第 ' + (i + 1) + ' 项' })
    return row?.title
  })
}

/** Each occurrence is independently editable, with fresh IDs. Existing links are local only. */
export function copies(base: Task, slots: Schedule[]) {
  const now = Date.now()
  return slots.map((slot, index): Task =>
    index === 0
      ? base
      : {
          ...base,
          id: crypto.randomUUID(),
          start: slot.start,
          end: slot.end,
          zone: undefined,
          uid: undefined,
          state: 'todo',
          completed: undefined,
          created: now,
          updated: now,
          checklist: base.checklist.map((row) => step(row.title)),
        },
  )
}

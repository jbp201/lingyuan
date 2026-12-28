import type { Task, ChecklistRow, TaskState, Priority, PlannerLinks, Change } from './contracts'
import { allDay, dateValid, localInstant } from './dates'

export const states: Record<TaskState, string> = { todo: '待办', doing: '进行中', done: '已完成' }
export const priorities: Record<Priority, string> = { high: '优先', normal: '普通', low: '低优先' }
export const leads = [0, 10, 30, 60, 1440, 4320]
export const leadLabel = (n: number) =>
  n === 0
    ? '到点提醒'
    : n < 60
      ? '提前 ' + n + ' 分钟'
      : n < 1440
        ? '提前 1 小时'
        : '提前 ' + n / 1440 + ' 天'
export const step = (title: string, done = false): ChecklistRow => ({
  id: crypto.randomUUID(),
  title,
  done,
})
export function fresh(title = '', start?: string, links: PlannerLinks = {}): Task {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title,
    start,
    state: 'todo',
    details: '',
    checklist: [],
    priority: 'normal',
    created: now,
    updated: now,
    milestone: false,
    project: links.project,
    thread: links.thread,
    note: links.note,
  }
}
export function finish(task: Task, state: TaskState): Task {
  return { ...task, state, completed: state === 'done' ? (task.completed ?? Date.now()) : undefined }
}
export function rank(a: Task, b: Task) {
  const score = { high: 0, normal: 1, low: 2 }
  return (
    Number(a.state === 'done') - Number(b.state === 'done') ||
    (a.start ? localInstant(a.start) : Infinity) - (b.start ? localInstant(b.start) : Infinity) ||
    score[a.priority] - score[b.priority] ||
    a.created - b.created
  )
}
export function normalize(task: Task): Task {
  const value = task.title.trim()
  if (!value || value.length > 180 || /[\r\n\0]/.test(value))
    throw new Error('事项名称须为一行，最长 180 个字符。')
  if (!Object.hasOwn(states, task.state) || !Object.hasOwn(priorities, task.priority))
    throw new Error('请选择有效的状态和优先级。')
  for (const date of [task.start, task.end]) {
    if (!date) continue
    if (
      !dateValid(date.slice(0, 10)) ||
      !Number.isFinite(localInstant(date)) ||
      (!allDay(date) && !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{3})?)?Z?$/.test(date))
    )
      throw new Error('请填写有效的日程时间。')
  }
  if (
    task.end &&
    (!task.start ||
      allDay(task.end) !== allDay(task.start) ||
      localInstant(task.end) <= localInstant(task.start))
  )
    throw new Error('结束时间需要晚于开始时间。')
  if (task.remindBefore !== undefined && (!task.start || !leads.includes(task.remindBefore)))
    throw new Error('设置提醒前请先选择日期和提前时长。')
  const checklist = task.checklist
    .filter((row) => row.title.trim())
    .map((row) => ({ ...row, title: row.title.trim() }))
  if (checklist.length > 80 || checklist.some((row) => row.title.length > 240))
    throw new Error('一个事项最多 80 个步骤，每步最多 240 个字符。')
  if (task.details.length > 12000 || (task.location?.length ?? 0) > 240)
    throw new Error('说明或地点过长，请缩短后再保存。')
  return finish({ ...task, title: value, checklist }, task.state)
}
export function uid(task: Task) {
  return task.uid ?? task.id + '@lingyuan.local'
}
const contentKey = (task: Task) => {
  const at = task.start && !allDay(task.start) ? localInstant(task.start) : task.start
  return JSON.stringify([
    task.project ?? '',
    task.title.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase(),
    at,
  ])
}
export function duplicates(existing: Task[], items: Task[], ignored?: ReadonlySet<string>) {
  const uids = new Set(existing.map(uid))
  const keys = new Set(existing.map(contentKey))
  return items.map((item) => {
    const name = uid(item),
      key = contentKey(item)
    const conflict = uids.has(name) ? '日历编号已存在' : keys.has(key) ? '同一时间已有同名事项' : ''
    if (!conflict && !ignored?.has(item.id)) {
      uids.add(name)
      keys.add(key)
    }
    return conflict
  })
}
export function staged(rows: Task[]): Change[] {
  return rows.map((task) => ({ next: normalize(task), previous: null }))
}

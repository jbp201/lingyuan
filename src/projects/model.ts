import type { Note, Project, Thread, UiState } from '../core/types'
import type { Task } from '../planner/contracts'
import { gap, dateLabel, dateValid, shortDay, overdue } from '../planner/dates'
import { rank } from '../planner/tasks'
import { latestPlan, summarize, stateLabels } from '../plans/state'
import type { LocalItem } from '../transfer/contracts'

export type Tab = NonNullable<UiState['projectTab']>
export type Category = NonNullable<Project['preset']>
export const projectTypes: Record<
  Category,
  { title: string; starter: string; color: string; goal: string; label: string }
> = {
  thesis: {
    title: '论文与答辩',
    starter: '从选题、证据整理到答辩',
    color: 'indigo',
    label: '研究课题',
    goal: '围绕研究问题梳理依据、方法和局限。写作时区分文献原句、研究数据与个人判断，引用标明出处与页码，缺失的信息列为待核。',
  },
  office: {
    title: '会议与办公',
    starter: '从会前资料到决议跟进',
    color: 'teal',
    label: '会议筹备',
    goal: '围绕会议目标准备通知、材料、纪要与行动清单。保留原始数字和审批状态，每项决议注明负责人、交付物和截止日期，未定事项单列。',
  },
  delivery: {
    title: '研发与交付',
    starter: '从需求、实施到发布复盘',
    color: 'blue',
    label: '版本研发',
    goal: '围绕验收条件拆解需求，保留改动依据和验证结果。把已验证内容、尚未确认的假设、依赖和发布风险分开记录。',
  },
}
export const presets = Object.keys(projectTypes) as Category[]
export const colors: Record<string, string> = {
  indigo: '鸢尾紫',
  teal: '松石绿',
  blue: '湖蓝',
  amber: '琥珀',
  rose: '玫瑰红',
  violet: '藤紫',
  green: '青绿',
}
export const tabs: Record<Tab, string> = {
  overview: '概览',
  tasks: '任务与对话',
  schedule: '日程',
  files: '资料与成果',
}
export function deadlineText(p: Project, today: string) {
  if (p.done) return '已结项'
  if (!p.due || !dateValid(p.due)) return '未设截止日'
  const days = gap(today, p.due)
  if (days === 0) return '今天截止'
  if (days < 0) return '逾期 ' + -days + ' 天'
  if (days < 32) return '还剩 ' + days + ' 天'
  return (today.slice(0, 4) === p.due.slice(0, 4) ? shortDay(p.due) : p.due) + ' 截止'
}
export function outputKeys(threads: Thread[]) {
  const produced = new Map<string, { thread: string; entry: string; title: string }>()
  for (const t of threads) {
    if (t.origin) continue
    for (const m of t.entries) {
      const record = { thread: t.id, entry: m.id, title: t.title }
      for (const file of m.artifacts ?? []) produced.set(file.kind + ':' + file.id, record)
      for (const step of m.steps ?? [])
        if (step.status === 'success' && step.reference && /^(note|board):/.test(step.reference))
          produced.set(step.reference, record)
    }
  }
  return produced
}
const recent = <T extends { updated: number }>(a: T, b: T) => b.updated - a.updated
export function projectSlice(p: Project, threads: Thread[], notes: Note[], tasks: Task[]) {
  const chats = threads.filter((t) => !t.origin && t.project === p.id).sort(recent)
  const pages = notes.filter((n) => n.project === p.id).sort(recent)
  const times = tasks.filter((t) => t.project === p.id).sort(rank)
  const pending = times.filter((t) => t.state !== 'done')
  const finished = times.length - pending.length
  const plans = chats.flatMap((t) =>
    t.entries.flatMap((m) =>
      m.plan ? [{ thread: t, entry: m.id, plan: m.plan, status: summarize(t, m.id, m.plan) }] : [],
    ),
  )
  const next = chats
    .filter((t) => !t.archived)
    .flatMap((t) => {
      const active = latestPlan(t)
      return active ? [{ ...active, thread: t }] : []
    })
  const activity = Math.max(
    p.updated,
    chats[0]?.updated || 0,
    pages[0]?.updated || 0,
    times.reduce((n, t) => Math.max(n, t.updated), 0),
  )
  const alerts = chats.filter(
    (t) => !t.archived && t.entries.some((m) => m.role === 'assistant' && m.state === 'review'),
  )
  const milestones = times
    .filter((t) => t.milestone)
    .sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'))
  return { project: p, chats, pages, times, pending, finished, activity, plans, next, alerts, milestones }
}
export type Space = ReturnType<typeof projectSlice>
export function projectItems(space: Space, inventory: LocalItem[]) {
  const projects = space.project
  const linked = new Set(projects.linked)
  const pinned = new Set(projects.pinnedSources)
  const hidden = new Set(projects.hiddenResults)
  const produced = outputKeys(space.chats)
  const list = inventory.filter(
    (item) =>
      !hidden.has(item.key) &&
      (linked.has(item.key) ||
        pinned.has(item.key) ||
        produced.has(item.key) ||
        item.project === projects.id),
  )
  const valid = new Set(list.map((item) => item.key))
  const unavailable = [...new Set([...linked, ...pinned])].filter((k) => !valid.has(k))
  const fixed = list.filter((item) => pinned.has(item.key))
  const outputs = list.filter((item) => produced.has(item.key))
  return { list, produced, fixed, outputs, unavailable, linked, pinned }
}
export type Shelf = ReturnType<typeof projectItems>
export function projectBrief(
  space: Space,
  shelf: Shelf,
  now: number,
  today: string,
  days: number,
  includeWorks = true,
  includeGoal = true,
) {
  const { project: p, times, plans, pending, finished } = space
  const anchor = new Date(now)
  anchor.setHours(0, 0, 0, 0)
  anchor.setDate(anchor.getDate() - Math.max(0, days - 1))
  const recent = (ts: number) => !days || ts >= anchor.getTime()
  const line = (v: string) => v.replace(/\s+/g, ' ').trim()
  const at = (t: Task) => (t.start ? '（' + dateLabel(t, true) + '）' : '')
  const add = (items: string[], empty: string) =>
    items.length ? items.map((s) => '- ' + s).join('\n') : empty
  return [
    '# ' + line(p.title) + ' · 进度简报',
    today + '　' + (days ? '近 ' + days + ' 天' : '全部记录') + (p.due ? '　目标日 ' + p.due : ''),
    includeGoal && p.goal && '## 项目目标\n\n' + p.goal,
    '## 日程进度',
    '当前已完成 ' +
      finished +
      ' / ' +
      times.length +
      ' 项，未完成 ' +
      pending.length +
      ' 项，其中 ' +
      pending.filter((t) => overdue(t, now)).length +
      ' 项逾期。',
    '## 期间已完成',
    add(
      times
        .filter((t) => t.state === 'done' && recent(t.completed ?? t.updated))
        .sort((a, b) => (b.completed ?? b.updated) - (a.completed ?? a.updated))
        .map((t) => line(t.title) + at(t)),
      '期间暂无已完成的日程记录。',
    ),
    '## 下一步与待确认事项',
    add(
      pending.map(
        (t) =>
          (overdue(t, now) ? '逾期 · ' : t.priority === 'high' ? '优先 · ' : '') +
          line(t.title) +
          at(t) +
          (t.checklist.some((s) => !s.done)
            ? '　待核对　' +
              t.checklist
                .filter((s) => !s.done)
                .map((s) => line(s.title))
                .join('、')
            : ''),
      ),
      '没有未完成的日程。',
    ),
    !!plans.length && '## 任务计划现状',
    !!plans.length &&
      add(
        plans.map((row) => {
          const { finished, total, skipped, next } = row.status
          return (
            line(row.plan.title) +
            '　完成 ' +
            finished +
            ' / ' +
            total +
            (skipped ? '，跳过 ' + skipped + ' 步' : '') +
            (next ? '　' + stateLabels[next.result.state] + ' · ' + line(next.step.title) : '　计划已结束')
          )
        }),
        '',
      ),
    includeWorks && '## 期间更新的作品与资料',
    includeWorks &&
      add(
        shelf.list.filter((i) => recent(i.updated)).map((i) => line(i.title)),
        '期间暂无关联资料更新。',
      ),
  ]
    .filter(Boolean)
    .join('\n\n')
}

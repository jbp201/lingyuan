import type { Tool, ToolArgs, ToolContext } from '../engine'
import { data, scope } from '../core/app'
import {
  dateKey,
  dateLabel,
  dateValid,
  dayOf,
  localInstant,
  localZone,
  overdue,
  overlaps,
  reschedule,
  timed,
  timeOf,
} from './dates'
import type { Change, PlannerLinks, Priority, Task, TaskState } from './contracts'
import { duplicates, finish, fresh, normalize, priorities, rank, states, step } from './tasks'
import { planner, type PlannerStore } from './store'
import { redactShare } from '../sync/wire'

const string = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength })
const value = (input: unknown) => (typeof input === 'string' ? input.trim() : '')
const state = { type: 'string', enum: ['todo', 'doing', 'done'] }
const day = { ...string(10), description: '本机日期 YYYY-MM-DD' }
const schema = (properties: ToolArgs, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
interface Ticket {
  run: string
  call: string
  changes: Change[]
  store: PlannerStore
}

function ensureLinks(links: PlannerLinks) {
  const catalog = data()
  if (links.project && !catalog.projects.some((p) => p.id === links.project))
    throw new Error('关联项目已移除。')
  if (links.note && !catalog.notes.some((p) => p.id === links.note)) throw new Error('关联资料已移除。')
  if (links.thread && !catalog.threads.some((p) => p.id === links.thread))
    throw new Error('关联对话已移除。')
}
function date(input: unknown) {
  const raw = value(input)
  if (raw && !dateValid(raw)) throw new Error('请使用真实日期 YYYY-MM-DD。')
  return raw
}
function amend(input: ToolArgs, known: Task[], links: PlannerLinks): Change {
  const id = value(input.id)
  const original = id
    ? known.find((item) => item.id === id && (!links.project || item.project === links.project))
    : undefined
  if (id && !original) throw new Error('未找到当前范围内的事项。请先查询任务编号。')
  const day = date(input.date),
    time = value(input.time)
  let next = original ? { ...original } : fresh(value(input.title), undefined, links)
  if (input.title !== undefined) next.title = value(input.title)
  if (input.details !== undefined) next.details = value(input.details)
  if (input.priority !== undefined) next.priority = input.priority as Priority
  if (input.state !== undefined) next = finish(next, input.state as TaskState)
  if (input.milestone !== undefined) next.milestone = !!input.milestone
  if (input.unscheduled) {
    if (day || time) throw new Error('取消排期时不应提供日期或时间。')
    next = reschedule(next)
  } else {
    if (day) next = reschedule(next, day)
    if (time) {
      if (!next.start) throw new Error('指定时间时还需提供日期。')
      const start = timed(dayOf(next.start), time)
      const duration =
        next.end && timeOf(next.start) ? localInstant(next.end) - localInstant(next.start) : 0
      if (next.end && !timeOf(next.start)) throw new Error('多日全天事项请在日程界面调整起止时间。')
      next = {
        ...next,
        start,
        end: duration ? new Date(localInstant(start) + duration).toISOString() : undefined,
        zone: undefined,
      }
    }
  }
  if (Array.isArray(input.steps)) {
    const names = input.steps.map(value)
    if (names.some((item) => !item) || new Set(names).size !== names.length)
      throw new Error('步骤名称需要非空且不重复。')
    next.checklist = names.map((title) => next.checklist.find((row) => row.title === title) ?? step(title))
  }
  next = normalize(next)
  if (original && JSON.stringify(original) === JSON.stringify(next))
    throw new Error('《' + next.title + '》没有变化。')
  return { next, previous: original?.updated ?? null }
}
function describe(task: Task) {
  return [
    task.title,
    [dateLabel(task, true), states[task.state], priorities[task.priority], task.milestone ? '里程碑' : '']
      .filter(Boolean)
      .join(' · '),
    task.details,
    ...task.checklist.map((row) => (row.done ? '[x] ' : '[ ] ') + row.title),
  ]
    .filter(Boolean)
    .join('\n')
}
export function plannerTools(owner: string, links: PlannerLinks = {}): Tool[] {
  const tickets = new Map<string, Ticket>()
  const current = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted()
    if (owner !== scope()) throw new Error('账号已切换，日程工具已失效。')
    ensureLinks(links)
    return planner(owner)
  }
  return [
    {
      name: 'query_tasks',
      risk: 'read',
      description:
        '仅当用户明确需要查找已有日程、待办、提醒或排期冲突时使用。普通问答、学习制卡和文稿材料核对不使用。按本机时区、标题、状态或日期筛选，项目对话只查询本项目。指定 id 才返回说明和步骤。有匹配项时由本机用户逐次确认，拒绝后停止查询。',
      parameters: schema({
        id: string(80),
        keyword: string(120),
        from: day,
        to: day,
        state,
        overdue: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 30 },
      }),
      async prepare(args, ctx) {
        const store = current(ctx)
        await store.load()
        const view = store.read()
        if (current(ctx) !== store) throw new Error('会话已过期。')
        const first = date(args.from),
          last = date(args.to)
        if (first && last && first > last) throw new Error('结束日期不能早于开始日期。')
        const q = value(args.keyword).toLowerCase()
        const id = value(args.id)
        const now = Date.now()
        const found = view.items
          .filter(
            (item) =>
              (!id || item.id === id) &&
              (!links.project || links.project === item.project) &&
              (!q || item.title.toLowerCase().includes(q)) &&
              (!args.state || item.state === args.state) &&
              (args.overdue === undefined || overdue(item, now) === args.overdue) &&
              ((!first && !last) || overlaps(item, first || '1000-01-01', last || '9999-12-31')),
          )
          .sort(rank)
        const result = {
          today: dateKey(),
          timeZone: localZone(),
          total: found.length,
          tasks: found.slice(0, Number(args.limit ?? 15)).map((item) => ({
            id: item.id,
            title: item.title,
            schedule: dateLabel(item, true),
            state: item.state,
            priority: item.priority,
            overdue: overdue(item, now),
            project: data().projects.find((p) => p.id === item.project)?.title,
            milestone: item.milestone,
            ...(id && {
              details: item.details,
              steps: item.checklist.map((row) => ({ title: row.title, done: row.done })),
            }),
          })),
        }
        const records = result.tasks
        const version = new Map(found.slice(0, records.length).map((t) => [t.id, t.updated]))
        const output = redactShare(JSON.stringify(result))
        const details = records
          .map((t, i) =>
            [
              String(i + 1) + '. ' + t.title,
              [
                t.schedule,
                states[t.state],
                priorities[t.priority],
                t.overdue ? '已逾期' : '未逾期',
                t.milestone ? '里程碑' : '普通事项',
              ].join(' · '),
              t.project && '所属项目　' + t.project,
              t.details && '说明　' + t.details,
              ...(t.steps || []).map((row) => (row.done ? '☑ ' : '□ ') + row.title),
              '事项编号　' + t.id,
            ]
              .filter(Boolean)
              .join('\n'),
          )
          .join('\n\n')
        return {
          summary: records.length ? '核对 ' + records.length + ' 条本机日程' : '本机日程没有匹配项',
          confirmRead: !!records.length,
          detail: records.length
            ? redactShare(
                [
                  '只在本机确认。允许后，所选模型将收到下方事项、查询日期、时区和匹配数量。已共享对话中的回复可能引用这些信息。',
                  result.today +
                    ' · ' +
                    result.timeZone +
                    ' · 匹配 ' +
                    result.total +
                    ' 条，本次最多提供 ' +
                    records.length +
                    ' 条',
                  details,
                ].join('\n\n'),
              )
            : undefined,
          prepared: { version, output },
        }
      },
      async execute(_, ctx) {
        const view = current(ctx).read()
        const snapshot = ctx.prepared as { version: Map<string, number>; output: string } | undefined
        if (!snapshot || !view.ready) throw Error('请重新发起日程查询。')
        const latest = new Map(view.items.map((t) => [t.id, t.updated]))
        for (const [key, updated] of snapshot.version)
          if (latest.get(key) !== updated) throw Error('这份日程在确认时已有变动，请重新查询。')
        return snapshot.output
      },
    },
    {
      name: 'plan_tasks',
      risk: 'write',
      description:
        '创建灵元本机待办、添加里程碑和步骤，或凭 query_tasks 返回的 id 修改状态、改期。每批须先经用户完整审阅。新建必须有 title，无 date 时未排期，日期按本机时区解释。修改时只提供需改变的字段，steps 会替换原清单。禁止臆造截止日期、重复添加或删除事项。',
      parameters: schema(
        {
          tasks: {
            type: 'array',
            minItems: 1,
            maxItems: 20,
            items: schema({
              id: string(80),
              title: string(180),
              date: day,
              time: { ...string(5), description: '24 小时制 HH:mm' },
              unscheduled: { type: 'boolean' },
              priority: { type: 'string', enum: ['high', 'normal', 'low'] },
              state,
              milestone: { type: 'boolean' },
              details: string(2000),
              steps: { type: 'array', minItems: 1, maxItems: 20, items: string(240) },
            }),
          },
        },
        ['tasks'],
      ),
      async prepare(args, ctx) {
        const store = current(ctx)
        await store.load()
        if (current(ctx) !== store) throw new Error('会话已过期。')
        const { items } = store.read()
        const changes = (args.tasks as ToolArgs[]).map((row) => amend(row, items, links))
        const updates = new Set(changes.map((row) => row.next.id))
        if (updates.size !== changes.length) throw new Error('同一事项的修改请合并到一项。')
        const checked = duplicates(
          items.filter((item) => !updates.has(item.id)),
          changes.map((row) => row.next),
        )
        const conflict = checked.findIndex(Boolean)
        if (conflict >= 0)
          throw new Error(
            '《' + changes[conflict].next.title + '》' + checked[conflict] + '。请先查询现有事项。',
          )
        const project = data().projects.find((row) => row.id === links.project)
        const detail = [
          '本机时区 ' + localZone(),
          project ? '所属项目 · ' + project.title : '',
          ...changes.map(({ next }, index) => {
            const before = items.find((row) => row.id === next.id)
            return [
              String(index + 1) + '. ' + (before ? '修改' : '新增'),
              before ? '原内容\n' + describe(before) + '\n修改后' : '',
              describe(next),
            ]
              .filter(Boolean)
              .join('\n')
          }),
        ]
          .filter(Boolean)
          .join('\n\n')
        if (detail.length > 32000) throw new Error('计划过长，请分批提交以完整审阅。')
        const token = crypto.randomUUID()
        tickets.set(token, { store, run: ctx.runId, call: ctx.callId, changes })
        return {
          summary: '写入本机日程 · ' + changes.length + ' 项',
          detail,
          prepared: token,
          dispose: () => {
            tickets.delete(token)
          },
        }
      },
      async execute(_args, ctx) {
        const store = current(ctx)
        const token = String(ctx.prepared)
        const ticket = tickets.get(token)
        tickets.delete(token)
        if (
          !ticket ||
          ticket.run !== ctx.runId ||
          ticket.call !== ctx.callId ||
          ticket.store !== store ||
          ctx.mode !== 'execute'
        )
          throw new Error('审阅已过期，请重新确认。')
        const written = await store.apply(ticket.changes, ctx.signal)
        return {
          text: JSON.stringify({
            saved: written.map((row) => ({
              id: row.id,
              title: row.title,
              schedule: dateLabel(row, true),
              state: row.state,
            })),
          }),
          reference: 'planner:' + written[0].id,
        }
      },
    },
  ]
}

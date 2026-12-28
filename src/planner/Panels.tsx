import { useMemo, useState, type CSSProperties } from 'react'
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardList,
  Flag,
  ListChecks,
  MapPin,
  Plus,
} from 'lucide-react'
import type { Task, TaskState } from './contracts'
import {
  bucket,
  calendarDays,
  dateLabel,
  dayOf,
  lastDay,
  overdue,
  overlaps,
  shortDay,
  stamp,
  weekday,
  weekNames,
} from './dates'
import { states } from './tasks'
import { drag, drop, type TaskActions } from './actions'

const swatches: Record<string, string> = {
  indigo: '#7468dc',
  violet: '#9d68da',
  rose: '#cb6295',
  green: '#408e58',
  blue: '#4c84d8',
  teal: '#238e80',
  amber: '#bb8840',
}
function color(value?: string) {
  return swatches[value ?? ''] ?? (/^#[\da-f]{6}$/i.test(value ?? '') ? value : 'var(--accent)')
}
type EntryProps = { task: Task; actions: TaskActions; on?: string; card?: boolean }
export function Entry({ task, actions, on, card }: EntryProps) {
  const { now, inspect, options, state, projects } = actions
  const done = task.state === 'done'
  const past = overdue(task, now)
  const project = projects.find((item) => item.id === task.project)
  const progress = task.checklist.filter((row) => row.done).length
  const line = task.priority === 'high' ? 'var(--danger)' : color(project?.color)
  return (
    <article
      className="lyd-entry"
      data-card={!!card}
      data-state={task.state}
      data-id={task.id}
      data-late={past}
      style={{ '--entry-color': line } as CSSProperties}
      {...drag(task)}
    >
      <button
        className="lyd-check"
        aria-label={(done ? '重新打开 ' : '完成 ') + task.title}
        aria-pressed={done}
        onClick={() => state(task, done ? 'todo' : 'done')}
      >
        {done && <Check size={12} strokeWidth={3} />}
      </button>
      <button className="lyd-title" title={task.title} onClick={() => inspect(task)}>
        <strong>
          {task.milestone && <Flag size={13} />}
          <span>{task.title}</span>
        </strong>
        <div className="lyd-row-meta">
          <span className="lyd-date-label">
            {past ? '逾期 · ' : ''}
            {on ? stamp(task, on) : dateLabel(task)}
          </span>
          {project && (
            <span>
              <i style={{ background: color(project.color) }} />
              {project.title}
            </span>
          )}
          {task.priority === 'high' && <span className="danger">优先</span>}
          {!card && task.state === 'doing' && <span className="accent">进行中</span>}
          {task.checklist.length > 0 && (
            <span>
              <ListChecks size={13} />
              {progress}/{task.checklist.length}
            </span>
          )}
          {task.location && (
            <span>
              <MapPin size={12} />
              {task.location}
            </span>
          )}
        </div>
      </button>
      <button
        className="lyd-options"
        aria-label={'调整 ' + task.title}
        title="改期或更新进度"
        onClick={() => options(task)}
      >
        <CalendarClock size={16} />
      </button>
      {card && !!task.checklist.length && (
        <div className="lyd-card-progress">
          <i style={{ width: (progress / task.checklist.length) * 100 + '%' }} />
        </div>
      )}
    </article>
  )
}

function List({
  actions,
  items,
  on,
  card,
}: {
  actions: TaskActions
  items: Task[]
  on?: string
  card?: boolean
}) {
  const [limit, count] = useState(80)
  return (
    <>
      {items.slice(0, limit).map((item) => (
        <Entry key={item.id} task={item} actions={actions} on={on} card={card} />
      ))}
      {items.length > limit && (
        <button className="text-btn lyd-more" onClick={() => count(limit + 80)}>
          再显示 80 项
        </button>
      )}
    </>
  )
}

type AgendaProps = {
  actions: TaskActions
  focus: (day: string) => void
  templates: () => void
  paste: () => void
  filtered: boolean
}
const groups = [
  ['overdue', '已逾期'],
  ['today', '今天'],
  ['upcoming', '未来 7 天'],
  ['unscheduled', '未排期'],
  ['later', '更晚'],
  ['done', '已完成'],
] as const
export function Agenda({ actions, focus, templates, paste, filtered }: AgendaProps) {
  const { tasks, today, now } = actions
  const week = calendarDays(today, false)
  const byGroup = new Map<string, Task[]>()
  for (const task of tasks) {
    const key = bucket(task, today, now)
    const rows = byGroup.get(key) ?? []
    rows.push(task)
    byGroup.set(key, rows)
  }
  const pending = byGroup.get('today')?.length ?? 0
  const late = byGroup.get('overdue')?.length ?? 0
  const complete = tasks.filter((item) => item.state === 'done' && overlaps(item, today)).length
  return (
    <div className="lyd-agenda">
      <div className="lyd-agenda-inner">
        <header className="lyd-today-header">
          <div>
            <h2>
              {shortDay(today)} <small>星期{weekday(today)}</small>
            </h2>
            <p>
              <span>{pending} 项今日待办</span>
              {!!late && <span className="danger">{late} 项逾期</span>}
              {!!complete && <span className="success">{complete} 项已完成</span>}
            </p>
          </div>
          <div className="lyd-week-strip">
            {week.map((key, i) => {
              const n = tasks.filter((item) => item.state !== 'done' && overlaps(item, key)).length
              return (
                <button
                  key={key}
                  onClick={() => focus(key)}
                  data-today={key === today}
                  title={key + ' · ' + n + ' 项安排'}
                  {...drop(tasks, (task) => actions.move(task, key))}
                >
                  <span>{weekNames[i]}</span>
                  <strong>{Number(key.slice(8))}</strong>
                  {!!n && <i />}
                </button>
              )
            })}
          </div>
        </header>
        <button className="lyd-add-line" onClick={() => actions.add(today)}>
          <Plus size={16} />
          添加今天的安排
        </button>
        {groups.map(([key, label]) => {
          const entries = byGroup.get(key)
          if (!entries?.length) return null
          if (key === 'done') entries.sort((a, b) => (b.completed ?? 0) - (a.completed ?? 0))
          return (
            <details
              key={key}
              className="lyd-group"
              open={(key !== 'done' && key !== 'later') || byGroup.size === 1}
              data-group={key}
            >
              <summary>
                <ChevronDown size={14} />
                {label}
                <span>{entries.length}</span>
              </summary>
              <List actions={actions} items={entries} on={key === 'today' ? today : undefined} />
            </details>
          )
        })}
        {!tasks.length &&
          (filtered ? (
            <p className="lyd-caption">当前条件下没有匹配的事项。</p>
          ) : (
            <section className="lyd-empty">
              <div className="lyd-art" aria-hidden>
                <CalendarDays size={30} />
                <i>
                  <Check size={14} />
                </i>
              </div>
              <h3>今天还没有安排</h3>
              <p>从一个截止日期倒排论文、项目或会议的关键步骤，也可以直接粘贴现有清单。</p>
              <div className="row wrap">
                <button className="btn sm" onClick={templates}>
                  <Flag size={15} />
                  里程碑模板
                </button>
                <button className="btn sm" onClick={paste}>
                  <ClipboardList size={15} />
                  粘贴清单
                </button>
              </div>
            </section>
          ))}
      </div>
    </div>
  )
}

function DayPanel({ actions, day }: { actions: TaskActions; day: string }) {
  const items = actions.tasks.filter((task) => overlaps(task, day))
  return (
    <aside className="lyd-day-panel" {...drop(actions.tasks, (task) => actions.move(task, day))}>
      <header>
        <strong>
          {shortDay(day)} · 周{weekday(day)}
        </strong>
        <small>{items.length} 项</small>
        <button
          title={'添加 ' + day + ' 的安排'}
          aria-label="添加所选日期的事项"
          onClick={() => actions.add(day)}
        >
          <Plus size={17} />
        </button>
      </header>
      <div className="lyd-day-items">
        <List items={items} actions={actions} on={day} />
        {!items.length && (
          <button className="lyd-day-empty" onClick={() => actions.add(day)}>
            <Plus size={18} />
            这天暂无安排，添加事项
          </button>
        )}
      </div>
    </aside>
  )
}
type CalendarProps = { actions: TaskActions; day: string; focus: (day: string) => void; month: boolean }
export function Calendar({ actions, day, focus, month }: CalendarProps) {
  const keys = useMemo(() => calendarDays(day, month), [day, month])
  const { tasks, today, projects } = actions
  const byDay = useMemo(() => {
    const days = keys.map(() => [] as Task[])
    for (const task of tasks) {
      if (!task.start) continue
      const from = dayOf(task.start),
        to = lastDay(task)
      if (from > keys[keys.length - 1] || to < keys[0]) continue
      for (let i = 0; i < keys.length; i++) if (keys[i] >= from && keys[i] <= to) days[i].push(task)
    }
    return days
  }, [tasks, keys])
  const heights = { '--weeks': keys.length / 7 } as CSSProperties
  return (
    <div className="lyd-calendar" data-month={month}>
      <section className="lyd-sheet" style={heights}>
        {month && (
          <div className="lyd-week-names">
            {weekNames.map((name) => (
              <span key={name}>周{name}</span>
            ))}
          </div>
        )}
        <div className="lyd-calendar-grid">
          {keys.map((key, i) => {
            const items = byDay[i]
            const shown = month ? 3 : 80
            return (
              <div
                key={key}
                className="lyd-day"
                data-day={key}
                data-current={key === day}
                data-today={key === today}
                data-other={month && key.slice(0, 7) !== day.slice(0, 7)}
                onClick={() => focus(key)}
                {...drop(tasks, (task) => actions.move(task, key))}
              >
                <button
                  className="lyd-day-number"
                  aria-label={key + ' · ' + items.length + ' 项'}
                  onClick={(e) => {
                    e.stopPropagation()
                    focus(key)
                  }}
                >
                  {!month && <small>周{weekday(key)}</small>}
                  <strong>{Number(key.slice(8))}</strong>
                  {month && !!items.length && <small>{items.length}</small>}
                </button>
                <button
                  className="lyd-cell-add"
                  title="添加日程"
                  aria-label={'添加 ' + key}
                  onClick={(e) => {
                    e.stopPropagation()
                    actions.add(key)
                  }}
                >
                  <Plus size={13} />
                </button>
                <div className="lyd-cell-list">
                  {items.slice(0, shown).map((task) => {
                    const project = projects.find((row) => row.id === task.project)
                    const line = overdue(task, actions.now) ? 'var(--danger)' : color(project?.color)
                    return (
                      <button
                        key={task.id}
                        className="lyd-cell-task"
                        {...drag(task)}
                        data-done={task.state === 'done'}
                        style={{ '--entry-color': line } as CSSProperties}
                        title={dateLabel(task) + ' · ' + task.title}
                        onClick={(event) => {
                          event.stopPropagation()
                          focus(key)
                          actions.inspect(task)
                        }}
                      >
                        {!month && <small>{stamp(task, key)}</small>}
                        <span>
                          {task.milestone ? '◆ ' : ''}
                          {task.title}
                        </span>
                      </button>
                    )
                  })}
                  {items.length > shown && <small>+{items.length - shown} 项</small>}
                </div>
                <div className="lyd-dots">
                  {items.slice(0, 3).map((item) => (
                    <i
                      key={item.id}
                      data-past={overdue(item, actions.now)}
                      data-done={item.state === 'done'}
                    />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </section>
      <DayPanel actions={actions} day={day} />
    </div>
  )
}

export function Board({ actions }: { actions: TaskActions }) {
  const [active, set] = useState<TaskState>('todo')
  const columns = (Object.keys(states) as TaskState[]).map((id) => ({
    id,
    label: states[id],
    items: actions.tasks.filter((item) => item.state === id),
  }))
  return (
    <div className="lyd-board">
      <nav>
        {columns.map(({ id, items, label }) => (
          <button key={id} aria-pressed={active === id} onClick={() => set(id)}>
            {label} <small>{items.length}</small>
          </button>
        ))}
      </nav>
      <div className="lyd-board-columns">
        {columns.map(({ id, items, label }) => (
          <section
            className="lyd-column"
            key={id}
            data-stage={id}
            data-active={active === id}
            {...drop(actions.tasks, (task) => actions.state(task, id))}
          >
            <header>
              <i />
              <strong>{label}</strong>
              <small>{items.length}</small>
              <button aria-label={'新增' + label + '事项'} onClick={() => actions.add(undefined, id)}>
                <Plus size={16} />
              </button>
            </header>
            <div className="lyd-cards">
              <List actions={actions} items={items} card />
              <button className="lyd-add-card" onClick={() => actions.add(undefined, id)}>
                <Plus size={15} />
                添加事项
              </button>
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

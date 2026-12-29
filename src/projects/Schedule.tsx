import { useState } from 'react'
import { ArrowRight, CalendarPlus, Check, Flag, ListPlus, MessageSquarePlus, Plus } from 'lucide-react'
import { newChat, openPlan, warn } from '../core/app'
import { drag, drop } from '../planner/actions'
import { fresh, states } from '../planner/tasks'
import { dateLabel, overdue } from '../planner/dates'
import type { PlannerStore, PlannerView } from '../planner/store'
import type { Task, TaskState } from '../planner/contracts'
import { IconButton } from '../ui/primitives'
import { ScheduleRail } from './Visuals'
import type { Space } from './model'

type Props = { space: Space; store: PlannerStore; view: PlannerView }
const columns = Object.keys(states) as TaskState[]
export function taskPrompt(task: Task) {
  return [
    '请协助处理项目日程「' + task.title + '」。',
    task.start && '安排时间　' + dateLabel(task, true),
    task.location && '地点　' + task.location,
    task.details,
    ...task.checklist.map((item) => (item.done ? '已完成　' : '待办　') + item.title),
    '按现有材料说明下一步可交付的内容，列出还需要确认的信息。',
  ]
    .filter(Boolean)
    .join('\n')
}
export function TaskLine({ task, now, store }: { task: Task; now: number; store: PlannerStore }) {
  const [busy, save] = useState(false)
  const toggle = async () => {
    save(true)
    try {
      await store.setState(task, task.state === 'done' ? 'todo' : 'done')
    } catch (e) {
      warn(e)
    } finally {
      save(false)
    }
  }
  return (
    <div className="ly-project-task" data-done={task.state === 'done'}>
      <button
        role="checkbox"
        aria-label={'完成「' + task.title + '」'}
        aria-checked={task.state === 'done'}
        className="ly-project-check"
        onClick={() => void toggle()}
        disabled={busy}
      >
        <span>{task.state === 'done' && <Check size={12} strokeWidth={3} />}</span>
      </button>
      <button className="ly-project-task-text" onClick={() => openPlan({ taskId: task.id })}>
        <b>{task.title}</b>
        <small data-late={overdue(task, now)}>
          {task.milestone && <Flag size={11} />} {overdue(task, now) ? '逾期 · ' : ''}
          {dateLabel(task)}
          {!!task.checklist.length &&
            ' · 清单 ' + task.checklist.filter((c) => c.done).length + '/' + task.checklist.length}
        </small>
      </button>
      <IconButton
        icon={MessageSquarePlus}
        size={16}
        label={'交给灵元「' + task.title + '」'}
        onClick={() => newChat(taskPrompt(task), { project: task.project })}
      />
    </div>
  )
}

export default function Schedule({ space, store, view }: Props) {
  const [text, write] = useState('')
  const [date, pick] = useState('')
  const [saving, save] = useState(false)
  const [flag, mark] = useState(false)
  const { project, times } = space
  const current = project.id
  const add = async () => {
    if (!text.trim() || saving) return
    save(true)
    try {
      await store.save(
        { ...fresh(text.trim(), date || undefined, { project: current }), milestone: flag },
        null,
      )
      write('')
      pick('')
      mark(false)
    } catch (e) {
      warn(e)
    } finally {
      save(false)
    }
  }
  const move = (task: Task, state: TaskState) => {
    if (task.state !== state) void store.setState(task, state).catch(warn)
  }
  return (
    <section>
      <div className="ly-project-heading">
        <h2>
          项目日程 <small>{times.length}</small>
        </h2>
        <div className="row wrap">
          <button
            className="btn sm"
            onClick={() =>
              openPlan({ project: current, preset: project.preset || 'delivery', date: project.due })
            }
          >
            <ListPlus size={16} />
            里程碑模板
          </button>
          <button className="btn sm" onClick={() => openPlan({ project: current })}>
            <CalendarPlus size={16} />
            详细日程
          </button>
        </div>
      </div>
      <form
        className="ly-project-quick"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <input
          aria-label="新增项目待办"
          placeholder="添加待办，按回车保存"
          maxLength={180}
          value={text}
          disabled={saving}
          onChange={(e) => write(e.target.value)}
        />
        <input
          type="date"
          value={date}
          disabled={saving}
          aria-label="待办日期"
          onChange={(e) => pick(e.target.value)}
        />
        <button
          type="button"
          className="text-btn"
          aria-label="设为里程碑"
          title="设为里程碑"
          aria-pressed={flag}
          disabled={saving}
          onClick={() => mark(!flag)}
        >
          <Flag size={16} fill={flag ? 'currentColor' : 'none'} />
          里程碑
        </button>
        <button type="submit" className="btn sm primary" disabled={saving || !text.trim()}>
          <Plus size={15} />
          添加
        </button>
      </form>
      <ScheduleRail space={space} now={view.now} />
      <div className="ly-project-board">
        {columns.map((state) => {
          const list = times.filter((t) => t.state === state)
          return (
            <div key={state} data-stage={state} {...drop(times, (t) => move(t, state))}>
              <h3>
                {states[state]} <small>{list.length}</small>
              </h3>
              {list.map((task) => (
                <article key={task.id} {...drag(task)} data-priority={task.priority}>
                  <TaskLine task={task} now={view.now} store={store} />
                  <div className="ly-project-stage">
                    <select
                      value={state}
                      aria-label={'变更「' + task.title + '」状态'}
                      onChange={(e) => move(task, e.target.value as TaskState)}
                    >
                      {columns.map((stage) => (
                        <option key={stage} value={stage}>
                          {states[stage]}
                        </option>
                      ))}
                    </select>
                    {task.priority === 'high' && <span>优先</span>}
                    <button className="text-btn" onClick={() => openPlan({ taskId: task.id })}>
                      详情
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </article>
              ))}
              {!list.length && <div className="ly-project-well">暂无{states[state]}事项</div>}
            </div>
          )
        })}
      </div>
      <p className="footnote">
        事项和日程待办同步更新。点击「交给灵元」把要求带入新对话，发送前可以修改。项目任务不会随日程打勾自动执行。
      </p>
    </section>
  )
}

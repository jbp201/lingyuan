import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Bell, Check, Flag, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { data, safeError, useData, go, id as requestId } from '../core/app'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import type { Project } from '../core/types'
import type { PlannerProps, Priority, Task, TaskState } from './contracts'
import type { PlannerStore } from './store'
import {
  addDays,
  allDay,
  dateKey,
  dateLabel,
  dayOf,
  localInstant,
  lastDay,
  localZone,
  shortDay,
  timed,
  timeOf,
} from './dates'
import { leadLabel, leads, priorities, staged, states, step } from './tasks'
import { conflicts, copies, occurrences, type Period } from './repetition'
import { RepeatFields, type Preview } from './RepeatFields'
import type { TaskActions } from './actions'

type Close = { close: () => void }
export function ProjectSelect({
  projects,
  id,
  change,
}: {
  projects: Project[]
  id?: string
  change: (id?: string) => void
}) {
  return (
    <select aria-label="归属项目" value={id ?? ''} onChange={(e) => change(e.target.value || undefined)}>
      <option value="">独立事项</option>
      {id && !projects.some((item) => item.id === id) && <option value={id}>原项目已移除</option>}
      {projects.map((item) => (
        <option key={item.id} value={item.id}>
          {item.title}
        </option>
      ))}
    </select>
  )
}

export function ReminderSettings({
  store,
  enabled,
  enableNotifications,
  close,
}: Close & {
  store: PlannerStore
  enabled: boolean
  enableNotifications?: PlannerProps['enableNotifications']
}) {
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const notifications = useData((state) => state.notify)
  const issue = store.read().reminderError
  async function retry() {
    if (busy) return
    wait(true)
    warn('')
    try {
      if (!store.pendingReceipts && enableNotifications && !(await enableNotifications()))
        throw new Error('请先在系统设置中允许通知。')
      if (store.active()) window.dispatchEvent(new Event('lingyuan:retry-reminders'))
    } catch (reason) {
      warn(safeError(reason))
    } finally {
      wait(false)
    }
  }
  async function toggle() {
    wait(true)
    try {
      if (!enabled) {
        if (!notifications) throw new Error('请先在应用设置中打开通知。')
        if (!enableNotifications || !(await enableNotifications()))
          throw new Error('尚未获得设备通知权限。请在系统设置中允许通知后重试。')
      }
      await store.setReminders(!enabled)
      close()
    } catch (reason) {
      warn(safeError(reason))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="本机日程提醒"
      extra="lyd-modal"
      close={() => {
        if (!busy) close()
      }}
      small
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void toggle()}>
            {busy ? <Spinner /> : <Bell size={15} />}
            {enabled ? '关闭日程提醒' : '允许日程提醒'}
          </button>
        </>
      }
    >
      <div className="lyd-guide">
        <p>只提醒单独设置了提前时间的事项。定时事项按开始时间提醒，全天事项按本机上午 9 点提醒。</p>
        <p>仅在灵元运行时有效。系统暂停应用可能延迟通知，恢复时只补发最近一小时内的未提醒事项。</p>
        <p>通知只显示通用提示，点击后返回当前账号的安排。不会将事项上传到外部日历。</p>
        {!notifications && <p className="lyd-notice">应用通知目前已关闭。</p>}
        {enabled && notifications && issue && (
          <div className="lyd-notice" role="status">
            <p>{issue}</p>
            <button className="text-btn" disabled={busy} onClick={() => void retry()}>
              {store.pendingReceipts ? '重试保存记录' : '检查权限并重试'}
            </button>
          </div>
        )}
        {error && <p className="alert-panel">{error}</p>}
      </div>
    </Modal>
  )
}

export function QuickMove({ task, actions, close }: { task: Task; actions: TaskActions } & Close) {
  const [date, pick] = useState(dayOf(task.start) || actions.today)
  const actionsFor = [
    ['今天', actions.today],
    ['明天', addDays(actions.today, 1)],
    ['一周后', addDays(actions.today, 7)],
    ['未排期', ''],
  ]
  return (
    <Modal title="调整安排" hint={task.title} close={close} small extra="lyd-modal">
      <div className="form-stack">
        <div className="field">
          <span>进度</span>
          <div className="lyd-choice">
            {(Object.keys(states) as TaskState[]).map((status) => (
              <button
                key={status}
                aria-pressed={status === task.state}
                onClick={() => {
                  actions.state(task, status)
                  close()
                }}
              >
                {states[status]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>改期</span>
          <div className="lyd-date-choices">
            {actionsFor.map(([name, key]) => (
              <button
                key={name}
                onClick={() => {
                  actions.move(task, key || undefined)
                  close()
                }}
              >
                {name}
                <small>{key ? shortDay(key) : '取消提醒'}</small>
              </button>
            ))}
          </div>
          <div className="lyd-custom-date">
            <input type="date" value={date} onChange={(e) => pick(e.target.value)} aria-label="改期日期" />
            <button
              className="btn primary"
              disabled={!date}
              onClick={() => {
                actions.move(task, date)
                close()
              }}
            >
              移到这天
            </button>
          </div>
        </div>
        <button
          className="text-btn"
          onClick={() => {
            close()
            actions.inspect(task)
          }}
        >
          编辑详情与清单 <ArrowUpRight size={15} />
        </button>
      </div>
    </Modal>
  )
}

interface EditorProps
  extends Pick<PlannerProps, 'openNote' | 'openThread' | 'openProject' | 'ask' | 'renderSharing'>, Close {
  task: Task
  existing: boolean
  projects: Project[]
  enabled: boolean
  reminders: () => void
  store: PlannerStore
  saved: (task: Task, created?: Task[]) => void
}

function values(task: Task) {
  return {
    day: dayOf(task.start),
    clock: timeOf(task.start),
    end: allDay(task.end) ? lastDay(task) : dayOf(task.end),
    until: timeOf(task.end),
  }
}
function schedule(task: Task, next: ReturnType<typeof values>): Task {
  const { day, clock, end, until } = next
  if (!day) return { ...task, start: undefined, end: undefined, zone: undefined, remindBefore: undefined }
  if (JSON.stringify(values(task)) === JSON.stringify(next)) return task
  const start = clock ? timed(day, clock) : day
  if (end && clock && !until) throw new Error('请填写结束时间，或取消设置结束日期。')
  const finish = end ? (clock ? timed(end, until) : addDays(end, 1)) : undefined
  return { ...task, start, end: finish, zone: undefined }
}
export function TaskEditor({
  task,
  projects,
  existing,
  enabled,
  reminders,
  store,
  close,
  saved,
  openProject,
  openNote,
  openThread,
  ask,
  renderSharing,
}: EditorProps) {
  const [draft, update] = useState(task)
  const [dates, set] = useState(() => values(task))
  const [busy, wait] = useState(false)
  const [pending, confirm] = useState<'discard' | 'remove'>()
  const [error, warn] = useState('')
  const [newStep, enter] = useState('')
  const [period, repeat] = useState<Period>('once')
  const [count, adjust] = useState(4)
  const [skipped, exclude] = useState(new Set<string>())
  const eligible = !existing && !!dates.day && draft.state !== 'done'
  const rule = eligible ? period : 'once'
  const items = store.read().items
  const preview = useMemo<Preview>(() => {
    try {
      const first = schedule(task, dates)
      if (first.start && first.end && localInstant(first.end) <= localInstant(first.start))
        throw new Error('结束时间需要晚于开始时间。')
      const slots = occurrences(first, rule, count)
      const included = slots.map((slot, i) => !i || !skipped.has(slot.start!))
      const selected = slots.filter((_, i) => included[i])
      const clashes =
        draft.state === 'done' || !first.start || allDay(first.start)
          ? []
          : conflicts(selected, items, task.id)
      let at = 0
      const rows = slots.map((slot, i) => ({
        slot,
        included: included[i],
        warning: included[i] ? clashes[at++] : undefined,
      }))
      return { rows, selected }
    } catch (reason) {
      return { rows: [], selected: [], error: safeError(reason) }
    }
  }, [task, dates, rule, count, skipped, draft.state, items])
  const field = useRef<HTMLInputElement>(null)
  const today = dateKey()
  const changed =
    rule !== 'once' ||
    !!newStep.trim() ||
    (draft !== task && JSON.stringify(draft) !== JSON.stringify(task)) ||
    JSON.stringify(dates) !== JSON.stringify(values(task))
  const patch = (next: Partial<Task>) => update({ ...draft, ...next })
  const cancel = () => {
    if (!busy) {
      if (changed) confirm('discard')
      else close()
    }
  }
  function newChecklist() {
    if (!newStep.trim()) return
    patch({ checklist: [...draft.checklist, step(newStep.trim())] })
    enter('')
    field.current?.focus()
  }
  async function save() {
    if (busy || preview.error) return
    wait(true)
    warn('')
    try {
      const next = schedule(draft, dates)
      const value = newStep.trim()
        ? { ...next, checklist: [...draft.checklist, step(newStep.trim())] }
        : next
      if (existing) saved(await store.save(value, task.updated))
      else {
        const created = await store.apply(staged(copies(value, preview.selected)))
        saved(created[0], created)
      }
      close()
    } catch (reason) {
      warn(safeError(reason))
    } finally {
      wait(false)
    }
  }
  function move(day: string) {
    if (!day) repeat('once')
    const end =
      dates.end && dates.day && day
        ? addDays(day, Math.round((Date.parse(dates.end) - Date.parse(dates.day)) / 86400000))
        : ''
    set({ ...dates, day, end })
  }
  const related = data()
  const linked = !!(draft.project || draft.thread || draft.note || draft.recording || draft.studyDeck)
  const stale =
    existing && !store.read().items.some((item) => item.id === task.id && item.updated === task.updated)
  const allowReturn = existing && !changed && !stale && !busy
  return (
    <Modal
      title={existing ? '事项详情' : '新建事项'}
      close={cancel}
      extra="lyd-modal"
      foot={
        <>
          {existing && (
            <IconButton icon={Trash2} label="删除事项" disabled={busy} onClick={() => confirm('remove')} />
          )}
          <button className="btn" disabled={busy} onClick={cancel}>
            取消
          </button>
          <button
            className="btn primary"
            data-planner-save=""
            disabled={!draft.title.trim() || busy || stale || !!preview.error}
            onClick={() => void save()}
          >
            {busy ? <Spinner /> : <Check size={15} />}
            {rule === 'once' || !preview.selected.length
              ? '保存'
              : '保存 ' + preview.selected.length + ' 项'}
          </button>
        </>
      }
    >
      <div className="form-stack">
        {stale && (
          <p className="lyd-notice">
            此事项已在其他位置更新或移除。请核对后重新打开，当前草稿未覆盖新版本。
          </p>
        )}
        <input
          className="input lyd-task-input"
          autoFocus={!existing}
          aria-label="事项名称"
          placeholder="要完成什么？"
          maxLength={180}
          value={draft.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
        <div className="lyd-meta-controls">
          <select
            aria-label="任务状态"
            value={draft.state}
            onChange={(e) => {
              if (e.target.value === 'done') repeat('once')
              patch({ state: e.target.value as TaskState })
            }}
          >
            {Object.entries(states).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="优先级"
            value={draft.priority}
            onChange={(e) => patch({ priority: e.target.value as Priority })}
          >
            {Object.entries(priorities).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
          <button aria-pressed={draft.milestone} onClick={() => patch({ milestone: !draft.milestone })}>
            <Flag size={14} />
            里程碑
          </button>
        </div>
        {draft.state === 'done' && draft.completed != null && (
          <span className="footnote">
            完成于 {new Date(draft.completed).toLocaleString('zh-CN', { hour12: false })}
          </span>
        )}
        <div className="field">
          <span>项目</span>
          <ProjectSelect projects={projects} id={draft.project} change={(project) => patch({ project })} />
        </div>
        <div className="field">
          <span>日期与时间</span>
          <div className="lyd-dates">
            <input
              type="date"
              aria-label="开始日期"
              value={dates.day}
              onChange={(e) => move(e.target.value)}
            />
            <input
              type="time"
              aria-label="开始时间"
              disabled={!dates.day}
              value={dates.clock}
              onChange={(e) =>
                set({ ...dates, clock: e.target.value, until: e.target.value ? dates.until : '' })
              }
            />
          </div>
          <div className="lyd-quick">
            <button onClick={() => move(today)}>今天</button>
            <button onClick={() => move(addDays(today, 1))}>明天</button>
            <button onClick={() => move('')}>未排期</button>
            {dates.clock && <button onClick={() => set({ ...dates, clock: '', until: '' })}>全天</button>}
            {dates.day && (
              <button onClick={() => set({ ...dates, end: dates.end ? '' : dates.day, until: '' })}>
                {dates.end ? '移除结束日期' : '添加结束日期'}
              </button>
            )}
          </div>
          {dates.end && (
            <div className="lyd-dates">
              <input
                type="date"
                aria-label="结束日期"
                min={dates.day}
                value={dates.end}
                onChange={(e) => set({ ...dates, end: e.target.value })}
              />
              {dates.clock ? (
                <input
                  type="time"
                  aria-label="结束时间"
                  value={dates.until}
                  onChange={(e) => set({ ...dates, until: e.target.value })}
                />
              ) : (
                <small>含结束当天</small>
              )}
            </div>
          )}
          <small>
            {dates.day && !dates.clock ? '未填时间时按全天安排。' : ''}本机时区 {localZone()}
            {task.zone ? ' · 原日历时区 ' + task.zone : ''}
          </small>
        </div>
        {eligible && (
          <RepeatFields
            period={rule}
            count={count}
            preview={preview}
            change={(value) => {
              repeat(value)
              exclude(new Set())
            }}
            adjust={adjust}
            skip={(key) =>
              exclude((previous) => {
                const next = new Set(previous)
                if (!next.delete(key)) next.add(key)
                return next
              })
            }
          />
        )}
        {preview.error && (
          <p className="alert-panel" role="alert">
            {preview.error}
          </p>
        )}
        {rule === 'once' && preview.rows[0]?.warning && (
          <p className="lyd-notice">与{preview.rows[0].warning}时间重叠。可调整时间或继续保存。</p>
        )}
        {dates.day && (
          <div className="field">
            <span>提醒</span>
            {enabled ? (
              <select
                aria-label="提醒时间"
                value={draft.remindBefore ?? ''}
                onChange={(e) =>
                  patch({ remindBefore: e.target.value === '' ? undefined : Number(e.target.value) })
                }
              >
                <option value="">不提醒</option>
                {leads.map((minutes) => (
                  <option value={minutes} key={minutes}>
                    {leadLabel(minutes)}
                  </option>
                ))}
              </select>
            ) : (
              <button className="text-btn" onClick={reminders}>
                <Bell size={14} />
                开启应用内日程提醒
              </button>
            )}
            <small>{dates.clock ? '按开始时间' : '按当天上午 9 点'}计算，仅灵元运行时可提醒。</small>
          </div>
        )}
        <div className="field">
          <span>
            执行清单 · {draft.checklist.filter((item) => item.done).length}/{draft.checklist.length}
          </span>
          {draft.checklist.map((row, i) => (
            <div key={row.id} className="lyd-step">
              <input
                type="checkbox"
                aria-label={'完成步骤 ' + (i + 1)}
                checked={row.done}
                onChange={() =>
                  patch({
                    checklist: draft.checklist.map((item) =>
                      item.id === row.id ? { ...item, done: !item.done } : item,
                    ),
                  })
                }
              />
              <input
                aria-label={'步骤 ' + (i + 1)}
                value={row.title}
                maxLength={240}
                onChange={(e) =>
                  patch({
                    checklist: draft.checklist.map((item) =>
                      item.id === row.id ? { ...item, title: e.target.value } : item,
                    ),
                  })
                }
              />
              <IconButton
                icon={X}
                label={'移除步骤 ' + (i + 1)}
                size={14}
                onClick={() => patch({ checklist: draft.checklist.filter((item) => item.id !== row.id) })}
              />
            </div>
          ))}
          <div className="lyd-step">
            <input
              ref={field}
              placeholder="添加步骤，回车继续"
              value={newStep}
              maxLength={240}
              onChange={(e) => enter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  newChecklist()
                }
              }}
            />
            <IconButton icon={Plus} label="添加步骤" onClick={newChecklist} disabled={!newStep.trim()} />
          </div>
        </div>
        <label className="field">
          <span>说明</span>
          <textarea
            maxLength={12000}
            rows={3}
            value={draft.details}
            onChange={(e) => patch({ details: e.target.value })}
            placeholder="记录完成标准、会议链接或待核实的信息…"
          />
        </label>
        <label className="field">
          <span>地点</span>
          <input
            value={draft.location ?? ''}
            maxLength={240}
            onChange={(e) => patch({ location: e.target.value })}
          />
        </label>
        {linked && (
          <div className="field">
            <span>关联来源</span>
            <div className="lyd-links">
              {draft.studyDeck && (
                <button
                  disabled={!allowReturn}
                  onClick={() => go('study', { studyRequest: { id: requestId(), deck: draft.studyDeck } })}
                >
                  打开学习卡组 <ArrowUpRight size={13} />
                </button>
              )}
              {draft.recording && (
                <button
                  disabled={!allowReturn}
                  onClick={() =>
                    go('listen', {
                      listenRequest: {
                        id: requestId(),
                        record: draft.recording!.transcript,
                        cue: draft.recording!.cue,
                      },
                    })
                  }
                >
                  回到发言 <ArrowUpRight size={13} />
                </button>
              )}
              {draft.project && openProject && (
                <button
                  disabled={!allowReturn || !projects.some((row) => row.id === draft.project)}
                  onClick={() => openProject(draft.project!)}
                >
                  打开项目 <ArrowUpRight size={13} />
                </button>
              )}
              {draft.thread && openThread && (
                <button
                  disabled={!allowReturn || !related.threads.some((row) => row.id === draft.thread)}
                  onClick={() => openThread(draft.thread!)}
                >
                  原对话 <ArrowUpRight size={13} />
                </button>
              )}
              {draft.note && openNote && (
                <button
                  disabled={!allowReturn || !related.notes.some((row) => row.id === draft.note)}
                  onClick={() => openNote(draft.note!)}
                >
                  来源笔记 <ArrowUpRight size={13} />
                </button>
              )}
            </div>
            {!allowReturn && <small>保存后即可打开关联来源。</small>}
          </div>
        )}
        {allowReturn && ask && (
          <button
            className="text-btn"
            onClick={() =>
              ask(
                '请把本机事项《' +
                  draft.title +
                  '》（编号 ' +
                  draft.id +
                  '，' +
                  dateLabel(draft, true) +
                  '）拆成可执行步骤。先用 query_tasks 核对，只更新此任务的 steps，保留已完成内容。',
              )
            }
          >
            <Sparkles size={15} />
            交给灵元拆解步骤
          </button>
        )}
        {allowReturn && renderSharing?.(task)}
        {error && (
          <p role="alert" className="alert-panel">
            {error}
          </p>
        )}
      </div>
      {pending && (
        <Confirm
          title={pending === 'discard' ? '放弃未保存的修改？' : '删除这项安排？'}
          action={pending === 'discard' ? '放弃修改' : '删除'}
          danger
          close={() => confirm(undefined)}
          confirm={async () => {
            if (pending === 'remove') await store.remove(task)
            close()
          }}
        >
          {pending === 'discard'
            ? '本次填写的内容不会写入日程。'
            : '只移除本机日程和其中的执行清单，不影响关联项目、笔记或对话。'}
        </Confirm>
      )}
    </Modal>
  )
}

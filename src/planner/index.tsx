import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  BellRing,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  FileUp,
  Flag,
  Import,
  Plus,
  Search,
  Share2,
  Undo2,
  X,
} from 'lucide-react'
import { safeError } from '../core/app'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { PlannerLinks, PlannerProps, Task, TaskState, View } from './contracts'
import { usePlanner, type TaskActions } from './actions'
import { Agenda, Board, Calendar } from './Panels'
import { QuickMove, ReminderSettings, TaskEditor } from './TaskDialogs'
import { BulkDialog, type Bulk } from './BulkDialog'
import { addDays, dateKey, dateLabel, dateValid, dayOf, monthMove, overdue, reschedule } from './dates'
import { calendarParts, encodePart, type CalendarPart } from './ical'
import { finish, fresh, rank } from './tasks'
import './planner.css'

export { PlannerCompact } from './PlannerCompact'
export type { PlannerProps, PlannerRequest, PlannerNotice, PlannerCompactProps, Task } from './contracts'
const modes = [
  ['today', '今天'],
  ['week', '周历'],
  ['month', '月历'],
  ['board', '看板'],
] as const
const filters = {
  all: '全部状态',
  pending: '未完成',
  overdue: '已逾期',
  done: '已完成',
  milestone: '里程碑',
}
type Filter = keyof typeof filters
type OpenTask = { task: Task; existing: boolean }
type Note = { message: string; undo?: () => Promise<unknown>; danger?: boolean }
type CalendarBatch = { tasks: Task[]; parts: CalendarPart[]; sent: number[]; date: string }

function Exchange({
  close,
  select,
  tasks,
  saveFile,
  shareFile,
}: Pick<PlannerProps, 'shareFile' | 'saveFile'> & {
  tasks: Task[]
  close: () => void
  select: (kind: Bulk['kind']) => void
}) {
  const [sending, wait] = useState(false)
  const [error, warn] = useState('')
  const [complete, include] = useState(true)
  const [bundle, prepare] = useState<CalendarBatch>()
  const [index, pick] = useState(0)
  const job = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => job.current?.abort(), [])
  const out = bundle?.tasks ?? (complete ? tasks : tasks.filter((task) => task.state !== 'done'))
  async function save(share = false) {
    if (job.current || !out.length) return
    const ctrl = (job.current = new AbortController())
    wait(true)
    warn('')
    try {
      const batch: CalendarBatch = bundle ?? {
        tasks: out,
        parts: await calendarParts(out, ctrl.signal),
        sent: [],
        date: dateKey(),
      }
      ctrl.signal.throwIfAborted()
      const { tasks, parts, date } = batch
      if (parts.length > 1 && !bundle) {
        prepare(batch)
        return
      }
      const bytes = await encodePart(tasks, parts[index], ctrl.signal)
      ctrl.signal.throwIfAborted()
      const perform = share && shareFile ? shareFile : saveFile
      const part =
        parts.length > 1
          ? '-' + String(index + 1).padStart(3, '0') + '-of-' + String(parts.length).padStart(3, '0')
          : ''
      await perform('灵元日程-' + date + part + '.ics', 'text/calendar;charset=utf-8', bytes)
      if (ctrl.signal.aborted) return
      if (parts.length === 1) close()
      else {
        const sent = [...new Set([...batch.sent, index])]
        prepare({ ...batch, sent })
        const next = parts.findIndex((_, i) => !sent.includes(i))
        if (next >= 0) pick(next)
      }
    } catch (reason) {
      if (!ctrl.signal.aborted) warn(safeError(reason))
    } finally {
      job.current = undefined
      wait(false)
    }
  }
  return (
    <Modal
      title="整理与交换"
      close={() => {
        if (!sending) close()
      }}
      extra="lyd-modal"
    >
      <div className="lyd-exchange">
        <button disabled={sending} onClick={() => select('paste')}>
          <ClipboardList size={18} />
          <div>
            <strong>粘贴文字整理</strong>
            <small>按行识别日期、时间、优先级和步骤</small>
          </div>
          <ChevronRight size={16} />
        </button>
        <button disabled={sending} onClick={() => select('file')}>
          <FileUp size={18} />
          <div>
            <strong>导入日历或清单</strong>
            <small>读取 .ics、.txt、.md，保存前可核对</small>
          </div>
          <ChevronRight size={16} />
        </button>
        <button disabled={sending} onClick={() => select('template')}>
          <Flag size={18} />
          <div>
            <strong>从里程碑模板开始</strong>
            <small>论文答辩、项目交付和办公会议</small>
          </div>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="lyd-export">
        <h3>导出日历 · {out.length} 项</h3>
        <p>
          包含当前筛选下的所有日期、标题、地点、说明和步骤。未排期事项以 VTODO
          保存。不会导出关联对话、笔记、账号或本机提醒。
        </p>
        <label className="row">
          <input
            type="checkbox"
            disabled={sending}
            checked={complete}
            onChange={(e) => {
              include(e.target.checked)
              prepare(undefined)
              pick(0)
            }}
          />
          包括已完成的事项
        </label>
        {bundle && (
          <label className="field">
            <span>
              分成 {bundle.parts.length} 份 · 已交给系统 {bundle.sent.length} 份
            </span>
            <select value={index} disabled={sending} onChange={(e) => pick(Number(e.target.value))}>
              {bundle.parts.map((part, i) => (
                <option key={part.from} value={i}>
                  第 {i + 1} 份 · {part.from + 1}–{part.to} 项 · {(part.bytes / 1048576).toFixed(2)} MiB{' '}
                  {bundle.sent.includes(i) ? '✓' : ''}
                </option>
              ))}
            </select>
            <small>每份可单独导入，请依次保存。可选择之前的分包重新导出，重复导入会核对日历编号。</small>
          </label>
        )}
        <div className="row wrap">
          <button className="btn sm primary" disabled={sending || !out.length} onClick={() => void save()}>
            {sending ? <Spinner /> : <Download size={15} />}
            {bundle ? '导出第 ' + (index + 1) + ' 份' : '导出 .ics'}
          </button>
          {shareFile && (
            <button className="btn sm" disabled={sending || !out.length} onClick={() => void save(true)}>
              <Share2 size={15} />
              {bundle ? '分享本份' : '分享日历'}
            </button>
          )}
        </div>
        {error && <p className="alert-panel">{error}</p>}
      </div>
    </Modal>
  )
}

function Panel(props: PlannerProps) {
  const { scope, openThread, openNote, openProject, request, ask, saveFile, shareFile } = props
  const { store, view, projects, today } = usePlanner(scope)
  const [mode, viewAs] = useState<View>('today')
  const [day, choose] = useState(today)
  const [project, filter] = useState('')
  const [query, search] = useState('')
  const [status, restrict] = useState<Filter>('all')
  const [edit, inspect] = useState<OpenTask>()
  const [shift, reslot] = useState<Task>()
  const [reminder, settings] = useState(false)
  const [bulk, prepare] = useState<Bulk>()
  const [exchange, transfer] = useState(false)
  const [note, alert] = useState<Note>()
  const consumed = useRef('')
  const selected = projects.find((row) => row.id === project)
  const links: PlannerLinks = { project: selected?.id }
  const filtered = !!(query || project || status !== 'all')
  const items = useMemo(() => {
    const key = query.trim().toLocaleLowerCase()
    return view.items
      .filter((task) => {
        if (project && (project === '-' ? !!task.project : task.project !== project)) return false
        if ((status === 'done' && task.state !== 'done') || (status === 'pending' && task.state === 'done'))
          return false
        if (
          (status === 'milestone' && !task.milestone) ||
          (status === 'overdue' && !overdue(task, view.now))
        )
          return false
        return (
          !key ||
          [task.title, task.details, task.location, ...task.checklist.map((row) => row.title)]
            .join(' ')
            .toLowerCase()
            .includes(key)
        )
      })
      .sort(rank)
  }, [view.items, view.now, status, project, query])
  function warn(error: unknown) {
    alert({ message: safeError(error), danger: true })
  }
  function reset() {
    search('')
    restrict('all')
    filter('')
  }
  function reveal(task: Task) {
    if (task.start) {
      choose(dayOf(task.start))
      viewAs('month')
    } else viewAs('today')
  }
  useEffect(() => {
    if (!view.ready || !request || request.id === consumed.current) return
    consumed.current = request.id
    inspect(undefined)
    prepare(undefined)
    reslot(undefined)
    settings(false)
    transfer(false)
    reset()
    const linked = { project: request.project, thread: request.thread, note: request.note }
    if (request.project && projects.some((item) => item.id === request.project)) filter(request.project)
    const date = request.date && dateValid(request.date) ? request.date : undefined
    if (request.taskId) {
      const task = view.items.find((item) => item.id === request.taskId)
      if (task) {
        reveal(task)
        inspect({ task, existing: true })
      } else warn('当前账号找不到这项日程，可能已被删除。')
    } else if (request.meeting) prepare({ kind: 'meeting', links: linked, meeting: request.meeting })
    else if (request.file) prepare({ kind: 'file', links: linked, file: request.file })
    else if (request.preset) prepare({ kind: 'template', links: linked, preset: request.preset })
    else if (request.text && request.title === undefined)
      prepare({ kind: 'paste', links: linked, source: request.text })
    else if (request.title !== undefined || request.note || request.thread)
      inspect({
        task: {
          ...fresh(request.title ?? '', date ?? (request.recording ? undefined : today), linked),
          details: request.text ?? '',
          recording: request.recording,
          studyDeck: request.studyDeck,
        },
        existing: false,
      })
    else if (date) {
      choose(date)
      viewAs('month')
    } else viewAs('today')
    props.onConsumed?.()
  }, [request, projects, today, view.items, view.ready])
  useEffect(() => {
    if (!note || note.danger) return
    const timer = setTimeout(() => alert(undefined), note.undo ? 8000 : 3500)
    return () => clearTimeout(timer)
  }, [note])
  function setMode(next: View) {
    if (next === 'today') choose(today)
    viewAs(next)
  }
  function newTask(date?: string, state: TaskState = 'todo') {
    inspect({ task: finish(fresh('', date, links), state), existing: false })
  }
  async function change(before: Task, next: Task, message: string) {
    try {
      const saved = await store.save(next, before.updated)
      alert({ message, undo: () => store.save(before, saved.updated) })
    } catch (reason) {
      warn(reason)
    }
  }
  function move(task: Task, key?: string) {
    if ((key ?? '') === dayOf(task.start)) return
    try {
      const shifted = reschedule(task, key)
      void change(task, shifted, '已改为 ' + dateLabel(shifted))
    } catch (reason) {
      warn(reason)
    }
  }
  const actions: TaskActions = {
    now: view.now,
    today,
    tasks: items,
    projects,
    move,
    add: newTask,
    inspect: (task) => inspect({ task, existing: true }),
    options: reslot,
    state: (task, state) => {
      if (task.state !== state)
        void change(
          task,
          finish(task, state),
          state === 'done' ? '已完成《' + task.title + '》' : '已更新进度',
        )
    },
  }
  function load(kind: Bulk['kind']) {
    transfer(false)
    prepare({ kind, links })
  }
  const calendar = mode === 'month' || mode === 'week'
  const jump = (delta: number) => choose(mode === 'month' ? monthMove(day, delta) : addDays(day, delta * 7))
  if (!view.ready)
    return (
      <div className="lyd-rest">
        {view.error ? (
          <>
            <p>{view.error}</p>
            <button className="btn" onClick={() => void store.load().catch(warn)}>
              重试读取
            </button>
          </>
        ) : (
          <>
            <Spinner />
            正在读取本机日程…
          </>
        )}
      </div>
    )
  return (
    <div className="lyd-root" data-planner="" data-layout={props.layout ?? 'auto'}>
      <header className="lyd-head">
        <span className="lyd-icon">
          <CalendarDays size={18} />
        </span>
        <h2>日程与待办</h2>
        <nav className="lyd-modes" aria-label="切换日程视图">
          {modes.map(([id, label]) => (
            <button key={id} aria-pressed={mode === id} data-planner-mode={id} onClick={() => setMode(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="lyd-actions">
          <IconButton icon={Flag} label="里程碑模板" onClick={() => load('template')} />
          <IconButton icon={Import} label="批量整理和导出" onClick={() => transfer(true)} />
          <IconButton
            icon={view.reminders ? BellRing : Bell}
            label={view.reminderError ? '日程提醒 · 需要重试' : '日程提醒'}
            active={view.reminders}
            onClick={() => settings(true)}
          />
          <button
            className="btn sm primary"
            aria-label="新建事项"
            onClick={() => newTask(calendar ? day : mode === 'board' ? undefined : today)}
          >
            <Plus size={16} />
            新建
          </button>
        </div>
      </header>
      <div className="lyd-filter">
        {calendar && (
          <div className="lyd-switch-date">
            <IconButton
              label={mode === 'month' ? '上个月' : '上一周'}
              icon={ChevronLeft}
              size={16}
              onClick={() => jump(-1)}
            />
            <label title="选择日期">
              <strong>
                {day.slice(0, 4)}年 {Number(day.slice(5, 7))}月
              </strong>
              <input
                type="date"
                value={day}
                aria-label="当前日期"
                onChange={(e) => {
                  if (dateValid(e.target.value)) choose(e.target.value)
                }}
              />
            </label>
            <IconButton
              label={mode === 'month' ? '下个月' : '下一周'}
              icon={ChevronRight}
              size={16}
              onClick={() => jump(1)}
            />
            <button className="lyd-today" onClick={() => choose(today)}>
              回到今天
            </button>
          </div>
        )}
        <div className="lyd-filter-controls">
          <select aria-label="项目筛选" value={project} onChange={(e) => filter(e.target.value)}>
            <option value="">全部项目</option>
            <option value="-">独立事项</option>
            {projects.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title}
              </option>
            ))}
          </select>
          <select aria-label="进度筛选" value={status} onChange={(e) => restrict(e.target.value as Filter)}>
            {Object.entries(filters).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <label className="lyd-search">
            <Search size={14} />
            <input
              type="search"
              aria-label="查找日程"
              placeholder="查找日程"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {filtered && <IconButton icon={X} label="清除筛选" size={14} onClick={reset} />}
        </div>
        {!calendar && (
          <button className="lyd-arrange" onClick={() => load(selected?.due ? 'template' : 'paste')}>
            {selected?.due ? (
              <>
                <Flag size={14} />按 {selected.due} 倒排
              </>
            ) : (
              <>
                <ClipboardList size={14} />
                粘贴整理
              </>
            )}
          </button>
        )}
      </div>
      {mode === 'today' ? (
        <Agenda
          actions={actions}
          focus={(key) => {
            choose(key)
            viewAs('week')
          }}
          templates={() => load('template')}
          paste={() => load('paste')}
          filtered={filtered}
        />
      ) : mode === 'board' ? (
        <Board actions={actions} />
      ) : (
        <Calendar actions={actions} month={mode === 'month'} day={day} focus={choose} />
      )}
      {note && (
        <div className="lyd-toast" data-error={!!note.danger} role={note.danger ? 'alert' : 'status'}>
          <span>{note.message}</span>
          {note.undo && (
            <button
              onClick={() => {
                alert(undefined)
                void note.undo?.().catch(warn)
              }}
            >
              <Undo2 size={14} />
              撤销
            </button>
          )}
          <button onClick={() => alert(undefined)} aria-label="关闭提示">
            <X size={14} />
          </button>
        </div>
      )}
      {exchange && (
        <Exchange
          close={() => transfer(false)}
          select={load}
          tasks={items}
          saveFile={saveFile}
          shareFile={shareFile}
        />
      )}
      {bulk && (
        <BulkDialog
          plan={bulk}
          store={store}
          items={view.items}
          projects={projects}
          close={() => prepare(undefined)}
          done={(entries) => {
            reset()
            reveal(entries[0])
            alert({
              message: '已添加 ' + entries.length + ' 项安排',
              undo: () => store.removeBatch(entries),
            })
          }}
        />
      )}
      {edit && (
        <TaskEditor
          {...edit}
          key={edit.task.id}
          store={store}
          projects={projects}
          enabled={view.reminders}
          close={() => inspect(undefined)}
          reminders={() => settings(true)}
          openThread={openThread}
          openNote={openNote}
          openProject={openProject}
          ask={ask}
          renderSharing={props.renderSharing}
          saved={(task, created) => {
            if (calendar && task.start) choose(dayOf(task.start))
            alert({
              message:
                created && created.length > 1
                  ? '已创建 ' + created.length + ' 项独立安排'
                  : '已保存《' + task.title + '》',
              undo: created ? () => store.removeBatch(created) : undefined,
            })
          }}
        />
      )}
      {shift && <QuickMove task={shift} actions={actions} close={() => reslot(undefined)} />}
      {reminder && (
        <ReminderSettings
          store={store}
          enabled={view.reminders}
          enableNotifications={props.enableNotifications}
          close={() => settings(false)}
        />
      )}
    </div>
  )
}
export default function Planner(props: PlannerProps) {
  return <Panel key={props.scope} {...props} />
}

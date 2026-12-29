import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, FileUp, Flag, Plus } from 'lucide-react'
import type { Project } from '../core/types'
import { safeError, openPlan } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import { addDays, dateKey, dateLabel, dateValid, dayOf, localZone, reschedule } from './dates'
import { buildPlan, fromText, milestones } from './bulk'
import { duplicates, staged } from './tasks'
import { ProjectSelect } from './TaskDialogs'
import { parseCalendar, readCalendar } from './ical'
import type { PlannerStore } from './store'
import type { Candidate, ImportSet, MilestonePreset, PlannerLinks, Task } from './contracts'

export type Bulk = {
  kind: 'paste' | 'template' | 'file' | 'meeting'
  meeting?: ImportSet
  links: PlannerLinks
  source?: string
  preset?: MilestonePreset
  file?: { name: string; bytes: Uint8Array }
}
interface Props {
  plan: Bulk
  store: PlannerStore
  items: Task[]
  projects: Project[]
  close: () => void
  done: (tasks: Task[]) => void
}
const pageSize = 50
export function BulkDialog({ plan, store, items, projects, close, done }: Props) {
  const [project, choose] = useState(plan.links.project)
  const [text, write] = useState(plan.source ?? '')
  const [preset, pick] = useState<MilestonePreset>(plan.preset ?? 'thesis')
  const [period, days] = useState(milestones[preset].duration)
  const due = (id?: string) => projects.find((row) => row.id === id)?.due
  const [anchor, when] = useState(due(project) || addDays(dateKey(), period))
  const [source, select] = useState<File | Bulk['file']>(plan.file)
  const meeting = plan.kind === 'meeting'
  const [batch, set] = useState<ImportSet | undefined>(plan.meeting)
  const [excluded, skip] = useState(
    () => new Set(plan.meeting?.rows.filter((c) => c.needsReview).map((c) => c.task.id)),
  )
  const [batchDay, setDay] = useState('')
  const [error, warn] = useState('')
  const [busy, work] = useState(false)
  const [progress, report] = useState<number>()
  const [page, turn] = useState(0)
  const reading = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => reading.current?.abort(), [])
  const template = plan.kind === 'template'
  const typing = plan.kind === 'paste'
  const rows = useMemo(
    () => batch?.rows.map((row) => ({ ...row.task, ...plan.links, project })) ?? [],
    [batch, project, plan],
  )
  const prior = useMemo(() => {
    const map = new Map<string, string>()
    if (meeting)
      for (const t of items) if (t.recording) map.set(t.recording.transcript + '/' + t.recording.cue, t.id)
    return rows.map((t) =>
      t.recording ? map.get(t.recording.transcript + '/' + t.recording.cue) : undefined,
    )
  }, [items, rows, meeting])
  const blocked = useMemo(() => {
    const ignored = new Set(excluded)
    for (const [i, t] of rows.entries()) if (prior[i]) ignored.add(t.id)
    return duplicates(items, rows, ignored).map((v, i) => (prior[i] ? '这段发言已经有待办' : v))
  }, [items, rows, excluded, prior])
  const selected = rows.filter((task, i) => !blocked[i] && !excluded.has(task.id))
  const pages = Math.ceil(rows.length / pageSize)
  const offset = page * pageSize
  function cancel() {
    if (reading.current) reading.current.abort()
    else if (!busy) close()
  }
  async function prepare() {
    if (busy) return
    work(true)
    warn('')
    try {
      let result: ImportSet
      if (template) result = buildPlan(preset, anchor, period)
      else if (typing) result = fromText(text)
      else {
        if (!source) throw new Error('请先选择文件。')
        const input = source instanceof File ? source : source.bytes
        if (
          /\.(ics|ical)$/i.test(source.name) ||
          (source instanceof File && source.type === 'text/calendar')
        ) {
          const controller = (reading.current = new AbortController())
          report(0)
          result = await readCalendar(input, controller.signal, report)
          controller.signal.throwIfAborted()
        } else {
          const length = input instanceof File ? input.size : input.length
          if (length > 5 * 1024 * 1024) throw new Error('文本清单不能超过 5 MiB，日历请使用 .ics 后缀。')
          const content = input instanceof File ? await input.text() : new TextDecoder().decode(input)
          result = /BEGIN:VCALENDAR/i.test(content) ? parseCalendar(content) : fromText(content)
        }
      }
      if (!store.active()) return
      if (!result.rows.length && !result.issues.length) throw new Error('没有识别出事项，请检查内容。')
      turn(0)
      set(result)
      skip(new Set())
    } catch (reason) {
      if (!reading.current?.signal.aborted) warn(safeError(reason))
    } finally {
      reading.current = undefined
      report(undefined)
      work(false)
    }
  }
  function revise(index: number, edit: (row: Candidate) => Candidate) {
    if (!batch) return
    try {
      set({ ...batch, rows: batch.rows.map((row, i) => (i === index ? edit(row) : row)) })
    } catch (reason) {
      warn(safeError(reason))
    }
  }
  async function save() {
    if (!selected.length || busy) return
    work(true)
    warn('')
    try {
      const entries = await store.apply(staged(selected))
      done(entries)
      close()
    } catch (reason) {
      warn(safeError(reason))
    } finally {
      work(false)
    }
  }
  const available = rows.length - blocked.filter(Boolean).length
  return (
    <Modal
      title={
        meeting
          ? '核对会议待办'
          : batch
            ? '核对待添加事项'
            : template
              ? '里程碑模板'
              : typing
                ? '粘贴整理'
                : '导入日历与清单'
      }
      hint={
        meeting
          ? '未核对的发言默认不选。没有明确年月日的期限会保留原话，请核对后自行排期。'
          : batch
            ? '可修改名称和日期。重复项自动跳过，现有日程保持不变。'
            : template
              ? '从目标日期往前排期，所有步骤均可在保存后编辑。'
              : typing
                ? '每行一个事项，缩进内容作为执行步骤。仅用本机规则整理。'
                : '支持 .ics 日历和 UTF-8 清单。不会执行邀请、脚本或外部闹钟。'
      }
      close={cancel}
      wide={!!batch}
      extra="lyd-modal"
      foot={
        <>
          <button
            className="btn"
            disabled={busy && progress == null}
            onClick={() => {
              if (batch && !meeting) {
                set(undefined)
                warn('')
              } else cancel()
            }}
          >
            {batch && !meeting ? '返回调整' : progress != null ? '停止读取' : '取消'}
          </button>
          {batch ? (
            <button
              className="btn primary"
              data-planner-import=""
              disabled={busy || !selected.length}
              onClick={() => void save()}
            >
              {busy ? <Spinner /> : <Plus size={15} />}添加 {selected.length} 项
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={busy || (!template && (typing ? !text.trim() : !source))}
              onClick={() => void prepare()}
            >
              {busy ? <Spinner /> : <CalendarDays size={15} />}
              {progress != null ? '读取 ' + progress + '%' : '预览安排'}
            </button>
          )}
        </>
      }
    >
      <div className="form-stack">
        {!batch && template && (
          <>
            <div className="lyd-plans">
              {(Object.keys(milestones) as MilestonePreset[]).map((key) => {
                const item = milestones[key]
                return (
                  <button
                    key={key}
                    aria-pressed={key === preset}
                    onClick={() => {
                      pick(key)
                      days(item.duration)
                      when(due(project) || addDays(dateKey(), item.duration))
                    }}
                  >
                    <Flag size={16} />
                    <span>{item.title}</span>
                    <small>{item.items.length} 项</small>
                  </button>
                )
              })}
            </div>
            <div className="field-pair">
              <label className="field">
                <span>
                  {preset === 'thesis' ? '答辩日期' : preset === 'office' ? '会议日期' : '交付日期'}
                </span>
                <input type="date" value={anchor} onChange={(event) => when(event.target.value)} />
              </label>
              <label className="field">
                <span>提前天数</span>
                <input
                  type="number"
                  min={1}
                  max={1100}
                  value={period || ''}
                  onChange={(e) => days(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="lyd-milestones">
              {milestones[preset].items.map(([, title]) => (
                <span key={title}>{title}</span>
              ))}
            </div>
          </>
        )}
        {!batch && typing && (
          <>
            <label className="field">
              <span>计划清单</span>
              <textarea
                rows={8}
                maxLength={120000}
                placeholder={
                  '明天 14:30 整理研究资料\n  - 核对文献原文\n  - 更新表格\n! 下周三 提交初稿\n[ ] 联系参会人员'
                }
                value={text}
                onChange={(e) => write(e.target.value)}
              />
              <small>
                支持年/月/日、今天、明天、周五、下周三、14:30。开头用 ! 标优先，用 [x]
                标完成。没有日期的内容进入未排期。
              </small>
            </label>
          </>
        )}
        {!batch && !template && !typing && (
          <>
            <label className="lyd-file-pick">
              <FileUp size={22} />
              <strong>{source?.name ?? '选择 .ics、.txt 或 .md 文件'}</strong>
              <small>日历 32 MiB 以内 · 清单 5 MiB 以内</small>
              <input
                type="file"
                hidden
                disabled={busy}
                accept=".ics,.ical,.txt,.md,text/calendar"
                onChange={(event) => select(event.currentTarget.files?.[0])}
              />
            </label>
            <p className="footnote">
              带时区的记录换算到 {localZone()}，全天记录保留日期。暂不支持重复规则，预览会说明跳过的条目。
            </p>
          </>
        )}
        <div className="field">
          <span>归属项目</span>
          <ProjectSelect
            id={project}
            projects={projects}
            change={(id) => {
              choose(id)
              if (template && !batch && due(id)) when(due(id)!)
            }}
          />
        </div>
        {batch && (
          <>
            {meeting && (
              <div className="lyd-meeting-batch">
                <label>
                  统一补日期
                  <input
                    type="date"
                    className="input"
                    value={batchDay}
                    onChange={(e) => setDay(e.target.value)}
                  />
                </label>
                <button
                  className="btn sm"
                  disabled={!dateValid(batchDay) || !selected.some((row) => !row.start) || busy}
                  onClick={() => {
                    const ids = new Set(selected.filter((row) => !row.start).map((t) => t.id))
                    set({
                      ...batch,
                      rows: batch.rows.map((v) =>
                        ids.has(v.task.id) ? { ...v, task: reschedule(v.task, batchDay) } : v,
                      ),
                    })
                  }}
                >
                  只填已选的空日期
                </button>
              </div>
            )}
            {!!batch.issues.length && (
              <div className="lyd-notice">
                {batch.issues.slice(0, 6).map((message, i) => (
                  <div key={i}>{message}</div>
                ))}
                {batch.issues.length > 6 && <div>另有 {batch.issues.length - 6} 条导入提示。</div>}
              </div>
            )}
            <div className="lyd-verify">
              <span>
                已选 {selected.length} / {rows.length} · 跳过重复 {rows.length - available}
              </span>
              <button
                className="text-btn"
                onClick={() =>
                  skip(selected.length === available ? new Set(rows.map((task) => task.id)) : new Set())
                }
              >
                {selected.length === available ? '取消全选' : '全选可添加项'}
              </button>
            </div>
            {pages > 1 && (
              <nav className="lyd-pager" aria-label="日程导入分页">
                <button className="btn sm" disabled={!page} onClick={() => turn(page - 1)}>
                  上一页
                </button>
                <select
                  className="input"
                  aria-label="预览页码"
                  value={page}
                  onChange={(event) => turn(Number(event.target.value))}
                >
                  {Array.from({ length: pages }, (_, n) => (
                    <option key={n} value={n}>
                      第 {n + 1} / {pages} 页
                    </option>
                  ))}
                </select>
                <button className="btn sm" disabled={page + 1 >= pages} onClick={() => turn(page + 1)}>
                  下一页
                </button>
              </nav>
            )}
            <div className="lyd-imports" key={page}>
              {rows.slice(offset, offset + pageSize).map((row, n) => {
                const i = offset + n
                return (
                  <div key={row.id} data-conflict={!!blocked[i]}>
                    <input
                      type="checkbox"
                      aria-label={'导入 ' + row.title}
                      checked={!blocked[i] && !excluded.has(row.id)}
                      disabled={!!blocked[i]}
                      onChange={(event) => {
                        const next = new Set(excluded)
                        if (event.target.checked) next.delete(row.id)
                        else next.add(row.id)
                        skip(next)
                      }}
                    />
                    <div>
                      <input
                        className="lyd-import-name"
                        aria-label={'第 ' + (i + 1) + ' 项名称'}
                        maxLength={180}
                        value={row.title}
                        onChange={(event) =>
                          revise(i, (prior) => ({
                            ...prior,
                            task: { ...prior.task, title: event.target.value },
                          }))
                        }
                      />
                      <small>
                        {blocked[i] ||
                          [
                            dateLabel(row, true),
                            row.state === 'done' && row.completed != null
                              ? '已完成 · ' + new Date(row.completed).toLocaleDateString('zh-CN')
                              : '',
                            row.checklist.length ? row.checklist.length + ' 步' : '',
                            batch.rows[i].warning,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                      </small>
                      {meeting && (
                        <details>
                          <summary>查看原话和来源</summary>
                          <p className="lyd-source-detail">{row.details}</p>
                          {prior[i] && (
                            <button className="text-btn" onClick={() => openPlan({ taskId: prior[i] })}>
                              打开已有待办
                            </button>
                          )}
                        </details>
                      )}
                      {!!row.checklist.length && (
                        <details>
                          <summary>执行步骤</summary>
                          {row.checklist.map((step) => (
                            <p key={step.id}>
                              {step.done ? '☑ ' : '□ '}
                              {step.title}
                            </p>
                          ))}
                        </details>
                      )}
                    </div>
                    <input
                      aria-label={'第 ' + (i + 1) + ' 项日期'}
                      type="date"
                      value={dayOf(row.start)}
                      onChange={(event) => {
                        const day = event.target.value
                        if (!day || dateValid(day))
                          revise(i, (prior) => ({ ...prior, task: reschedule(prior.task, day) }))
                      }}
                    />
                  </div>
                )
              })}
            </div>
          </>
        )}
        {error && (
          <p className="alert-panel" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

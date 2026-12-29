import { useMemo, useState } from 'react'
import { Check, ChevronDown, CalendarClock } from 'lucide-react'
import { data, id, scope, safeError, saveLocal, toast, update, useData, warn } from '../core/app'
import { bindingProblem, useAccount } from '../core/models'
import type { Project } from '../core/types'
import { routeOption } from '../plans/actors'
import { buildPlan, milestones } from '../planner/bulk'
import { addDays, dateKey, dateValid, gap, shortDay } from '../planner/dates'
import { planner } from '../planner/store'
import { staged } from '../planner/tasks'
import { Field, Modal, Spinner, Toggle, errorCaption } from '../ui/primitives'
import { colors, presets, projectTypes, type Category } from './model'
import { activeProject, changeProject, openSpace } from './actions'
import { ProjectBadge } from './Visuals'

export function newProject(preset?: Category): Project {
  const created = Date.now()
  const info = preset && projectTypes[preset]
  return {
    id: id(),
    created,
    updated: created,
    preset,
    title: '',
    color: info?.color || 'indigo',
    goal: info?.goal || '',
    due: preset ? addDays(dateKey(), milestones[preset].duration) : undefined,
  }
}
export default function Editor({
  initial,
  editing,
  close,
}: {
  initial: Project
  editing: boolean
  close: () => void
}) {
  const [form, set] = useState(initial)
  const [auto, schedule] = useState(!editing && !!initial.preset)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const bindings = useData((s) => s.bindings)
  const snapshot = useAccount((s) => s.snapshot)
  const patch = (part: Partial<Project>) => {
    set({ ...form, ...part })
    fail('')
  }
  const changeType = (value: Category | undefined) => {
    const prevGoal = form.preset && projectTypes[form.preset].goal
    const type = newProject(value)
    const useSample = !editing && (!form.goal.trim() || form.goal === prevGoal)
    const defaultDate =
      !form.due || (!!form.preset && form.due === addDays(dateKey(), milestones[form.preset].duration))
    patch({
      preset: value,
      ...(!editing ? { color: type.color } : {}),
      ...(defaultDate && !editing ? { due: type.due } : {}),
      ...(useSample ? { goal: type.goal } : {}),
    })
    if (!editing) schedule(!!value)
  }
  const days = form.due ? gap(dateKey(), form.due) : NaN
  const withPlan = !!(form.preset && auto && !editing)
  const scheduleValid = !!form.due && dateValid(form.due) && days >= 1 && days <= 1100
  const rows = useMemo(
    () =>
      withPlan && scheduleValid
        ? buildPlan(form.preset!, form.due!, days).rows.map((r) => ({ ...r.task, project: form.id }))
        : [],
    [withPlan, scheduleValid, form.preset, form.due, days, form.id],
  )
  const save = async () => {
    const owner = scope()
    if (busy || !form.title.trim()) return
    if (form.due && !dateValid(form.due)) return fail('请核对目标日。')
    if (withPlan && !rows.length) return fail('请将目标日设为明天起的 1,100 天内，或关闭自动排期。')
    saving(true)
    fail('')
    try {
      const title = form.title.trim()
      const fields = {
        title,
        goal: form.goal.trim(),
        due: form.due || undefined,
        chatBinding: form.chatBinding,
        searchNotes: !!form.searchNotes,
        preset: form.preset,
        color: form.color,
      }
      if (editing) {
        if (activeProject(form.id).updated !== initial.updated)
          throw Error('项目已更新，请重新打开后核对。')
        changeProject(form.id, fields)
      } else {
        if (data().projects.some((p) => p.id === form.id)) throw Error('项目已创建，请打开项目核对。')
        if (rows.length) await planner(owner).apply(staged(rows))
        if (owner !== scope()) return
        update((s) => ({ projects: [{ ...form, ...fields, updated: Date.now() }, ...s.projects] }))
      }
      void saveLocal().catch(warn)
      if (!editing) openSpace(form.id)
      close()
      if (rows.length) toast('项目已创建，' + rows.length + ' 个里程碑已加入日程。')
    } catch (e) {
      if (owner === scope()) fail(safeError(e))
    } finally {
      saving(false)
    }
  }
  const cancel = () => {
    if (!busy) close()
  }
  return (
    <Modal
      extra="ly-project-modal"
      title={editing ? '编辑项目' : '新建项目'}
      close={cancel}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={cancel}>
            取消
          </button>
          <button className="btn primary" disabled={busy || !form.title.trim()} onClick={() => void save()}>
            {busy ? <Spinner /> : <Check size={16} />}保存项目
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="ly-project-layout" role="group" aria-label="项目模板">
          {[undefined, ...presets].map((key) => (
            <button
              key={key || 'free'}
              aria-pressed={form.preset === key}
              disabled={busy}
              onClick={() => changeType(key)}
            >
              <ProjectBadge item={{ preset: key, color: key ? projectTypes[key].color : 'violet' }} small />
              {key ? projectTypes[key].label : '通用项目'}
            </button>
          ))}
        </div>
        <Field label="项目名称">
          <input
            maxLength={96}
            value={form.title}
            placeholder={
              form.preset === 'thesis' ? '例如　城市公共空间实证研究' : '给项目起一个容易找到的名字'
            }
            onChange={(e) => patch({ title: e.target.value })}
          />
        </Field>
        <div className="ly-project-colors" role="group" aria-label="项目颜色">
          {Object.entries(colors).map(([key, name]) => (
            <button
              key={key}
              className="ly-project-tone"
              data-color={key}
              aria-label={name}
              title={name}
              aria-pressed={form.color === key}
              onClick={() => patch({ color: key })}
            >
              <span>{form.color === key && <Check size={14} />}</span>
            </button>
          ))}
        </div>
        <Field label="目标和要求" hint="会随项目内对话发给所选模型。请勿在目标里填写密码、密钥等敏感信息。">
          <textarea
            rows={4}
            value={form.goal}
            placeholder="说明目的、交付标准和需要遵守的写作要求…"
            onChange={(e) => patch({ goal: e.target.value })}
          />
        </Field>
        <div className="ly-project-examples">
          <div className="row spread">
            <b>允许搜索项目笔记</b>
            <Toggle
              label="允许搜索项目笔记"
              value={!!form.searchNotes}
              onChange={(searchNotes) => patch({ searchNotes })}
            />
          </div>
          <p className="footnote">
            你在本机发起规划或执行时，模型可按关键词获得这个项目中的笔记片段。任务计划和来自配对设备的请求不开放此搜索。
          </p>
        </div>
        <Field label="项目对话默认方案" hint="单条对话或计划步骤可以另行指定方案。">
          <select
            aria-label="项目对话默认方案"
            value={form.chatBinding || ''}
            onChange={(e) => patch({ chatBinding: e.target.value || undefined })}
          >
            <option value="">跟随全局默认</option>
            {form.chatBinding && !bindings.some((b) => b.id === form.chatBinding) && (
              <option disabled value={form.chatBinding}>
                原方案已移除
              </option>
            )}
            {bindings.map((item) => (
              <option key={item.id} disabled={!!bindingProblem(item, snapshot)} value={item.id}>
                {routeOption(item, snapshot)}
                {bindingProblem(item, snapshot) ? ' · 不可用' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="截止日期"
          hint={
            editing
              ? '更改日期不会移动已有日程。'
              : form.preset === 'office'
                ? '以会议当日为目标日，纪要安排在次日。'
                : undefined
          }
        >
          <input
            type="date"
            value={form.due || ''}
            onChange={(e) => patch({ due: e.target.value || undefined })}
          />
        </Field>
        {!!form.preset && !editing && (
          <section className="ly-project-examples">
            <div className="row spread">
              <span>
                <CalendarClock size={17} />
                按目标日安排里程碑
              </span>
              <Toggle value={auto} onChange={schedule} label="按目标日安排里程碑" disabled={busy} />
            </div>
            {withPlan &&
              (rows.length ? (
                <details>
                  <summary>
                    核对将写入日程的 {rows.length} 项<ChevronDown size={14} />
                  </summary>
                  {rows.map((row) => (
                    <div key={row.id}>
                      <time>{shortDay(row.start!)}</time>
                      <span>{row.title}</span>
                    </div>
                  ))}
                </details>
              ) : (
                <p className="footnote">选择未来 1 至 1,100 天内的目标日。也可关闭排期，后续单独添加。</p>
              ))}
          </section>
        )}
        {errorCaption(error)}
      </div>
    </Modal>
  )
}

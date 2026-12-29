import { useState } from 'react'
import { BookmarkPlus, Check, ChevronRight, Trash2 } from 'lucide-react'
import { safeError, useData } from '../core/app'
import { Field, IconButton, Modal, errorCaption } from '../ui/primitives'
import { routeOption, type StepCatalog } from './actors'
import { freshPlan, removeTemplate, storeTemplate } from './actions'
import type { PlanPart, WorkPlan } from './state'

type Assignment = {
  catalog: StepCatalog
  step: PlanPart
  change: (step: Partial<PlanPart>) => void
}
const inherit = '$follow'
export function Assign({ catalog, step, change }: Assignment) {
  const { skills, bindings, snapshot, choose } = catalog
  const selection = choose(step)
  const defaults = choose()
  return (
    <div className="ly-step-assignment">
      <Field label="执行技能">
        <select
          value={step.role ?? inherit}
          onChange={(e) => change({ role: e.target.value === inherit ? undefined : e.target.value })}
        >
          <option value={inherit}>跟随对话 · {defaults.roleName}</option>
          <option value="">灵元通用</option>
          {step.role && selection.missingRole && (
            <option value={step.role} disabled>
              技能已移除
            </option>
          )}
          {[...new Set(skills.map((s) => s.group))].map((group) => (
            <optgroup label={group} key={group}>
              {skills
                .filter((s) => s.group === group)
                .map((skill) => (
                  <option value={skill.id} key={skill.id}>
                    {skill.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field label="模型方案">
        <select
          value={step.binding || ''}
          onChange={(e) => change({ binding: e.target.value || undefined })}
        >
          <option value="">跟随对话{defaults.saved && ' · ' + defaults.saved.name}</option>
          {step.binding && !selection.saved && (
            <option value={step.binding} disabled>
              方案已移除
            </option>
          )}
          {bindings.map((b) => (
            <option value={b.id} key={b.id}>
              {routeOption(b, snapshot)}
            </option>
          ))}
        </select>
      </Field>
      <p className="footnote" data-issue={!!selection.problem && (!!selection.id || selection.missingRole)}>
        {!!selection.skill && <span>{selection.skill.description}</span>}
        {selection.problem || selection.label}
      </p>
    </div>
  )
}

export function SaveTemplate({ plan, close }: { plan: WorkPlan; close: () => void }) {
  const [title, name] = useState(plan.title)
  const [issue, fail] = useState('')
  const save = () => {
    try {
      storeTemplate(plan, title)
      close()
    } catch (e) {
      fail(safeError(e))
    }
  }
  return (
    <Modal
      title="存为计划模板"
      hint="从任务中心新建计划时可复用。"
      close={close}
      small
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={save}>
            <BookmarkPlus size={15} />
            保存模板
          </button>
        </>
      }
    >
      <Field label="模板名称">
        <input maxLength={100} value={title} onChange={(e) => name(e.target.value)} />
      </Field>
      <p className="footnote">
        保留目标、各步要求、技能和所选方案的引用。进度、对话、附件和执行结果不随模板保存。
      </p>
      <p className="footnote">只在本机当前账号可用。请先检查要求中是否含有需要替换的人名或其他具体材料。</p>
      {errorCaption(issue)}
    </Modal>
  )
}

export function MyTemplates({ pick }: { pick: (plan: WorkPlan) => void }) {
  const list = useData((s) => s.planTemplates)
  const [discard, ask] = useState<string>()
  const [all, expand] = useState(false)
  if (!list?.length) return null
  return (
    <section className="ly-plan-saved">
      <div className="row spread">
        <b>我的模板</b>
        {list.length > 3 && (
          <button className="text-btn" onClick={() => expand(!all)}>
            {all ? '收起' : '全部 ' + list.length + ' 个'}
          </button>
        )}
      </div>
      {(all ? list : list.slice(0, 3)).map((item) => (
        <div key={item.id}>
          <button className="ly-pick-template" onClick={() => pick(freshPlan(item))}>
            <span>{item.title}</span>
            <small>{item.steps.length} 步</small>
            <ChevronRight size={15} />
          </button>
          {discard === item.id ? (
            <>
              <button className="text-btn" onClick={() => ask(undefined)}>
                取消
              </button>
              <button
                className="text-btn"
                onClick={() => {
                  removeTemplate(item.id)
                  ask(undefined)
                }}
              >
                <Check size={14} />
                确认移除
              </button>
            </>
          ) : (
            <IconButton
              label={'移除模板「' + item.title + '」'}
              icon={Trash2}
              size={15}
              onClick={() => ask(item.id)}
            />
          )}
        </div>
      ))}
    </section>
  )
}

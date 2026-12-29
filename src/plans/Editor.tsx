import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronDown, Plus, Trash2 } from 'lucide-react'
import { data, safeError, useData } from '../core/app'
import type { Thread } from '../core/types'
import type { LocalText } from '../materials/text'
import { Field, IconButton, Modal, Toggle, errorCaption } from '../ui/primitives'
import { addPlan, putPlan } from './actions'
import { useActors } from './actors'
import { Assign, MyTemplates, SaveTemplate } from './Assignments'
import { AllocateSources, PlanSources } from './Sources'
import {
  emptyPart,
  maxParts,
  products,
  roughPlan,
  summarize,
  type PlanPart,
  type Product,
  type WorkPlan,
} from './state'
import './plan.css'

type Template = { title: string; goal: string; roles: string[]; steps: [string, Product, string, string][] }
const examples: Template[] = [
  {
    title: '课题开题',
    roles: ['research-team', 'evidence', 'academic', 'defense'],
    goal: '准备一份能够和导师讨论的开题材料，不填补缺失的数据或文献。',
    steps: [
      [
        '梳理研究问题',
        'answer',
        '将课题拆成研究问题、研究对象、方法和材料清单。资料不足的内容标记为待确认。',
        '问题明确，研究边界与待核事项分开。',
      ],
      [
        '查找可核对的题录',
        'bibliography',
        '根据上一步最核心的关键词检索题录，列出候选文献、DOI 和相关性。',
        '只列实际返回的记录，不能根据题名判断全文结论。',
      ],
      [
        '起草开题文稿',
        'document',
        '依据上述研究问题和实际题录撰写开题讨论稿，附可核对的来源与待确认问题。',
        '区分已知依据、研究假设与下一步安排。',
      ],
      [
        '制作开题汇报',
        'slides',
        '将讨论稿整理为可编辑的开题汇报，覆盖背景、问题、方法、进度与待讨论项。',
        '每页一个主题，附讲者备注。',
      ],
    ],
  },
  {
    title: '会议交付',
    roles: ['meeting', 'office-clerk', 'spreadsheet'],
    goal: '把会议记录整理成可交给同事的文稿和行动清单。',
    steps: [
      ['提炼结论', 'answer', '根据实际会议记录提取结论、分歧、待办与未定信息。', '不替缺席人员作承诺。'],
      [
        '整理会议纪要',
        'document',
        '生成含结论、讨论记录、负责人和待核信息的纪要文稿。',
        '结论有依据，未定事项单列。',
      ],
      [
        '建立行动表',
        'sheet',
        '建立事项、负责人、截止日期、状态和验收说明五列的工作簿。',
        '缺失的负责人或日期使用待确认。',
      ],
    ],
  },
  {
    title: '代码改进',
    roles: ['architecture', 'full-stack', 'debug'],
    goal: '在已关联的代码项目内完成一项可验证的小改动。',
    steps: [
      [
        '确认改动范围',
        'inspect',
        '查看相关文件和调用方，指出问题、改动边界和验证思路。',
        '列出有依据的路径，未知事项先确认。',
      ],
      [
        '按范围修改',
        'code',
        '仅修改解决问题所需的文件，说明差异并等待审核。',
        '保留无关修改，避免覆盖未保存的草稿。',
      ],
      [
        '复核结果',
        'inspect',
        '重新读取修改处并使用可用的只读检查工具，报告证据、遗漏和建议。',
        '没有实际运行的检查注明未执行。',
      ],
    ],
  },
  {
    title: '数据简报',
    roles: ['statistics', 'spreadsheet', 'visualize', 'slides'],
    goal: '根据同一份数据和统计口径，核对指标，制作一份可供复查的简报。',
    steps: [
      [
        '确认指标',
        'answer',
        '先核对输入数据、单位、分母和缺失项，列明可以计算的指标和无法推断的内容。',
        '列出计算方法和限制，不凭空补值。',
      ],
      [
        '整理台账',
        'sheet',
        '按确认后的口径整理可编辑的原始数据表和汇总项。',
        '保留原单位和精度，区分零值与空值。',
      ],
      [
        '选择图表',
        'answer',
        '为简报选出最多三个有代表性的比较，说明数值、适合的图表与易读错的地方。',
        '避免超出原始数据的因果推断。',
      ],
      [
        '做汇报',
        'slides',
        '把数据范围、关键数字、局限性和建议整理成一份可编辑的会议简报。',
        '数字能追溯，备注中写明来源和口径。',
      ],
    ],
  },
  {
    title: '三维提案',
    roles: ['game-modeler', 'scene', 'review'],
    goal: '把美术需求转成可在灵元三维工作区查看和调整的场景。',
    steps: [
      [
        '拆解造型',
        'answer',
        '确认主题、比例、材质和相机方向，给出可以用基础几何体表达的结构。',
        '标明关键体块的位置关系。',
      ],
      [
        '搭建模型',
        'scene',
        '依据造型方案创建可编辑的三维场景，合理安排各个物体、颜色与视角。',
        '包含主体与必要的辅助结构。',
      ],
      [
        '检查交付',
        'answer',
        '依据已返回的场景信息与原始要求列出已知差异、需要人工预览的地方和下一次修改建议。',
        '只描述工具确实返回的内容。',
      ],
    ],
  },
]

export default function PlanEditor({
  thread,
  copy,
  origin,
  initial,
  fromFlow,
  privateFirst,
  materials,
  project,
  close,
}: {
  thread?: Thread
  copy?: boolean
  origin?: string
  initial?: WorkPlan
  fromFlow?: boolean | 'skill' | 'guide'
  privateFirst?: boolean
  materials?: LocalText[]
  project?: string
  close: () => void
}) {
  const existing = thread?.entries.find((e) => e.id === origin)?.plan
  const [form, edit] = useState<WorkPlan>(() =>
    structuredClone(initial ?? existing ?? { ...roughPlan(''), materials }),
  )
  const [expanded, expand] = useState(form.steps[0]?.id)
  const [issue, fail] = useState('')
  const [space, select] = useState(project || '')
  const catalog = useActors(thread, space)
  const [saving, saveAs] = useState(false)
  const [local, only] = useState(copy || !!privateFirst || !!data().privateByDefault)
  const spaces = useData((s) => s.projects)
  const history = thread && origin && existing ? summarize(thread, origin, existing) : undefined
  const [templating, showExamples] = useState(!initial && !existing)
  const apply = (example: Template) => {
    const steps = example.steps.map(([title, product, task, check], i) => ({
      ...emptyPart(),
      role: example.roles[i],
      title,
      product,
      task,
      check,
    }))
    edit({
      title: example.title,
      goal: example.goal,
      materials: form.materials,
      steps,
      updated: Date.now(),
      createdBy: 'user',
    })
    expand(steps[0].id)
    showExamples(false)
  }
  const update = (part: Partial<WorkPlan>) => {
    edit({ ...form, ...part })
    fail('')
  }
  const change = (id: string, patch: Partial<PlanPart>) =>
    update({ steps: form.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
  const shift = (i: number, offset: number) => {
    const steps = form.steps.slice()
    const item = steps.splice(i, 1)[0]
    steps.splice(i + offset, 0, item)
    update({ steps })
  }
  const save = () => {
    try {
      if (thread && origin) putPlan(thread.id, origin, form, existing?.updated)
      else addPlan(form, space || undefined, local)
      close()
    } catch (e) {
      fail(safeError(e))
    }
  }
  const locked = (id: string) =>
    history?.rows.some((r) => r.step.id === id && (!!r.attempts.length || r.result.state === 'recorded')) ||
    false
  const add = () => {
    const step = emptyPart()
    update({ steps: [...form.steps, step] })
    expand(step.id)
    showExamples(false)
    requestAnimationFrame(() => document.getElementById('plan-field-' + step.id)?.focus())
  }
  return (
    <Modal
      title={
        existing
          ? '调整任务计划'
          : copy
            ? '另存为新计划'
            : fromFlow === 'skill'
              ? '用技能创建计划'
              : fromFlow === 'guide'
                ? '核对任务单计划'
                : fromFlow
                  ? '从技能流程创建计划'
                  : initial
                    ? '把回答整理成计划'
                    : '新建任务计划'
      }
      hint="先保存，再决定怎么执行。编辑和保存计划不调用模型。"
      close={close}
      extra="ly-plan-editor"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={save}>
            <Check size={16} />
            保存计划
          </button>
        </>
      }
    >
      {templating && (
        <MyTemplates
          pick={(plan) => {
            edit({ ...plan, materials: form.materials })
            expand(plan.steps[0].id)
            showExamples(false)
            fail('')
          }}
        />
      )}
      {templating && (
        <section className="ly-plan-example">
          <small>从空白开始，或选择模板</small>
          <div>
            {examples.map((example) => (
              <button className="btn sm" key={example.title} onClick={() => apply(example)}>
                {example.title}
              </button>
            ))}
          </div>
        </section>
      )}
      {fromFlow && (
        <p className="footnote">
          {fromFlow === 'skill'
            ? '这项技能已加入第一步。可以继续添加其他角色。'
            : fromFlow === 'guide'
              ? '已按任务单建立步骤，计划保存前可继续调整。'
              : '已沿用流程中的技能和方案。'}
          请补充具体目标，核对各步的交付类型和验收要点。
        </p>
      )}
      <div className="form-stack" onChange={() => showExamples(false)}>
        <Field label="计划名称">
          <input
            value={form.title}
            onChange={(e) => update({ title: e.target.value })}
            maxLength={100}
            placeholder="例如　开题汇报准备"
          />
        </Field>
        <Field label="总目标">
          <textarea
            rows={3}
            maxLength={450}
            value={form.goal}
            onChange={(e) => update({ goal: e.target.value })}
            placeholder="说明最终用途、受众、限制和需要的成果…"
          />
        </Field>
        {!thread && (
          <>
            {!!spaces.length && (
              <Field label="关联项目">
                <select value={space} onChange={(e) => select(e.target.value)}>
                  <option value="">不关联项目</option>
                  {spaces.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <label className="row spread">
              <span>仅本机保存</span>
              <Toggle label="仅本机保存计划" value={local} onChange={only} />
            </label>
          </>
        )}
      </div>
      <PlanSources
        form={form}
        thread={thread}
        origin={origin}
        update={(part) => {
          showExamples(false)
          update(part)
        }}
      />
      <div className="row spread ly-plan-count">
        <b>执行步骤</b>
        <small>
          {form.steps.length} / {maxParts}
        </small>
      </div>
      <div className="ly-plan-fields">
        {form.steps.map((step, i) => {
          const current = step.id === expanded,
            fixed = locked(step.id)
          const assigned = catalog.choose(step)
          return (
            <section key={step.id} data-open={current}>
              <button
                className="ly-plan-preview"
                aria-expanded={current}
                onClick={() => expand(current ? '' : step.id)}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                <strong>
                  {step.title || '待填写步骤'}
                  {!current && (
                    <em>
                      {assigned.roleName} ·{' '}
                      {assigned.saved?.name || (step.binding ? '方案已移除' : '跟随对话')}
                    </em>
                  )}
                </strong>
                <small>{products[step.product]}</small>
                <ChevronDown size={15} />
              </button>
              {current && (
                <div className="form-stack">
                  {fixed && (
                    <p className="footnote">
                      已执行过的步骤保留原要求和回执。更换技能和模型只对再次执行生效。
                    </p>
                  )}
                  <Field label="步骤标题">
                    <input
                      id={'plan-field-' + step.id}
                      disabled={fixed}
                      maxLength={80}
                      value={step.title}
                      onChange={(e) => change(step.id, { title: e.target.value })}
                      placeholder="例如　整理会议纪要"
                    />
                  </Field>
                  <Field label="交付类型">
                    <select
                      disabled={fixed}
                      value={step.product}
                      onChange={(e) => change(step.id, { product: e.target.value as Product })}
                    >
                      {Object.entries(products).map(([key, name]) => (
                        <option value={key} key={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Assign catalog={catalog} step={step} change={(patch) => change(step.id, patch)} />
                  <AllocateSources plan={form} step={step} change={(patch) => change(step.id, patch)} />
                  <Field label="执行要求">
                    <textarea
                      disabled={fixed}
                      rows={3}
                      maxLength={1200}
                      value={step.task}
                      onChange={(e) => change(step.id, { task: e.target.value })}
                      placeholder="这一步要做什么，依据哪些材料…"
                    />
                  </Field>
                  <Field label="验收要点">
                    <input
                      disabled={fixed}
                      maxLength={260}
                      value={step.check}
                      onChange={(e) => change(step.id, { check: e.target.value })}
                      placeholder="例如　每项任务都有负责人和截止时间"
                    />
                  </Field>
                  {i < form.steps.length - 1 && (
                    <div className="row spread">
                      <span>本步后暂停核对</span>
                      <Toggle
                        label="本步后暂停核对"
                        value={!!step.pauseAfter}
                        onChange={(pauseAfter) => change(step.id, { pauseAfter })}
                      />
                    </div>
                  )}
                  <div className="row">
                    <IconButton
                      label="上移一步"
                      size={16}
                      icon={ArrowUp}
                      disabled={fixed || !i || locked(form.steps[i - 1].id)}
                      onClick={() => shift(i, -1)}
                    />
                    <IconButton
                      label="下移一步"
                      size={16}
                      icon={ArrowDown}
                      disabled={fixed || i === form.steps.length - 1 || locked(form.steps[i + 1].id)}
                      onClick={() => shift(i, 1)}
                    />
                    <div className="flex-1" />
                    <button
                      className="text-btn"
                      disabled={fixed || form.steps.length === 1}
                      onClick={() => {
                        const steps = form.steps.filter((s) => s.id !== step.id)
                        update({ steps })
                        expand(steps[Math.min(i, steps.length - 1)].id)
                      }}
                    >
                      <Trash2 size={14} />
                      移除步骤
                    </button>
                  </div>
                </div>
              )}
            </section>
          )
        })}
      </div>
      {form.steps.length < maxParts && (
        <button className="btn sm ly-add-part" onClick={add}>
          <Plus size={15} />
          添加一步
        </button>
      )}
      <button className="text-btn ly-plan-save" onClick={() => saveAs(true)}>
        存为计划模板
      </button>
      {saving && <SaveTemplate plan={form} close={() => saveAs(false)} />}
      {initial && !existing && !copy && !fromFlow && (
        <p className="footnote">
          由回答中的标题或列表提取，最多保留前 {maxParts} 步。请核对内容并选择实际交付类型。
        </p>
      )}
      {errorCaption(issue)}
    </Modal>
  )
}

import { lazy, Suspense, useState } from 'react'
import { ChevronRight, Plus, Workflow } from 'lucide-react'
import { id, newest, openStudio, update, useData, warn, ui } from '../core/app'
import { getBinding } from '../core/models'
import { allSkills, skillById } from '../core/skills'
import { runWorkflow, saveProgress, stopWorkflow, useJobs } from '../core/workflow'
import type { Flow, WorkflowStep } from '../core/types'
import { Field, Modal, Page, Row, Spinner } from './primitives'
import { Markdown } from './Markdown'
import { maxParts, type Product, type WorkPlan } from '../plans/state'
import { profiles } from '../guides/specialists'

const PlanEditor = lazy(() => import('../plans/Editor'))
const suggested: Partial<Record<string, Product>> = {
  'office-clerk': 'document',
  'minutes-mail': 'document',
  academic: 'document',
  evidence: 'bibliography',
  slides: 'slides',
  spreadsheet: 'sheet',
  'calendar-study': 'schedule',
  scene: 'scene',
}
function flowPlan(flow: Flow): WorkPlan {
  return {
    title: flow.title,
    goal: flow.description,
    updated: Date.now(),
    createdBy: 'user',
    steps: flow.steps.map((s) => ({
      id: id(),
      role: s.role,
      binding: s.binding,
      title: s.title,
      task: s.task || skillById(s.role)?.description || '',
      check: '',
      product:
        profiles.get(s.role)?.[4] ?? (Object.hasOwn(suggested, s.role) ? suggested[s.role]! : 'answer'),
    })),
  }
}
const presets: Flow[] = (
  [
    [
      'paper',
      '从论文选题到开题提纲',
      '整理选题依据，审视方法和证据边界。',
      ['research-team', 'evidence', 'statistics', 'academic'],
    ],
    [
      'meeting',
      '从会议记录到行动表',
      '核对决议，按事项、负责人和时间成表。',
      ['meeting', 'project', 'spreadsheet'],
    ],
    ['defense', '论文答辩演练', '梳理论证，按页准备讲稿和追问。', ['review', 'slides', 'defense']],
    [
      'build',
      '产品需求到开发计划',
      '把用户场景转成可实现的工程方案。',
      ['product', 'ui', 'architecture', 'full-stack'],
    ],
    ['office', '每周工作汇报', '整理项目节点和风险，再写给团队。', ['project', 'office-clerk', 'slides']],
    ['learn', '制定复习计划', '讲解知识，查缺补漏，安排复习。', ['tutor', 'class', 'calendar-study']],
  ] as [string, string, string, string[]][]
).map(([key, title, description, roles]) => ({
  id: key,
  title,
  description,
  steps: roles.map((role, i) => ({
    id: key + i,
    title: skillById(role)!.name,
    role,
    task: skillById(role)!.description,
  })),
}))
export default function Workflows() {
  const { workflowRuns, flows, bindings } = useData()
  const [current, set] = useState<string>()
  const [draft, edit] = useState<Flow | undefined>(() => ui().flowDraft)
  const [plan, createPlan] = useState<WorkPlan>()
  const { active, errors } = useJobs()
  const busy = current ? active[current] : undefined
  const issue = current ? errors[current] : undefined
  const item = workflowRuns.find((r) => r.id === current)
  const change = saveProgress
  const start = (flow: Flow) => {
    const run = {
      id: id(),
      flow: structuredClone(flow),
      input: '',
      outputs: [],
      created: Date.now(),
      updated: Date.now(),
    }
    change(run)
    set(run.id)
  }
  const run = (all = false) => {
    if (item) void runWorkflow(item.id, all).catch(warn)
  }
  const selected = item?.flow.steps[item.outputs.length]
  const patch = (num: number, value: Partial<WorkflowStep>) =>
    draft && edit({ ...draft, steps: draft.steps.map((s, i) => (i === num ? { ...s, ...value } : s)) })
  if (item)
    return (
      <Page
        title={item.flow.title}
        action={
          <button className="btn" onClick={() => set(undefined)}>
            全部流程
          </button>
        }
      >
        <Field label="任务说明和材料">
          <textarea
            rows={5}
            value={item.input}
            readOnly={!!busy || item.outputs.length > 0}
            onChange={(e) => change({ ...item, input: e.target.value })}
            placeholder="粘贴需要处理的材料，说明你的目标…"
          />
        </Field>
        <div className="group-list">
          {item.flow.steps.map((step, i) => (
            <Row
              title={step.title}
              key={step.id}
              note={[
                item.executed?.find((s) => s.step === i)?.label ||
                  busy?.plan.find((v) => v.index === i)?.binding.name ||
                  getBinding(step.binding)?.name ||
                  '未选方案',
                step.task,
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <span className="tag">
                {i < item.outputs.length
                  ? '已完成'
                  : selected === step
                    ? busy
                      ? '正在处理'
                      : '下一步'
                    : '等待'}
              </span>
            </Row>
          ))}
        </div>
        <div className="row wrap">
          {busy ? (
            <button className="btn" onClick={() => stopWorkflow(item.id)}>
              <Spinner />
              停止
            </button>
          ) : selected ? (
            <>
              <button className="btn primary" disabled={!item.input.trim()} onClick={() => void run()}>
                运行下一步
              </button>
              <button className="btn" disabled={!item.input.trim()} onClick={() => void run(true)}>
                连续运行剩余 {item.flow.steps.length - item.outputs.length} 步
              </button>
            </>
          ) : (
            <strong>所有步骤已完成</strong>
          )}
          {item.outputs.length > 0 && (
            <button
              className="btn"
              onClick={() =>
                openStudio({
                  kind:
                    item.flow.id === 'meeting'
                      ? 'sheet'
                      : item.flow.id === 'office'
                        ? 'slides'
                        : 'document',
                  title: item.flow.title,
                  text: item.outputs.at(-1)!,
                })
              }
            >
              打开最新成果
            </button>
          )}
        </div>
        {issue && (
          <p className="alert-panel" role="status">
            {issue}
          </p>
        )}
        <p className="footnote">
          每一步会发送原始材料和此前结果。开始时锁定本轮方案和技能，切换页面后仍会继续。回到运行记录可停止当前流程。重新打开应用后可从上次完成处继续。
        </p>
        {item.outputs.map((text, i) => (
          <details key={i} className="fold" open={i === item.outputs.length - 1}>
            <summary>
              {item.flow.steps[i].title} · 第 {i + 1} 步
            </summary>
            <div>
              <Markdown text={text} />
            </div>
          </details>
        ))}
      </Page>
    )
  return (
    <Page
      title="技能工作流"
      caption="拆成几个步骤，每一步都能选择不同的模型和技能。"
      action={
        <button
          className="btn primary"
          onClick={() => edit({ id: id(), title: '', description: '', steps: [] })}
        >
          <Plus size={16} />
          新建流程
        </button>
      }
    >
      {Object.keys(active).length > 0 && (
        <section className="group-list">
          {workflowRuns
            .filter((r) => !!active[r.id])
            .map((r) => (
              <Row
                title={r.flow.title}
                key={r.id}
                icon={Workflow}
                note={'正在处理第 ' + Math.min(r.flow.steps.length, r.outputs.length + 1) + ' 步'}
                onClick={() => set(r.id)}
              >
                <Spinner />
              </Row>
            ))}
        </section>
      )}
      <div className="skill-grid">
        {[...flows, ...presets].map((flow) => (
          <article key={flow.id} className="skill-card">
            <button className="skill-main" onClick={() => start(flow)}>
              <span className="tone indigo">
                <Workflow size={20} />
              </span>
              <strong>{flow.title}</strong>
              <small>{flow.description || flow.steps.map((s) => s.title).join(' / ')}</small>
            </button>
            <div className="row wrap spread">
              <button
                className="text-btn"
                onClick={() =>
                  edit({ ...structuredClone(flow), id: presets.includes(flow) ? id() : flow.id })
                }
              >
                编辑方案
              </button>
              {flow.steps.length > 0 && flow.steps.length <= maxParts && (
                <button className="text-btn" onClick={() => createPlan(flowPlan(flow))}>
                  转为计划
                </button>
              )}
              <button className="text-btn" onClick={() => start(flow)}>
                {flow.steps.length} 步 · 开始
                <ChevronRight size={14} />
              </button>
            </div>
          </article>
        ))}
      </div>
      {plan && (
        <Suspense fallback={<Spinner />}>
          <PlanEditor initial={plan} fromFlow close={() => createPlan(undefined)} />
        </Suspense>
      )}
      {workflowRuns.length > 0 && (
        <>
          <h2 className="section-title">运行记录</h2>
          <section className="group-list">
            {newest(workflowRuns).map((r) => (
              <Row
                key={r.id}
                title={r.flow.title}
                note={[
                  active[r.id] ? '进行中' : errors[r.id] ? '已暂停' : '',
                  r.outputs.length + ' / ' + r.flow.steps.length + ' 步',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onClick={() => set(r.id)}
              />
            ))}
          </section>
        </>
      )}
      {draft && (
        <Modal
          title="编辑流程"
          close={() => edit(undefined)}
          foot={
            <button
              className="btn primary"
              disabled={!draft.title.trim() || !draft.steps.length}
              onClick={() => {
                update((s) => ({ flows: [draft, ...s.flows.filter((f) => f.id !== draft.id)] }))
                edit(undefined)
              }}
            >
              保存流程
            </button>
          }
        >
          <div className="stack">
            <Field label="名称">
              <input value={draft.title} onChange={(e) => edit({ ...draft, title: e.target.value })} />
            </Field>
            {draft.steps.map((s, i) => (
              <div className="soft-box stack" key={s.id}>
                <div className="row spread">
                  <strong>第 {i + 1} 步</strong>
                  <button
                    className="text-btn"
                    onClick={() => edit({ ...draft, steps: draft.steps.filter((t) => t.id !== s.id) })}
                  >
                    删除
                  </button>
                </div>
                <select
                  className="input"
                  value={s.role}
                  onChange={(e) =>
                    patch(i, { role: e.target.value, title: skillById(e.target.value)!.name })
                  }
                >
                  {!skillById(s.role) && (
                    <option disabled value={s.role}>
                      请重新选择技能
                    </option>
                  )}
                  {allSkills().map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  className="input"
                  value={s.binding || ''}
                  onChange={(e) => patch(i, { binding: e.target.value || undefined })}
                >
                  <option value="">使用当前方案</option>
                  {bindings.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <textarea
                  className="input"
                  rows={3}
                  placeholder="本步骤要完成的事"
                  value={s.task}
                  onChange={(e) => patch(i, { task: e.target.value })}
                />
              </div>
            ))}
            {draft.steps.length < 8 && (
              <button
                className="btn"
                onClick={() =>
                  edit({
                    ...draft,
                    steps: [
                      ...draft.steps,
                      { id: id(), role: 'research-team', title: '专业科研团队', task: '' },
                    ],
                  })
                }
              >
                添加步骤
              </button>
            )}
          </div>
        </Modal>
      )}
    </Page>
  )
}

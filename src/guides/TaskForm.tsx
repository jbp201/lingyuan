import { lazy, Suspense, useState } from 'react'
import { ArrowRight, Check, ChevronDown, ClipboardList, Paperclip, Plus } from 'lucide-react'
import { newChat, short, useData } from '../core/app'
import { modeLabels } from '../core/runner'
import { skillById, skillCommand } from '../core/skills'
import { useConversationModel } from '../core/conversation-model'
import type { Skill } from '../core/types'
import { Field, Modal, Spinner, Toggle } from '../ui/primitives'
import { products, type WorkPlan } from '../plans/state'
import LocalPicker, { TextList } from '../materials/LocalPicker'
import { selectionLimit, type LocalText } from '../materials/text'
import { defaultBrief, fieldsFor, formats, toDraft, toPlan, type Brief, type Format } from './brief'
import './guide.css'

const Editor = lazy(() => import('../plans/Editor'))

export default function TaskForm({ skill, close }: { skill: Skill; close: () => void }) {
  const [form, change] = useState<Brief>(() => defaultBrief(skill))
  const [materials, put] = useState<LocalText[]>([])
  const [picking, select] = useState(false)
  const [project, attach] = useState('')
  const [plan, build] = useState<WorkPlan>()
  const spaces = useData((s) => s.projects)
  const { binding, problem } = useConversationModel(undefined, project || undefined)
  const [who, context, requirements, check] = fieldsFor(skill)
  const patch = (values: Partial<Brief>) => change({ ...form, ...values })
  const toggle = (product: Format) => {
    if (form.spec.includes(product)) {
      if (form.spec.length > 1) patch({ spec: form.spec.filter((p) => p !== product) })
      return
    }
    if (form.spec.length < 3) patch({ spec: [...form.spec, product] })
  }
  const draft = toDraft(skill, form)
  const verify = form.check && !form.spec.includes('inspect')
  const steps = form.spec.length + Number(verify)
  const launch = () => {
    newChat(draft.text, {
      skillId: skill.id,
      mode: draft.mode,
      project: project || undefined,
      attachments: materials,
    })
  }
  if (plan)
    return (
      <Suspense fallback={<Spinner />}>
        <Editor
          fromFlow="guide"
          project={project || undefined}
          initial={plan}
          close={() => build(undefined)}
        />
      </Suspense>
    )
  return (
    <Modal
      title={skill.name + ' · 任务单'}
      extra="ly-brief-editor"
      close={close}
      hint={'/' + skillCommand(skill) + '　填写、预览和保存计划不调用模型。'}
      foot={
        <>
          <button className="btn" disabled={!form.topic.trim()} onClick={launch}>
            放入草稿
          </button>
          <button
            className="btn primary"
            disabled={!form.topic.trim()}
            onClick={() => build(toPlan(skill, form, materials))}
          >
            <ClipboardList size={16} />
            核对 {steps} 步计划
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="这次要完成什么">
          <textarea
            maxLength={210}
            placeholder={skill.examples[0] || skill.description}
            rows={2}
            value={form.topic}
            onChange={(e) => patch({ topic: e.target.value })}
          />
        </Field>
        {!!skill.examples.length && !form.topic && (
          <div className="ly-brief-examples">
            {skill.examples.slice(0, 3).map((example, i) => (
              <button key={i} title={example} onClick={() => patch({ topic: example.slice(0, 210) })}>
                {short(example, 36)} <ArrowRight size={13} />
              </button>
            ))}
          </div>
        )}
        {!!spaces.length && (
          <Field label="关联项目" hint={project ? '项目目标也会进入这条对话。' : undefined}>
            <select aria-label="关联项目" value={project} onChange={(e) => attach(e.target.value)}>
              <option value="">不关联项目</option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                  {s.done ? ' · 已结项' : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="ly-brief-files">
          <div className="row spread">
            <b>
              <Paperclip size={15} />
              参考材料
            </b>
            <button
              className="text-btn"
              disabled={materials.length >= selectionLimit}
              onClick={() => select(true)}
            >
              <Plus size={15} />
              添加资料
            </button>
          </div>
          <TextList items={materials} change={put} />
          {!materials.length && <small>添加文件、笔记、作品或粘贴原文。先在本机核对提取的文字。</small>}
        </div>
        <Field label="使用场景">
          <input
            maxLength={100}
            placeholder={who}
            value={form.audience}
            onChange={(e) => patch({ audience: e.target.value })}
          />
        </Field>
        <Field label="材料与重点">
          <textarea
            maxLength={430}
            placeholder={context}
            rows={3}
            value={form.focus}
            onChange={(e) => patch({ focus: e.target.value })}
          />
        </Field>
        <Field label="交付要求">
          <textarea
            maxLength={220}
            placeholder={requirements}
            rows={2}
            value={form.constraints}
            onChange={(e) => patch({ constraints: e.target.value })}
          />
        </Field>
        <div>
          <div className="row spread">
            <b>交付内容</b>
            <small>按选择顺序，最多 3 项</small>
          </div>
          <div className="ly-brief-formats" role="group" aria-label="选择交付内容">
            {formats.map((key) => {
              const at = form.spec.indexOf(key)
              return (
                <button
                  key={key}
                  aria-pressed={at >= 0}
                  aria-label={products[key]}
                  disabled={at < 0 && form.spec.length === 3}
                  onClick={() => toggle(key)}
                >
                  {at >= 0 && (form.spec.length > 1 ? <small>{at + 1}</small> : <Check size={14} />)}
                  {products[key]}
                </button>
              )
            })}
          </div>
        </div>
        {!form.spec.includes('inspect') && (
          <div className="row spread ly-brief-review">
            <span>
              <b>先核对材料</b>
              <small>分步计划会在核对后暂停，等你确定再继续。</small>
            </span>
            <Toggle label="先核对材料" value={form.check} onChange={(check) => patch({ check })} />
          </div>
        )}
        <div className="ly-brief-choice">
          <b>草稿模式 · {modeLabels[draft.mode]}</b>
          <span>{binding?.name || problem || '稍后选择模型'}</span>
          <p>{check}</p>
          <details>
            <summary>
              预览将放入草稿的文字 <ChevronDown size={14} />
            </summary>
            <p>{draft.text}</p>
          </details>
        </div>
        <p className="footnote">
          放入草稿可一次提交这些要求。选择分步计划时，各步可更换技能和方案，每步都可能产生多次模型调用。
        </p>
      </div>
      {picking && (
        <LocalPicker
          items={materials}
          add={(items) => put([...materials, ...items])}
          close={() => select(false)}
        />
      )}
    </Modal>
  )
}

export function Shortcuts({ open }: { open: (s: Skill) => void }) {
  const threads = useData((s) => s.threads)
  const list: string[] = []
  for (const thread of threads) {
    if (thread.origin) continue
    for (let i = thread.entries.length - 1; i >= 0 && list.length < 5; i--) {
      const message = thread.entries[i]
      if (
        message.role === 'assistant' &&
        message.skill &&
        message.state === 'done' &&
        !list.includes(message.skill) &&
        skillById(message.skill)
      )
        list.push(message.skill)
    }
    if (list.length >= 5) break
  }
  const options = list.length
    ? list
    : ['research-team', 'office-clerk', 'game-modeler', 'full-stack', 'fortune']
  return (
    <div className="ly-brief-shortcuts">
      <span>
        <ClipboardList size={15} />
        {list.length ? '最近使用' : '常用任务单'}
      </span>
      <div>
        {options.map((id) => {
          const role = skillById(id)!
          return (
            <button key={id} onClick={() => open(role)} title={'填写' + role.name + '任务单'}>
              {role.name}
              <ArrowRight size={13} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

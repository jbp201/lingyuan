import { useRef, useState } from 'react'
import { Braces, Check, ChevronDown, House, PencilLine, Plus, Save } from 'lucide-react'
import { id, saveLocal, safeError, scope, toast, update, useData } from '../../core/app'
import { builtin } from '../../core/skills'
import type { Skill } from '../../core/types'
import { Field, Modal, Spinner, Toggle, errorCaption } from '../../ui/primitives'
import { defaultBrief, type Brief } from '../brief'
import Deliverables from '../Deliverables'
import {
  controlNames,
  inspect,
  labelOf,
  labels,
  normalized,
  parts,
  synced,
  type FieldKind,
  type Part,
  type Pattern,
  type Slot,
} from './model'
import './forms.css'

type Props = {
  original?: Pattern
  skill?: Skill
  seed?: Brief
  imported?: boolean
  close: () => void
  saved?: (next: Pattern) => void
}
type Edit = { part: Part; from: number; to: number; name: string }

export default function Designer({ original, skill, seed, close, saved, imported }: Props) {
  const personal = useData((s) => s.skills)
  const roles = [...builtin, ...personal]
  const [owner] = useState(scope)
  const [pattern, set] = useState<Pattern>(() => {
    const role = skill || builtin[0]
    const form = seed ?? defaultBrief(role)
    if (original)
      return { ...original, id: original.id || id(), fields: original.fields.map((v) => ({ ...v })) }
    return {
      id: id(),
      title: seed ? (role.name + '任务单').slice(0, 56) : '',
      role: role.id,
      roleName: role.name,
      updated: 0,
      form,
      fields: synced(form, []),
    }
  })
  const [cursor, insert] = useState<Edit>()
  const refs = useRef<Partial<Record<Part, HTMLTextAreaElement | null>>>({})
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const hint = useRef<HTMLDivElement>(null)
  const explain = (message: string) => {
    fail(message)
    requestAnimationFrame(() => hint.current?.scrollIntoView({ block: 'nearest' }))
  }
  const active = roles.find((v) => v.id === pattern.role)
  const editing = !!original?.id
  const patch = (rev: Partial<Pattern>) => {
    set((s) => ({ ...s, ...rev }))
    fail('')
  }
  const updateForm = (values: Partial<Brief>) => {
    const form = { ...pattern.form, ...values }
    patch({ form, fields: synced(form, pattern.fields) })
  }
  const editField = (i: number, values: Partial<Slot>) =>
    patch({ fields: pattern.fields.map((v, n) => (n === i ? { ...v, ...values } : v)) })
  const start = (part: Part) => {
    const node = refs.current[part]
    if (!node) return
    const from = node.selectionStart,
      to = node.selectionEnd
    insert({ part, from, to, name: '' })
  }
  const insertHere = (target: Edit) => {
    const name = target.name.trim()
    const { part, from, to } = target
    const token = labelOf(name)
    const current = pattern.form[part]
    const next = current.slice(0, from) + token + current.slice(to)
    if (next.length > parts[part][1]) return
    updateForm({ [part]: next })
    insert(undefined)
    requestAnimationFrame(() => {
      const node = refs.current[part]
      node?.focus({ preventScroll: true })
      node?.setSelectionRange(from + token.length, from + token.length)
    })
  }
  const save = async () => {
    const next = normalized({ ...pattern, updated: Date.now(), roleName: active?.name || pattern.roleName })
    if (!active || busy) return
    const notice = inspect(next)
    if (notice) return explain(notice)
    if (scope() !== owner) return
    wait(true)
    try {
      update((s) => ({ taskForms: [next, ...s.taskForms.filter((t) => t.id !== next.id)] }))
      await saveLocal()
      if (scope() === owner) {
        saved?.(next)
        close()
        toast(next.pinned ? '已保存模板并固定在工作台。' : '已保存到「技能市场 → 任务模板」。')
      }
    } catch (e) {
      explain('保存未完成，当前内容仍在内存中。' + safeError(e))
    } finally {
      wait(false)
    }
  }
  const invalid = inspect(pattern)
  return (
    <Modal
      title={
        imported ? '核对导入的模板' : editing ? '编辑任务模板' : seed ? '保存为任务模板' : '新建任务模板'
      }
      hint="只保存下方的文字、交付要求与技能选择。项目、附件、模型和登录信息不会自动带入。"
      extra="ly-form-design ly-brief-editor"
      wide
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!active || busy || !!cursor}
            onClick={() => void save()}
          >
            {busy ? <Spinner /> : <Save size={16} />}
            {editing ? '保存修改' : imported ? '另存到我的模板' : '保存模板'}
          </button>
        </>
      }
    >
      <div className="ly-form-design-grid">
        <div className="form-stack">
          <Field label="模板名称">
            <input
              maxLength={56}
              placeholder="如实验室周报"
              value={pattern.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </Field>
          <Field label="使用技能">
            <select
              aria-label="模板使用的技能"
              value={active?.id || ''}
              onChange={(e) => {
                const role = roles.find((r) => r.id === e.target.value)
                if (role) patch({ role: role.id, roleName: role.name })
              }}
            >
              {!active && <option value="">重新选择 · 原技能 {pattern.roleName}</option>}
              {roles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.group}
                </option>
              ))}
            </select>
          </Field>
          <p className="ly-form-note">
            选中文字后点「设为填空」。也可以把光标放在要补充的地方，或直接输入 <code>{'{{日期}}'}</code>。
          </p>
          {labels.map((key) => (
            <div key={key} className="ly-form-origin field">
              <div className="row spread">
                <label htmlFor={'ly-form-' + key}>{parts[key][0]}</label>
                <button
                  className="text-btn"
                  aria-label={parts[key][0] + '设为填空'}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => start(key)}
                >
                  <Braces size={14} />
                  设为填空
                </button>
              </div>
              <textarea
                id={'ly-form-' + key}
                ref={(el) => {
                  refs.current[key] = el
                }}
                rows={key === 'focus' ? 5 : key === 'audience' ? 1 : 3}
                maxLength={parts[key][1]}
                value={pattern.form[key]}
                placeholder={key === 'topic' ? '例如  整理{{项目}}的周报' : '可选'}
                onChange={(e) => updateForm({ [key]: e.target.value })}
              />
            </div>
          ))}
          <Deliverables form={pattern.form} patch={updateForm} />
        </div>
        <div className="ly-form-variables form-stack">
          <div className="row spread">
            <b>
              <PencilLine size={15} /> 每次填写
            </b>
            <small>{pattern.fields.length} / 12</small>
          </div>
          {!pattern.fields.length && (
            <div className="ly-form-how">
              <span>
                本周为 <del>读书小组</del> 准备纪要
              </span>
              <span>
                本周为 <mark>{'{{小组名称}}'}</mark> 准备纪要
              </span>
              <small>用填空替换人名、地点和日期等具体内容。没有填空时，整份任务单按原样复用。</small>
            </div>
          )}
          {pattern.fields.map((f, i) => (
            <div key={f.name + '-' + i} className="ly-form-var">
              <div className="row spread">
                <b>{f.name || '缺少填空名'}</b>
                <select
                  aria-label={f.name + '的填写方式'}
                  value={f.kind}
                  onChange={(e) => editField(i, { kind: e.target.value as FieldKind })}
                >
                  {Object.entries(controlNames).map(([key, name]) => (
                    <option value={key} key={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              {f.kind === 'choice' && (
                <Field label="选项，每行一项">
                  <textarea
                    rows={3}
                    value={f.choices.join('\n')}
                    onChange={(e) => editField(i, { choices: e.target.value.split('\n') })}
                    placeholder={'例会\n研讨\n复盘'}
                  />
                </Field>
              )}
              <div className="row spread">
                <small>必填</small>
                <Toggle
                  label={f.name + '必填'}
                  value={!f.optional}
                  onChange={(required) => editField(i, { optional: !required })}
                />
              </div>
            </div>
          ))}
          <div className="row spread ly-form-home-toggle">
            <span>
              <House size={16} />
              固定在工作台
            </span>
            <Toggle
              value={!!pattern.pinned}
              label="固定在工作台"
              onChange={(pinned) => patch({ pinned })}
            />
          </div>
          <p className="ly-form-note">
            固定文字和单选选项会保存在模板里。提交前请移除姓名、联系方式、账号凭据和不该重复使用的数字。
          </p>
          {imported && (
            <p className="ly-form-warning">
              内容来自外部文件，请逐项核对实际指令和交付内容。导入后仍需手动填写并发送。
            </p>
          )}
        </div>
      </div>
      <div ref={hint}>{errorCaption(issue)}</div>
      {(!!issue || !!pattern.title) && !!invalid && invalid !== issue && (
        <p className="ly-form-note">{invalid}</p>
      )}
      {cursor && (
        <SlotMaker cursor={cursor} pattern={pattern} close={() => insert(undefined)} done={insertHere} />
      )}
    </Modal>
  )
}

function SlotMaker({
  cursor,
  pattern,
  close,
  done,
}: {
  cursor: Edit
  pattern: Pattern
  close: () => void
  done: (next: Edit) => void
}) {
  const [name, fill] = useState('')
  const token = name.trim()
  const known = pattern.fields.some((v) => v.name === token)
  const good = !!token && /^[\p{L}\p{M}\p{N} _·（）()\-]{1,24}$/u.test(token)
  const text = pattern.form[cursor.part]
  const part = text.slice(cursor.from, cursor.to)
  const long = text.length - part.length + token.length + 4 > parts[cursor.part][1]
  const issue =
    !good && token
      ? '名称使用文字、数字、空格、括号或短横线。'
      : long
        ? '本段放不下这个填空。请缩短名称或先选中一段原文字。'
        : !known && pattern.fields.length >= 12
          ? '已有 12 项，可选择已有填空。'
          : ''
  const save = () => {
    if (good && !issue) done({ ...cursor, name: token })
  }
  return (
    <Modal
      title={part ? '把选中文字设为填空' : '在光标处插入填空'}
      small
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!good || !!issue} onClick={save}>
            {known ? <Check size={15} /> : <Plus size={15} />}
            {known ? '复用填空' : '插入填空'}
          </button>
        </>
      }
    >
      {part && <p className="ly-form-picked">{part}</p>}
      <Field label="填空名称">
        <input
          value={name}
          maxLength={24}
          placeholder="如项目、提交日期"
          onChange={(e) => fill(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
          }}
        />
      </Field>
      {!!pattern.fields.length && (
        <div className="ly-form-same">
          <small>
            <ChevronDown size={14} /> 同一项内容只需填一次
          </small>
          <div className="row wrap">
            {pattern.fields.map((v) => (
              <button key={v.name} className="btn sm" onClick={() => fill(v.name)}>
                {v.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {errorCaption(issue)}
    </Modal>
  )
}

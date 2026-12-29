import { useState } from 'react'
import { ArrowRight, Check, ClipboardList, PenLine } from 'lucide-react'
import type { Skill } from '../../core/types'
import { products } from '../../plans/state'
import { Field, Modal } from '../../ui/primitives'
import TaskForm from '../TaskForm'
import { formatAnswers, labels, parts, type Pattern, type Slot } from './model'

type Props = { item: Pattern; role?: Skill; edit: () => void; close: () => void }

export function OutputList({ item }: { item: Pattern }) {
  return (
    <div className="ly-form-tags">
      {item.form.check && !item.form.spec.includes('inspect') && (
        <span>
          <Check size={12} />
          先核对
        </span>
      )}
      {item.form.spec.map((v) => (
        <span key={v}>{products[v]}</span>
      ))}
    </div>
  )
}

function Input({ field, answer, put }: { field: Slot; answer: string; put: (v: string) => void }) {
  const { name, kind, optional } = field
  const title = name + (optional ? '（选填）' : '')
  return (
    <Field label={title}>
      {kind === 'choice' ? (
        <select aria-label={title} value={answer} onChange={(e) => put(e.target.value)}>
          <option value="">请选择</option>
          {field.choices.map((v) => (
            <option value={v} key={v}>
              {v}
            </option>
          ))}
        </select>
      ) : kind === 'paragraph' ? (
        <textarea
          aria-label={title}
          value={answer}
          maxLength={430}
          rows={3}
          placeholder={optional ? '可以留空，按待确认处理' : '写下需要纳入这次任务的要点'}
          onChange={(e) => put(e.target.value)}
        />
      ) : (
        <input
          aria-label={title}
          type={kind === 'date' ? 'date' : 'text'}
          inputMode={kind === 'number' ? 'decimal' : undefined}
          value={answer}
          maxLength={kind === 'number' ? 22 : 210}
          placeholder={kind === 'number' ? '只填数字' : '本次的' + name}
          onChange={(e) => put(e.target.value)}
        />
      )}
    </Field>
  )
}

export default function Fill({ item, role, edit, close }: Props) {
  const [values, change] = useState(() => new Map<string, string>())
  const [handoff, open] = useState(false)
  const { form, problem } = formatAnswers(item, values)
  const count = item.fields.filter((v) => !v.optional).length
  const filled = item.fields.filter((v) => !v.optional && values.get(v.name)?.trim()).length
  if (handoff && role)
    return <TaskForm skill={role} initial={form} close={close} back={() => open(false)} />
  return (
    <Modal
      title={item.title}
      hint={
        role ? role.name + ' · 先核对内容，再选项目和附件。填写不调用模型。' : '原技能不可用，请重新选择。'
      }
      extra="ly-form-fill"
      close={close}
      wide
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!role || !!problem} onClick={() => open(true)}>
            继续填任务单
            <ArrowRight size={16} />
          </button>
        </>
      }
    >
      <div className="ly-form-fill-grid">
        <div className="form-stack">
          <div className="row spread">
            <b>本次填写</b>
            {count > 0 && (
              <small aria-live="polite">
                必填 {filled} / {count}
              </small>
            )}
          </div>
          {!role && (
            <div className="ly-form-warning">
              <p>模板关联的「{item.roleName}」已移除或未安装。</p>
              <button className="btn sm" onClick={edit}>
                <PenLine size={14} />
                重新关联技能
              </button>
            </div>
          )}
          {item.fields.map((field) => (
            <Input
              key={field.name}
              field={field}
              answer={values.get(field.name) || ''}
              put={(v) => change((last) => new Map(last).set(field.name, v))}
            />
          ))}
          {!item.fields.length && (
            <p className="ly-form-note">这份模板没有填空。继续后可以调整所有要求。</p>
          )}
          {problem ? (
            <p className="ly-form-warning" role="status">
              {problem}
            </p>
          ) : (
            <small className="ly-form-good">
              <Check size={14} />
              可以继续核对交付要求
            </small>
          )}
        </div>
        <section className="ly-form-summary">
          <b>
            <ClipboardList size={16} />
            任务预览
          </b>
          {labels.map(
            (key) =>
              form[key] && (
                <div key={key}>
                  <small>{parts[key][0]}</small>
                  <p>{form[key]}</p>
                </div>
              ),
          )}
          <OutputList item={item} />
        </section>
      </div>
    </Modal>
  )
}

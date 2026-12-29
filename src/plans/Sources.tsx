import { useState } from 'react'
import { ChevronDown, Paperclip, Plus } from 'lucide-react'
import type { Thread } from '../core/types'
import LocalPicker, { TextList } from '../materials/LocalPicker'
import { selectionLimit, type LocalText } from '../materials/text'
import { missingSources, stepSources, type PlanPart, type WorkPlan } from './state'

type FormProps = {
  form: WorkPlan
  update: (part: Partial<WorkPlan>) => void
  thread?: Thread
  origin?: string
}
export function PlanSources({ form, update, thread, origin }: FormProps) {
  const [show, toggle] = useState(false)
  const items = form.materials ?? []
  const used =
    thread?.entries.flatMap(
      (m) => m.materialRefs?.flatMap((ref) => (ref.entry === origin ? [ref.file] : [])) || [],
    ) ?? []
  const set = (materials: LocalText[]) => {
    const steps = form.steps.map((step) => {
      const sourceIds = step.sourceIds?.filter((id) => materials.some((s) => s.id === id))
      return {
        ...step,
        sourceIds,
        sourceCount:
          stepSources(form, step).length || (materials.length && (!sourceIds || sourceIds.length))
            ? undefined
            : step.sourceCount,
      }
    })
    update({ materials, steps })
  }
  return (
    <section className="ly-plan-sources">
      <div className="row spread">
        <b>
          <Paperclip size={15} />
          计划资料{items.length ? ' · ' + items.length : ''}
        </b>
        <button className="text-btn" disabled={items.length >= selectionLimit} onClick={() => toggle(true)}>
          <Plus size={15} />
          添加资料
        </button>
      </div>
      <TextList items={items} change={set} used={used} />
      <p className="footnote">
        {items.length
          ? '只在指定步骤附上文字副本。点击资料名可核对内容，已使用的副本只读。资料不会随计划同步，回复中可能出现摘录。'
          : '文件、笔记、作品或粘贴的文字，可按步骤分配。'}
      </p>
      {show && (
        <LocalPicker items={items} close={() => toggle(false)} add={(list) => set([...items, ...list])} />
      )}
    </section>
  )
}

export function AllocateSources({
  plan,
  step,
  change,
}: {
  plan: WorkPlan
  step: PlanPart
  change: (part: Partial<PlanPart>) => void
}) {
  const all = plan.materials ?? []
  const assigned = stepSources(plan, step)
  const absent = missingSources(plan, step)
  if (!all.length && !absent) return null
  const select = (sourceIds?: string[]) => change({ sourceIds, sourceCount: undefined })
  return (
    <>
      {absent && (
        <div className="alert-panel">
          原计划这一步使用了 {step.sourceCount} 份资料。请在上方重新添加资料，或选择
          <button className="text-btn" onClick={() => select([])}>
            改为不附资料
          </button>
        </div>
      )}
      {!!all.length && (
        <details className="ly-allocate-sources">
          <summary>
            <Paperclip size={15} />
            本步资料<span>{!step.sourceIds ? '全部' : assigned.length + ' / ' + all.length}</span>
            <ChevronDown size={15} />
          </summary>
          <div className="row spread">
            <button className="text-btn" onClick={() => select()}>
              全部，含后续新增
            </button>
            <button className="text-btn" onClick={() => select([])}>
              不附资料
            </button>
          </div>
          {all.map((source) => {
            const has = assigned.some((a) => a.id === source.id)
            return (
              <label key={source.id}>
                <input
                  type="checkbox"
                  checked={has}
                  onChange={() => {
                    const keys = assigned.map((a) => a.id)
                    select(has ? keys.filter((k) => k !== source.id) : [...keys, source.id])
                  }}
                />
                <span>{source.name}</span>
              </label>
            )
          })}
          <p className="footnote">
            勾选项会以原文形式附在这一步。即使不勾选，模型仍会收到近期对话，里面可能引用过这些材料。
          </p>
        </details>
      )}
    </>
  )
}

export function PreviewSources({ items, label = '本步附上' }: { items: LocalText[]; label?: string }) {
  if (!items.length) return null
  return (
    <details className="ly-allocate-sources">
      <summary>
        <Paperclip size={15} />
        {label} {items.length} 份
        <span>{items.reduce((sum, f) => sum + f.text.length, 0).toLocaleString()} 字符</span>
        <ChevronDown size={15} />
      </summary>
      <TextList items={items} />
      <p className="footnote">长材料可能被截取。执行后可在回答的资料标记中核对本轮实际范围。</p>
    </details>
  )
}

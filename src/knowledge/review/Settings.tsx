import { useState } from 'react'
import type { CitationStyle } from '../../studio/model'
import { citeLabels } from '../../studio/research/citations'
import { Dialog } from '../ui'
import type { Review } from './model'

export type ReviewDetails = Pick<Review, 'title' | 'question' | 'criteria' | 'style'>
export function Settings({
  initial,
  save,
  close,
}: {
  initial: Review
  save: (data: ReviewDetails) => void
  close: () => void
}) {
  const [title, name] = useState(initial.title)
  const [question, ask] = useState(initial.question)
  const [criteria, define] = useState(initial.criteria)
  const [style, choose] = useState(initial.style)
  return (
    <Dialog
      title="范围与标准"
      close={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!title.trim()}
            onClick={() => save({ title: title.trim(), question, criteria, style })}
          >
            保存
          </button>
        </>
      }
    >
      <div className="form-stack">
        <label className="field">
          <span>综述名称</span>
          <input value={title} onChange={(e) => name(e.target.value)} maxLength={100} />
        </label>
        <label className="field">
          <span>研究问题</span>
          <textarea
            rows={3}
            value={question}
            maxLength={2000}
            onChange={(e) => ask(e.target.value)}
            placeholder="明确对象、比较条件、研究场景与关注指标。"
          />
        </label>
        <label className="field">
          <span>纳入与排除标准</span>
          <textarea
            rows={5}
            value={criteria}
            maxLength={4000}
            placeholder="记录年份范围、文献类型、纳入条件和具体排除理由。"
            onChange={(e) => define(e.target.value)}
          />
        </label>
        <label className="field">
          <span>综述提纲引文格式</span>
          <select value={style} onChange={(e) => choose(e.target.value as CitationStyle)}>
            {(Object.keys(citeLabels) as CitationStyle[]).map((key) => (
              <option key={key} value={key}>
                {citeLabels[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </Dialog>
  )
}

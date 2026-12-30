import { useState } from 'react'
import { ChevronDown, PencilLine, Undo2 } from 'lucide-react'
import type { CommitSummary, Origins } from './commit-note'
import './commit-note.css'

type Props = {
  note: CommitSummary
  origin: Origins
  review: string
  stale: boolean
  change: (undo: boolean) => void
}
export function CommitNote({ note, origin, review, stale, change }: Props) {
  const [show, toggle] = useState(false)
  const title = !!note.subject && !origin.subject
  const body = !!note.body && !origin.body
  const undoTitle = origin.subject?.automatic
  const undoBody = origin.body?.automatic
  const prior = Object.values(origin).some((field) => field.review !== review)
  const filled = undoTitle || undoBody
  const preview = !!note.subject && !title && !body && (!filled || prior)
  const label = !origin.subject && !origin.body ? '按暂存清单起草' : title ? '只补标题' : '只补正文'
  const undo = undoTitle && undoBody ? '撤回起草' : undoTitle ? '撤回起草的标题' : '撤回起草的正文'
  return (
    <div className="lygn" aria-label="暂存清单与本机起草" role="group">
      <div className="lygn-head">
        <span className="lygn-counts">
          {note.counts.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </span>
        {filled && (
          <button className="text-btn" type="button" disabled={stale} onClick={() => change(true)}>
            <Undo2 size={14} />
            {undo}
          </button>
        )}
        {(title || body) && (
          <button
            type="button"
            className="text-btn"
            disabled={stale}
            title="只用本页暂存路径与状态，在本机填入空白栏。不会调用模型。"
            onClick={() => {
              toggle(false)
              change(false)
            }}
          >
            <PencilLine size={14} />
            {label}
          </button>
        )}
        {preview && (
          <button
            className="text-btn"
            type="button"
            aria-expanded={show && !stale}
            disabled={stale}
            onClick={() => toggle(!show)}
          >
            <ChevronDown size={15} />
            {show && !stale ? '收起建议' : '查看本机建议'}
          </button>
        )}
      </div>
      {prior && (
        <small className="lygn-caution" role="status">
          上次填写的说明已保留，请核对本次暂存清单。
        </small>
      )}
      {!prior && filled && <small role="status">仅按本机暂存清单起草。撤回时保留你改写的内容。</small>}
      {!!note.omitted && (
        <small>
          {note.subject
            ? `另有 ${note.omitted} 个路径超出篇幅或可能敏感，请在差异页核对。`
            : '未列出可能敏感的文件名，请核对差异后自行填写。'}
        </small>
      )}
      {preview && show && !stale && (
        <div className="lygn-preview">
          <small>当前建议 · 已填写的内容不会被替换</small>
          <strong>{note.subject}</strong>
          {note.body && <pre>{note.body}</pre>}
        </div>
      )}
    </div>
  )
}

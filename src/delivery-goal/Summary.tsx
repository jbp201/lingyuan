import { Check, CircleAlert, Target } from 'lucide-react'
import type { ChatEntry } from '../core/types'
import { goalNames, receipts, validGoal } from './model'
import './goal.css'

export default function GoalSummary({ entry }: { entry: ChatEntry }) {
  const meta = entry.aim
  if (!meta || !validGoal(meta.spec)) return null
  const { spec } = meta
  const done = receipts(spec.target, entry, spec.file)
  const active = entry.state === 'running' || entry.state === 'review'
  const count = entry.rounds?.length || 0
  const Icon = done ? Check : active ? Target : CircleAlert
  const name = spec.file || goalNames[spec.target]
  return (
    <section className="ly-goal-summary" data-has-result={done > 0} aria-label="交付核对">
      <div>
        <Icon size={15} aria-hidden />
        <strong title={name}>{name}</strong>
        <span>
          {done
            ? spec.target === 'project'
              ? '已有写入回执'
              : '已生成'
            : active
              ? meta.retried
                ? '正在补做'
                : '处理中'
              : '未取得回执'}
        </span>
        <small>
          已请求 {count} / {spec.limit}
        </small>
      </div>
      {meta.previous && (
        <details>
          <summary>查看补做前的回复 · 第 {meta.retried} 次请求</summary>
          <pre>{meta.previous}</pre>
        </details>
      )}
    </section>
  )
}

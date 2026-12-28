import { ArrowUpRight, Check, Plus } from 'lucide-react'
import { warn } from '../core/app'
import { bucket, timeOf, dateLabel } from './dates'
import { rank } from './tasks'
import { usePlanner } from './actions'
import type { PlannerCompactProps } from './contracts'
import './compact.css'

function Today({ scope, open }: PlannerCompactProps) {
  const { view, store, today } = usePlanner(scope)
  const rows = view.items
    .filter((task) => ['today', 'overdue'].includes(bucket(task, today, view.now)))
    .sort(rank)
  return (
    <section className="lyd-compact" data-planner-compact="">
      <header>
        <strong>今日安排</strong>
        <small>{rows.length}</small>
        <button aria-label="查看全部日程" onClick={() => open({ id: crypto.randomUUID() })}>
          <ArrowUpRight size={16} />
        </button>
      </header>
      {rows.slice(0, 4).map((task) => {
        const late = bucket(task, today, view.now) === 'overdue'
        return (
          <div key={task.id}>
            <button
              aria-label={'完成 ' + task.title}
              onClick={() => void store.setState(task, 'done').catch(warn)}
            >
              <Check size={13} />
            </button>
            <button onClick={() => open({ id: crypto.randomUUID(), taskId: task.id })}>
              <span>{task.title}</span>
              <small className={late ? 'danger' : ''}>
                {late ? dateLabel(task) : timeOf(task.start) || '全天'}
              </small>
            </button>
          </div>
        )
      })}
      {!rows.length && view.ready && (
        <button onClick={() => open({ id: crypto.randomUUID(), date: today, title: '' })}>
          <Plus size={14} />
          添加今日安排
        </button>
      )}
      {rows.length > 4 && (
        <button onClick={() => open({ id: crypto.randomUUID() })}>另有 {rows.length - 4} 项待处理</button>
      )}
      {view.error && <span className="danger">{view.error}</span>}
    </section>
  )
}
export function PlannerCompact(props: PlannerCompactProps) {
  return <Today key={props.scope} {...props} />
}

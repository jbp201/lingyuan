import { Check, CircleAlert, Target } from 'lucide-react'
import type { ChatEntry } from '../core/types'
import { goalNames, receipts, validGoal } from './model'
import { projectProgress } from './checklist'
import { officeProgress } from './office'
import { OfficePackage, OfficeRows } from './OfficeRows'
import './goal.css'

export default function GoalSummary({ entry }: { entry: ChatEntry }) {
  const meta = entry.aim
  if (!meta || !validGoal(meta.spec)) return null
  const { spec } = meta
  if (spec.office && (entry.role !== 'assistant' || entry.origin || entry.contextForeign || entry.sentBy))
    return null
  const progress = spec.paths && projectProgress(spec.paths, entry.steps)
  const office = spec.office && officeProgress(spec.office, entry)
  const officeGoal = spec.target !== 'files' && spec.target !== 'project'
  const received = office?.done ?? progress?.done ?? receipts(spec.target, entry, spec.file) > 0
  const done = received && (!officeGoal || (entry.state === 'done' && !entry.interrupted))
  const active = entry.state === 'running' || entry.state === 'review'
  const review =
    officeGoal &&
    !done &&
    !active &&
    (office
      ? office.results.size > 0
      : entry.artifacts?.some((a) => a.kind === spec.target && a.fromReplyTable === undefined))
  const count = entry.rounds?.length || 0
  const Icon = done ? Check : active ? Target : CircleAlert
  const name = office ? '多份办公文件' : spec.file || goalNames[spec.target]
  const status =
    office?.conflict || review
      ? '待核对'
      : active && meta.retried && !office?.done
        ? '补做中'
        : office?.results.size
          ? '已生成'
          : active
            ? '处理中'
            : '未交付'
  return (
    <section className="ly-goal-summary" data-has-result={done} aria-label="交付核对">
      <div>
        <Icon size={15} aria-hidden />
        <strong title={name}>{name}</strong>
        <span aria-live={office ? 'polite' : undefined}>
          {office && spec.office
            ? status + ' ' + office.results.size + ' / ' + spec.office.length
            : entry.drawing && !done
              ? '已保留 ' + entry.drawing.layers.length + ' 层草稿'
              : progress && spec.paths
                ? progress.uncertain
                  ? '请核对回执'
                  : '已写入 ' + progress.results.size + ' / ' + spec.paths.length
                : review
                  ? '已有作品，待核对'
                  : done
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
        {office && done && !entry.importedFrom && <OfficePackage entry={entry} />}
      </div>
      {office && spec.office && <OfficeRows kinds={spec.office} progress={office} active={active} />}
      {progress && spec.paths && (
        <details className="ly-goal-progress">
          <summary>交付清单{progress.issues.length ? ' · 有语法提示' : ''}</summary>
          {spec.paths.map((path) => (
            <div key={path}>
              <bdi dir="ltr">{path}</bdi>
              <small>
                {progress.results.get(path) === 'syntax'
                  ? '已写入，检查语法'
                  : progress.results.has(path)
                    ? '已写入'
                    : active
                      ? '待写入'
                      : '无完整回执'}
              </small>
            </div>
          ))}
          <p>按本次实际写入记录核对。文件之后可能已被修改或还原。</p>
        </details>
      )}
      {meta.previous && (
        <details>
          <summary>查看补做前的回复 · 第 {meta.retried} 次请求</summary>
          <pre>{meta.previous}</pre>
        </details>
      )}
    </section>
  )
}

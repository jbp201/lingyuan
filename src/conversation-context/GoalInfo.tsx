import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { show, ui } from '../core/app'
import type { Thread } from '../core/types'
import { goalLabels, goalLimit } from '../engine/goal'
import { sourceQuote } from './goals'
import type { Report } from './inspect'

export type GoalActions = {
  disabled: boolean
  editing: boolean
  toggle: (enabled: boolean) => void
  edit: (text: string) => void
}

export default function GoalInfo({
  thread,
  report,
  actions,
  close,
}: {
  thread: Thread
  report?: Report
  actions?: GoalActions
  close: () => void
}) {
  const goals = report?.measure.goals
  if (
    !goals?.picked.length &&
    (!actions || thread.private || thread.origin || thread.localContext || thread.historyRange)
  )
    return null
  const rows = (goals?.picked ?? []).map((point) => {
    const row = report?.rows?.[point.index]
    const text = row?.state === 'budget' && !row.hidden ? sourceQuote(thread, point) : undefined
    return { label: goalLabels[point.kind], index: point.index, text }
  })
  const canEdit = rows.length > 0 && rows.every((row) => row.text)
  const occupied = !!actions?.disabled
  function jump(index: number) {
    const entry = thread.entries[index]
    if (!entry || ui().page !== 'thread' || ui().thread !== thread.id) return
    close()
    show({ focusEntry: entry.id })
  }
  return (
    <section className="ly-cctx-goals" data-choice={!!actions}>
      <details>
        <summary>
          <span>
            {actions ? '保留上次目标' : '上次目标摘录'}
            {goals ? ' · ' + rows.length + ' 条，' + goals.chars + ' 字符' : ''}
          </span>
          <ChevronDown size={15} />
        </summary>
        {!!rows.length && (
          <>
            <small>仅引用以下片段并说明来源。交付名称只代表当时记录。</small>
            {rows.map((row) => (
              <div className="ly-cctx-goal" key={row.index}>
                <div>
                  <b>{row.label}</b>
                  {row.text && ui().page === 'thread' && ui().thread === thread.id ? (
                    <button
                      className="text-btn"
                      type="button"
                      onClick={() => jump(row.index)}
                      aria-label={'定位摘录来源消息 ' + (row.index + 1)}
                    >
                      消息 {row.index + 1}
                      <ArrowUpRight size={13} />
                    </button>
                  ) : row.text ? (
                    <small>消息 {row.index + 1}</small>
                  ) : null}
                </div>
                <p>{row.text || '来源已变化或受限，无法还原当时原文。'}</p>
              </div>
            ))}
          </>
        )}
        {actions ? (
          <>
            {!goals && (
              <small>
                {thread.goalRelay?.off
                  ? '已关闭。重新开启只从之后完成的问答开始。'
                  : thread.usePriorMaterials === false
                    ? '上文资料复用已关闭，自动摘录暂停。'
                    : report?.measure.omitted
                      ? '没有符合条件的上次目标，或剩余空间不足。此次未额外带入摘录。'
                      : '上文能完整带入时不重复引用。'}
              </small>
            )}
            {canEdit && (
              <div>
                <button
                  className="text-btn"
                  type="button"
                  disabled={occupied}
                  onClick={() => actions.edit(rows.map((r) => r.label + '　' + r.text).join('\n'))}
                >
                  {actions.editing ? '继续编辑已有摘录' : '用这几条开始手动整理'}
                </button>
                <small>手动摘录将替代原上文，请补上还需要的近期内容。</small>
              </div>
            )}
            <small>
              早期问答放不下时，最多附加 {goalLimit}{' '}
              字符的提问、要求、交付名称和说明。不另发请求，随正常输入计费。
              关闭会清除接续位置，普通上文规则不变。
            </small>
          </>
        ) : (
          <small>可到「下次提问」关闭「保留上次目标」或改用手动整理。</small>
        )}
      </details>
      {actions && (
        <label>
          <input
            type="checkbox"
            aria-label="保留上次目标"
            checked={!thread.goalRelay?.off}
            disabled={occupied}
            onChange={(e) => actions.toggle(e.target.checked)}
          />
          {thread.goalRelay?.off ? '已关' : '已开'}
        </label>
      )}
    </section>
  )
}

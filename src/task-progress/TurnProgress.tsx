import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  Circle,
  CircleAlert,
  CircleDot,
  ListChecks,
} from 'lucide-react'
import { show, ui, toast, threadById } from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import { activeDraft, editCodeDraft, useProjectChat } from '../core/project-chat'
import { modelTarget, isModelTarget } from '../core/quick-binding'
import { itemCounts, leftover, progressRecord } from './model'
import './progress.css'

const statuses = {
  pending: ['待办', Circle],
  completed: ['完成', Check],
  blocked: ['受阻', CircleAlert],
  in_progress: ['进行中', CircleDot],
} as const

export default function TurnProgress({
  entry,
  thread,
  code,
}: {
  entry: ChatEntry
  thread: Thread
  code: boolean
}) {
  const snapshot = progressRecord(entry.steps)
  if (!snapshot) return null
  const { list, summary } = snapshot
  if (!list)
    return (
      <div className="ly-progress-remote">
        <ListChecks size={15} />
        {summary}
      </div>
    )
  const { done, current, total, blocked } = itemCounts(list)
  const active = !thread.sourceUnavailable && (entry.state === 'running' || entry.state === 'review')
  const label =
    active && current
      ? current.title
      : done === total
        ? '清单已完成'
        : blocked
          ? blocked + ' 项受阻'
          : total - done + ' 项待确认'
  const remaining = leftover(list)
  const canResume =
    !!remaining &&
    !active &&
    !thread.origin &&
    !entry.windowTask &&
    !entry.origin &&
    !entry.sentBy &&
    !thread.sourceUnavailable
  const append = () => {
    const target = modelTarget(thread, code)
    const original = threadById(thread.id)?.entries.find((s) => s.id === entry.id)
    const latest = progressRecord(original?.steps)?.list
    if (!isModelTarget(target) || !latest || leftover(latest) !== remaining) {
      toast('进度或项目已变化，请重新选择。', 'alert')
      return
    }
    const before = code ? activeDraft(useProjectChat.getState().session).text : ui().draft
    if (before.trimEnd().endsWith(remaining)) return toast('未完成项已在草稿中。')
    const text = [before, remaining].filter(Boolean).join('\n\n')
    if (text.length > 60000) return toast('合并后超过输入长度，请先缩短草稿。', 'alert')
    if (code) editCodeDraft({ text }, true)
    else {
      show({ draft: text, focusEntry: undefined })
      requestAnimationFrame(() => {
        if (isModelTarget(target)) document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()
      })
    }
    toast('已加入草稿，检查后发送。')
  }
  return (
    <details className="ly-turn-progress" data-live={active}>
      <summary aria-label={summary + '，' + label}>
        <ListChecks size={16} />
        <span className="ly-progress-number">
          {done}/{total}
        </span>
        <span className="ly-progress-headline">{label}</span>
        <ChevronDown size={14} />
      </summary>
      <ol>
        {list.map((item) => {
          const [caption, Icon] = statuses[item.status]
          return (
            <li key={item.title} data-state={item.status}>
              <Icon size={14} aria-hidden />
              <span>{item.title}</span>
              <small>{item.status === 'in_progress' && !active ? '待确认' : caption}</small>
            </li>
          )
        })}
      </ol>
      <div className="ly-progress-foot">
        <small>由模型更新</small>
        {canResume && (
          <button type="button" onClick={append}>
            <ArrowDownToLine size={14} />
            未完成项加入草稿
          </button>
        )}
      </div>
    </details>
  )
}

import { lazy, Suspense, useState } from 'react'
import { Check, ChevronDown, CircleAlert, Clock3, ListChecks, Pause, TimerReset } from 'lucide-react'
import type { AuditEntry } from '../engine'
import type { ChatEntry, Thread } from '../core/types'
import { Spinner } from './primitives'
import { npmReview, taskList } from '../code/project-tasks/protocol'
import { repeatedCheck } from '../code/project-tasks/recheck'
import { localReview as caseReview } from '../code/module-cases/schema'
const ModuleRecord = lazy(() => import('../code/module-cases/Record'))
const TaskRecord = lazy(() => import('../code/project-tasks/TaskRecord'))
const HistoryLinks = lazy(() => import('../project-recall/Links'))
const FileRecord = lazy(() => import('../code/read-records/FileRecord'))
const PythonRecord = lazy(() =>
  import('../code/python-project/agent/Output').then((m) => ({ default: m.RecordButton })),
)

import { names, states, displayStep } from '../activity/labels'

function headline(s: AuditEntry) {
  const title = s.summary?.trim()
  if (title && title !== s.name) return title
  return names[s.name] || title || '工具操作'
}

function Step({
  step,
  remote,
  offline,
  entry,
  thread,
}: {
  step: AuditEntry
  remote: boolean
  offline: boolean
  entry: ChatEntry
  thread: Thread
}) {
  const file = step.name === 'search_files' || step.name === 'read_file'
  const projectTask = (step.name === taskList || npmReview(step)) && !!step.result
  const count =
    !remote &&
    caseReview(step) &&
    step.decision === 'allowed' &&
    step.reference?.startsWith('module-cases:')
      ? /^本机用例 · ([0-6] \/ [1-6] 通过)(?:\n|$)/u.exec(step.result ?? '')?.[1]
      : undefined
  const [open, toggle] = useState(false)
  const working = step.status === 'pending' || step.status === 'running'
  const Icon =
    step.status === 'success' ? Check : working ? Clock3 : step.status === 'error' ? CircleAlert : Pause
  return (
    <details
      className="tool-call"
      data-state={step.status}
      data-ly-step-ordinal={entry.steps?.indexOf(step)}
      onToggle={(event) => toggle(event.currentTarget.open)}
    >
      <summary>
        {working && !offline ? <Spinner /> : <Icon size={15} aria-hidden />}
        <span>{headline(step)}</span>
        <small>{working && offline ? '设备离线' : count || states[step.status]}</small>
        <ChevronDown size={14} />
      </summary>
      {open && (
        <>
          {!file && !projectTask && step.note && <p>{step.note}</p>}
          {remote ? (
            <p className="footnote">操作参数和详细结果仅在原设备上显示。</p>
          ) : file ? (
            <Suspense fallback={<Spinner />}>
              <FileRecord step={step} entry={entry} thread={thread} />
            </Suspense>
          ) : projectTask ? (
            <Suspense fallback={<Spinner />}>
              <TaskRecord step={step} thread={thread} entry={entry} />
            </Suspense>
          ) : caseReview(step) ? (
            <Suspense fallback={<Spinner />}>
              <ModuleRecord step={step} thread={thread} entry={entry} />
            </Suspense>
          ) : (
            <pre>{step.result || JSON.stringify(step.args, null, 2)}</pre>
          )}
          {!remote &&
            step.name === 'search_project_chats' &&
            step.status === 'success' &&
            step.reference && (
              <Suspense fallback={null}>
                <HistoryLinks thread={thread} value={step.reference} />
              </Suspense>
            )}
          {!remote &&
            step.name === 'run_python_project' &&
            step.reference?.startsWith('project-python:') && (
              <Suspense fallback={<Spinner />}>
                <PythonRecord entry={entry.id} reference={step.reference} />
              </Suspense>
            )}
        </>
      )}
    </details>
  )
}

export default function ActionTrace({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const visible = entry.steps?.filter((s) => displayStep(s, !!thread.origin))
  if (!visible?.length) return null
  if (visible.length === 1)
    return (
      <div className="ly-action-trace ly-single-step">
        <Step
          step={visible[0]}
          entry={entry}
          thread={thread}
          key={visible[0].id}
          remote={!!thread.origin}
          offline={!!thread.sourceUnavailable}
        />
      </div>
    )
  const working = visible.find((s) => s.status === 'running' || s.status === 'pending')
  const complete = visible.filter((s) => s.status === 'success').length
  const problems = visible.length - complete - (working ? 1 : 0)
  const rechecked =
    problems && !working && !thread.origin && !thread.sourceUnavailable ? repeatedCheck(visible) : undefined
  const recovered =
    problems > 0 &&
    (entry.artifacts?.length || entry.outputs?.length) &&
    visible.every(
      (step, i) =>
        step.status === 'success' ||
        (step.status === 'error' &&
          [
            'create_work',
            'create_files',
            'compose_svg',
            'revise_document',
            'revise_slides',
            'revise_workbook',
            'revise_files',
          ].includes(step.name) &&
          visible
            .slice(i + 1)
            .some(
              (v) => v.name === step.name && v.status === 'success' && v.args?.kind === step.args?.kind,
            )),
    )
  const label = working
    ? headline(working)
    : rechecked
      ? rechecked
      : recovered
        ? '已生成文件 · 此前有 ' + problems + ' 次尝试未成功'
        : problems
          ? '完成 ' + complete + ' 步，另有 ' + problems + ' 步未完成'
          : '已完成 ' + complete + ' 步'
  const needsReview = problems > 0 && !recovered && !rechecked
  const Icon = working ? TimerReset : needsReview ? CircleAlert : ListChecks
  return (
    <details className="ly-action-trace" data-state={working ? 'active' : needsReview ? 'review' : 'done'}>
      <summary aria-label={'查看操作记录 · ' + label}>
        {working && !thread.sourceUnavailable ? <Spinner /> : <Icon size={16} />}
        <span>{label}</span>
        {working && <small>{thread.sourceUnavailable ? '设备离线' : states[working.status]}</small>}
        <ChevronDown size={15} />
      </summary>
      <div className="ly-action-history">
        {visible.map((step) => (
          <Step
            step={step}
            entry={entry}
            thread={thread}
            key={step.id}
            remote={!!thread.origin}
            offline={!!thread.sourceUnavailable}
          />
        ))}
      </div>
    </details>
  )
}

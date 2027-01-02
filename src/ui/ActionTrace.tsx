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

import { displayStep } from '../activity/labels'
import {
  headline,
  problemStep,
  retryDelivered,
  stepHint,
  stepState,
  traceLabel,
  unfinished,
} from './operation-copy'
import './operation-trace.css'

function Outcome({ step, entry }: { step: AuditEntry; entry: ChatEntry }) {
  const [raw, show] = useState(false)
  const result = step.result?.trim()
  const hint = stepHint(step, entry)
  const simple =
    result && result.length <= 220 && result.split('\n').length <= 4 && !/^[{\[<]/u.test(result)
  if (simple && !hint) return <p className="ly-step-text">{result}</p>
  const details = result ? result !== hint : Object.keys(step.args ?? {}).length > 0
  return (
    <>
      {hint && <p className="ly-step-text">{hint}</p>}
      {details && (
        <details className="ly-step-payload" onToggle={(e) => show(e.currentTarget.open)}>
          <summary>
            <ChevronDown size={13} aria-hidden />
            {result
              ? step.status === 'error'
                ? '查看错误详情'
                : problemStep(step)
                  ? '查看操作记录'
                  : '查看完整结果'
              : '查看操作参数'}
          </summary>
          {raw && <pre>{step.result || JSON.stringify(step.args, null, 2)}</pre>}
        </details>
      )}
      {!hint && !details && <p>没有额外的结果记录。</p>}
    </>
  )
}

function Step({
  step,
  remote,
  offline,
  entry,
  thread,
  reveal,
}: {
  step: AuditEntry
  remote: boolean
  offline: boolean
  entry: ChatEntry
  thread: Thread
  reveal?: () => void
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
  const active = entry.state === 'running' || entry.state === 'review'
  const working = active && unfinished(step)
  const Icon =
    step.status === 'success' ? Check : working ? Clock3 : step.status === 'error' ? CircleAlert : Pause
  return (
    <details
      className="tool-call"
      data-state={step.status}
      data-ly-step-ordinal={entry.steps?.indexOf(step)}
      onToggle={(event) => {
        if (event.currentTarget.open && step.status === 'success') reveal?.()
        toggle(event.currentTarget.open)
      }}
    >
      <summary>
        {working && step.status === 'running' && !offline ? <Spinner /> : <Icon size={15} aria-hidden />}
        <span>{headline(step, remote)}</span>
        <small>{count || stepState(step, active, offline)}</small>
        <ChevronDown size={14} />
      </summary>
      {open && (
        <>
          {!remote && !file && !projectTask && step.note && <p>{step.note}</p>}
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
            <Outcome step={step} entry={entry} />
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
  const [filter, limit] = useState(false)
  const visible = entry.steps?.filter((s) => displayStep(s, !!thread.origin))
  if (!visible?.length || entry.state === 'queued') return null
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
  const active = entry.state === 'running' || entry.state === 'review'
  const working = active ? visible.find(unfinished) : undefined
  const problems = visible.filter((s) => problemStep(s) || (!active && unfinished(s))).length
  const rechecked =
    problems && !working && !thread.origin && !thread.sourceUnavailable ? repeatedCheck(visible) : undefined
  const recovered = !thread.origin && !working && problems > 0 && retryDelivered(visible, entry)
  const runningFiles =
    working && active && !thread.sourceUnavailable
      ? visible.filter((s) => s.name === 'read_file' && s.status === 'running').length
      : 0
  const label =
    runningFiles > 1
      ? '同时读取 ' + runningFiles + ' 个文件'
      : working
        ? headline(working, !!thread.origin)
        : rechecked
          ? rechecked
          : recovered
            ? '已生成文件 · 此前有 ' + problems + ' 次尝试未成功'
            : traceLabel(visible, active)
  const needsReview = problems > 0 && !recovered && !rechecked
  const Icon = working
    ? working.status === 'pending'
      ? Clock3
      : TimerReset
    : needsReview
      ? CircleAlert
      : ListChecks
  const filterable = !working && problems > 0 && problems < visible.length
  const focused = filterable && filter
  const state = working && stepState(working, active, !!thread.sourceUnavailable)
  return (
    <details
      className="ly-action-trace"
      data-state={working ? 'active' : needsReview ? 'review' : 'done'}
      data-issues={focused || undefined}
    >
      <summary aria-label={['查看操作记录', label, state].filter(Boolean).join(' · ')}>
        {working?.status === 'running' && !thread.sourceUnavailable ? <Spinner /> : <Icon size={16} />}
        <span>{label}</span>
        {state && <small>{state}</small>}
        <ChevronDown size={15} />
      </summary>
      {filterable && (
        <button
          className="ly-step-filter"
          type="button"
          aria-pressed={focused}
          onClick={(event) => {
            // Keep every record addressable from the task timing panel.
            if (!focused)
              event.currentTarget.parentElement
                ?.querySelectorAll<HTMLDetailsElement>('.tool-call[data-state="success"][open]')
                .forEach((el) => {
                  el.open = false
                })
            limit(!focused)
          }}
        >
          {focused ? '显示全部 ' + visible.length + ' 步' : '只看未完成的 ' + problems + ' 步'}
        </button>
      )}
      <div className="ly-action-history">
        {visible.map((step) => (
          <Step
            step={step}
            entry={entry}
            thread={thread}
            key={step.id}
            remote={!!thread.origin}
            offline={!!thread.sourceUnavailable}
            reveal={focused ? () => limit(false) : undefined}
          />
        ))}
      </div>
    </details>
  )
}

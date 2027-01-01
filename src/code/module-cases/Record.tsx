import { useEffect, useState, useSyncExternalStore } from 'react'
import { useCode } from '../../core/workspace'
import { scope, threadById } from '../../core/app'
import { priorRequest } from '../../core/recovery'
import { onDevice, type TaskRecordProps } from '../project-tasks/origin'
import { localReview, offerCases } from './schema'
import Results from './Results'
import Replay, { type ReplayRequest } from './Replay'

const idle = () => () => {}
export default function Record({ entry, step, thread }: TaskRecordProps) {
  const work = useCode((s) => (s.owner === scope() ? s.workspace : null))
  const [request, open] = useState<ReplayRequest>()
  const checks = useSyncExternalStore(work?.subscribe ?? idle, () => {
    if (
      !work ||
      !onDevice(thread, entry) ||
      !thread.workspace ||
      thread.workspace.id !== work.project?.id ||
      !step.reference ||
      step.decision !== 'allowed' ||
      !entry.steps?.includes(step)
    )
      return
    const row = work
      .getState()
      .runs.find((item) => item.runId === entry.id && 'module-cases:' + item.id === step.reference)
    if (row?.checks?.thread === thread.id && row.checks.lease === work.project.lease) return row.checks
  })
  function active() {
    const view = useCode.getState()
    const current = threadById(thread.id)
    if (
      !work ||
      view.owner !== scope() ||
      work !== view.workspace ||
      !current ||
      !current.workspace ||
      work.project?.id !== current.workspace.id
    )
      return false
    const source = current.entries.find((v) => v.id === entry.id)
    if (!source || !onDevice(current, source) || (source.state !== 'done' && source.state !== 'failed'))
      return false
    const question = priorRequest(current, source)
    return (
      !!question &&
      offerCases(current, question) &&
      !!source.steps?.some(
        (v) =>
          v.id === step.id && v.reference === step.reference && v.decision === 'allowed' && localReview(v),
      )
    )
  }
  const live =
    request && request.work === work && work.project?.lease === request.prior.lease && request.active()
  useEffect(() => {
    if (request && !live) open(undefined)
  }, [request, live])
  return (
    <>
      {checks ? (
        <Results
          report={checks}
          again={work && active() ? () => open({ work, prior: checks, active }) : undefined}
        />
      ) : (
        <p className="footnote">
          {step.result || '等待本机核对。'}
          {step.reference ? ' 明细只在原项目最近的运行记录中保留。' : ''}
        </p>
      )}
      {request && live && <Replay request={request} close={() => open(undefined)} />}
    </>
  )
}

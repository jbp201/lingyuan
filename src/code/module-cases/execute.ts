import stage from './stage.js?raw'
import caller from './call.js?raw'
import type { CommandResult } from '../contracts'
import { exportModule, type LocalModule } from '../modules'
import { mountFrame, type Page } from '../preview'
import type { CodeWorkspace, LocalCommand } from '../workspace'
import {
  describe,
  judge,
  limits,
  specification,
  type CaseReport,
  type Outcome,
  type Specification,
} from './cases'

type ModuleRun = Extract<LocalCommand, { type: 'isolated' }>

async function sameInputs(
  workspace: CodeWorkspace,
  bundle: LocalModule,
  lease: string,
  allowed: () => boolean,
) {
  for (const source of bundle.sources) {
    if (!allowed()) return false
    // A manual run can use a reviewed draft. An assistant never gets one.
    if (!source.draft) {
      if (workspace.isDirty(source.path)) return false
      const saved = await workspace.read(source.path, lease)
      if (
        saved.path !== source.path ||
        saved.text !== source.text ||
        (source.version !== undefined && saved.version !== source.version)
      )
        return false
    }
  }
  return (
    allowed() &&
    bundle.sources.every((source) => {
      const tab = workspace.getState().tabs.find((t) => t.path === source.path)
      if (source.draft !== workspace.isDirty(source.path)) return false
      return source.draft ? tab?.text === source.text : true
    })
  )
}

// Use the same opaque, CSP-pinned document as the local previews. Only
// app-owned bootstrap code runs there. A new worker receives one input at
// a time, never the expected values or the host's comparison function.
function runSnapshot(
  bundle: LocalModule,
  spec: Specification,
  signal: AbortSignal,
  allowed: () => boolean,
  accept: (i: number, outcome: Outcome) => void,
) {
  const token = crypto.randomUUID()
  const name = 'ly-module-stage.js'
  const page: Page = {
    mode: 'page',
    html: '<script src="' + name + '"></script>',
    files: new Map([
      [name, '(' + stage + '\n)(' + JSON.stringify(token) + ',' + JSON.stringify(caller) + ')'],
    ]),
  }
  return new Promise<void>((resolve) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.title = '本机模块用例'
    let port: MessagePort | undefined,
      dispose: (() => void) | undefined,
      timer: ReturnType<typeof setTimeout> | undefined
    let finished = false,
      index = 0,
      started = 0,
      deadline = 0
    function close() {
      if (finished) return
      finished = true
      clearTimeout(timer)
      window.removeEventListener('message', connect)
      signal.removeEventListener('abort', stop)
      port?.postMessage('stop')
      port?.close()
      dispose?.()
      frame.remove()
      resolve()
    }
    function halt(status: 'unavailable' | 'timeout' | 'stopped') {
      if (finished) return
      if (index < spec.cases.length) accept(index, { status })
      close()
    }
    function stop() {
      halt('stopped')
    }
    function issue() {
      if (!allowed()) return stop()
      const left = 8000 - (performance.now() - started)
      if (left <= 0) return halt('timeout')
      clearTimeout(timer)
      const remaining = Math.min(left, limits.milliseconds)
      deadline = performance.now() + remaining
      timer = setTimeout(() => halt('timeout'), remaining)
      try {
        port!.postMessage({
          index,
          args: spec.cases[index].args,
          ...(index === 0 && { name: spec.exportName, program: exportModule(bundle), limits }),
        })
      } catch {
        halt('unavailable')
      }
    }
    function connect(event: MessageEvent) {
      if (
        finished ||
        port ||
        event.source !== frame.contentWindow ||
        event.origin !== 'null' ||
        event.data !== token ||
        event.ports.length !== 1
      )
        return
      window.removeEventListener('message', connect)
      port = event.ports[0]
      started = performance.now()
      port.onmessageerror = () => halt('unavailable')
      port.onmessage = ({ data }) => {
        if (finished) return
        if (!allowed()) return stop()
        if (!data || data.index !== index) return halt('unavailable')
        // Timers can be delayed when a window is in the background. A late
        // worker value cannot become a match just because its timer was late.
        if (performance.now() >= deadline) return halt('timeout')
        const outcome = judge(spec.cases[index], data.result)
        accept(index++, outcome)
        if (
          index >= spec.cases.length ||
          ['missing', 'load', 'timeout', 'unavailable'].includes(outcome.status)
        )
          close()
        else issue()
      }
      issue()
    }
    if (!allowed()) return stop()
    signal.addEventListener('abort', stop, { once: true })
    window.addEventListener('message', connect)
    timer = setTimeout(() => halt('unavailable'), 4500)
    try {
      dispose = mountFrame(
        frame,
        page,
        (_message, error) => {
          if (error) halt('unavailable')
        },
        () => {},
      )
      document.body.append(frame)
    } catch {
      halt('unavailable')
    }
  })
}

export async function runCases(
  workspace: CodeWorkspace,
  action: ModuleRun,
  id: string,
  signal: AbortSignal,
  progress: (r: CaseReport) => void,
): Promise<CommandResult> {
  const { checks, bundle, lease } = action
  if (
    !checks ||
    !bundle ||
    action.source.path !== bundle.entry ||
    !bundle.sources.length ||
    (action.runId && (!checks.thread || !checks.active || bundle.sources.some((source) => source.draft)))
  )
    throw Error('用例快照不可用，请重新核对。')
  const spec = specification(checks.spec.exportName, checks.spec.cases)
  const begin = performance.now()
  const allowed = () =>
    !signal.aborted && workspace.project?.lease === lease && (!checks.active || checks.active())
  const base = {
    path: bundle.entry,
    lease,
    spec,
    files: bundle.units.length,
    drafts: bundle.sources.filter((s) => s.draft).length,
    thread: checks.thread,
  }
  const outcomes = spec.cases.map((): Outcome => ({ status: 'pending' }))
  const publish = () => progress({ ...base, outcomes: [...outcomes] })
  const accept = (i: number, row: Outcome) => {
    outcomes[i] = row
    publish()
  }
  publish()
  let valid = false
  try {
    valid = await sameInputs(workspace, bundle, lease, allowed)
  } catch {
    /* removed or no longer accessible */
  }
  if (!allowed()) accept(0, { status: 'stopped' })
  else if (!valid) accept(0, { status: 'changed' })
  else await runSnapshot(bundle, spec, signal, allowed, accept)
  for (let i = 0; i < outcomes.length; i++)
    if (outcomes[i].status === 'pending') outcomes[i] = { status: 'skipped' }
  publish()
  const status =
    !allowed() || outcomes.some((o) => o.status === 'stopped')
      ? 'cancelled'
      : outcomes.some((o) => o.status === 'timeout')
        ? 'timeout'
        : outcomes.every((o) => o.status === 'match')
          ? 'finished'
          : 'failed'
  return {
    requestId: id,
    status,
    exitCode: status === 'finished' ? 0 : status === 'failed' ? 1 : null,
    output: describe(outcomes),
    truncated: false,
    durationMs: Math.round(performance.now() - begin),
  }
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, CircleAlert, CircleStop, RotateCw } from 'lucide-react'
import { scope, useStoreStatus } from '../../core/app'
import type { ChatEntry, Thread } from '../../core/types'
import type { FileSet } from '../../delivery/files'
import type { AuditEntry } from '../../engine/contracts'
import { denied, stepsFor, verified, type Reason, type Report, type Step } from './contract'
import { currentCopy, executeCopy } from './run'
import { describe, outcome, revision, snapshot, type Copy } from './snapshot'
import './record.css'

type Props = { thread: Thread; entry: ChatEntry; step: AuditEntry; set: FileSet }
type Checked = { copy: Copy; steps: Step[]; version: string; report: Report }

async function read(copy: Copy, step: AuditEntry): Promise<Checked | undefined> {
  const parts = step.reference?.split(':')
  if (
    step.name !== 'check_page' ||
    step.risk !== 'command' ||
    step.decision !== 'allowed' ||
    !parts ||
    parts.length !== 6 ||
    parts[0] !== 'page' ||
    parts[1] !== copy.set.id ||
    !['success', 'error'].includes(step.status)
  )
    return
  const steps = stepsFor(step.args.steps)
  const version = await revision(copy, steps)
  if (version !== parts[2]) return
  const report = verified(
    { code: parts[3] as Reason, done: Number(parts[4]), errors: Number(parts[5]) },
    steps.length,
  )
  if ((report.code === 'ok') !== (step.status === 'success')) return
  return { copy, steps, version, report }
}

export default function PageRecord({ thread, entry, set, step }: Props) {
  const owner = useStoreStatus((s) => s.scope)
  const copy = useMemo(
    () => ({ owner, thread: thread.id, run: entry.id, set }),
    [owner, thread.id, entry.id, set],
  )
  const [checked, accept] = useState<Checked>()
  const [stale, mark] = useState(false)
  const [open, expand] = useState(false)
  useEffect(() => {
    let live = true
    accept(undefined)
    mark(false)
    void read(copy, step)
      .then((value) => {
        if (live) {
          accept(value)
          mark(!value)
        }
      })
      .catch(() => {
        if (live) mark(true)
      })
    return () => {
      live = false
    }
  }, [copy, step])
  if (
    thread.origin ||
    entry.windowTask ||
    entry.sentBy ||
    entry.contextForeign ||
    entry.role !== 'assistant' ||
    !entry.outputs?.includes(set) ||
    !entry.steps?.some(
      (s) =>
        s.name === 'create_files' &&
        s.decision === 'allowed' &&
        s.status === 'success' &&
        s.reference === 'files:' + set.id &&
        !s.fromText,
    )
  )
    return null
  if (!checked || checked.copy !== copy)
    return stale ? <p className="ly-page-report">无法核对原始版本，旧记录不适用于当前文件。</p> : null
  const { report, steps } = checked
  const ok = report.code === 'ok'
  const uncertain = ['blocked', 'stopped', 'timeout', 'runtime', 'limit', 'unavailable'].includes(
    report.code,
  )
  const Icon = ok ? CheckCircle2 : CircleAlert
  return (
    <details
      className="ly-page-report"
      data-ok={ok}
      onToggle={(e) => {
        if (e.target === e.currentTarget) expand(e.currentTarget.open)
      }}
    >
      <summary>
        <Icon size={15} />
        <span>
          {ok ? '网页交互复核' : '交互复核未通过'} · {outcome(report, steps.length)}
        </span>
        <ChevronDown size={14} />
      </summary>
      {open && (
        <section>
          <ol>
            {steps.map((item, i) => (
              <li key={i}>
                <span>
                  {i + 1}. {describe(item)}
                </span>
                <small>
                  {i < report.done
                    ? ['click', 'fill'].includes(item.op)
                      ? '已操作'
                      : '已核对'
                    : uncertain
                      ? '未确认'
                      : i === report.done
                        ? '未通过'
                        : '未执行'}
                </small>
              </li>
            ))}
          </ol>
          <p>生成文件本身不运行代码。以上是单独复核副本的记录，仅覆盖所列步骤。</p>
          {entry.state === 'done' && currentCopy(copy) && <Repeat check={checked} />}
        </section>
      )}
    </details>
  )
}

function Repeat({ check }: { check: Checked }) {
  const { copy, version, steps } = check
  const api = window.lingyuan!.pageCheck!
  const [ready, stage] = useState<{ call: string; ticket: string }>()
  const [source, review] = useState<[string, string][]>([])
  const [reading, toggle] = useState(false)
  const [latest, show] = useState<Report>()
  const [running, run] = useState(false)
  const [stale, invalid] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => {
    let live = true
    let ticket = ''
    const call = crypto.randomUUID()
    void snapshot(copy, steps, call, true)
      .then((plan) => {
        if (!live) return
        if (!currentCopy(copy) || version !== plan.version) throw Error()
        ticket = api.stage(plan.job)
        review(plan.source)
        stage({ ticket, call })
      })
      .catch(() => {
        if (live) invalid(true)
      })
    return () => {
      live = false
      abort.current?.abort()
      abort.current = null
      if (ticket) api.stop(ticket)
    }
  }, [check, latest, api])
  async function repeat() {
    if (!ready || abort.current || scope() !== copy.owner) return
    const control = (abort.current = new AbortController())
    stage(undefined)
    run(true)
    const result = await executeCopy(copy, api, ready.ticket, control.signal).catch(() =>
      denied('unavailable'),
    )
    if (abort.current !== control) return
    run(false)
    abort.current = null
    show(result)
  }
  if (stale) return <p>无法核实当前副本，请手动查看效果。</p>
  return (
    <>
      {source.length > 0 && (
        <details className="ly-page-sources" onToggle={(e) => toggle(e.currentTarget.open)}>
          <summary>查看复验源码 · {source.length} 个文件</summary>
          {reading &&
            source.map(([path, text]) => (
              <div key={path}>
                <strong>{path}</strong>
                <pre>{text}</pre>
              </div>
            ))}
        </details>
      )}
      <div className="ly-page-repeat">
        <span role="status">
          {running
            ? '正在隔离复核…'
            : latest
              ? (latest.code === 'ok' ? '本机复验 · ' : '本机复验未通过 · ') + outcome(latest, steps.length)
              : '复验会重新运行这份网页和脚本，结果仅在这里显示。'}
        </span>
        {running ? (
          <button type="button" className="btn sm" onClick={() => abort.current?.abort()}>
            <CircleStop size={14} />
            停止
          </button>
        ) : (
          <button
            type="button"
            className="btn sm"
            disabled={!ready}
            onClick={() => void repeat()}
            data-ly-check-run={copy.run}
            data-ly-check-call={ready?.call}
            data-ly-check-ticket={ready?.ticket}
          >
            <RotateCw size={14} />
            本机复验
          </button>
        )}
      </div>
    </>
  )
}

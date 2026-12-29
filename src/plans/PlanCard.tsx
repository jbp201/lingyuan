import { lazy, Suspense, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  CalendarPlus,
  Check,
  ChevronDown,
  ClipboardList,
  CircleAlert,
  CircleCheck,
  Copy,
  Ellipsis,
  FileDown,
  FilePenLine,
  ListChecks,
  PackageOpen,
  Pause,
  Play,
  ReceiptText,
  RotateCcw,
  SkipForward,
  SquarePen,
} from 'lucide-react'
import { go, id, openPlan, openThread, show, toast, ui, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { earlierMaterials } from '../core/history'
import RemoteStep from './RemoteStep'
import { useActors } from './actors'
import { PreviewSources } from './Sources'
import { skillById } from '../core/skills'
import { busy } from '../core/runner'
import type { Thread, ChatEntry } from '../core/types'
import { platform } from '../platform'
import { IconButton, Modal, Spinner, Toggle } from '../ui/primitives'
import { executePlan, markPart, pausePlan, planBlock, usePlanJobs } from './actions'
import {
  latestPlan,
  missingSources,
  stepSources,
  completedPart,
  settledPart,
  products,
  planBody,
  roughPlan,
  stateLabels,
  summarize,
  type PlanRow,
  type PlanSummary,
  type WorkPlan,
} from './state'
import './plan.css'

const Editor = lazy(() => import('./Editor'))
const TaskUsage = lazy(() => import('../ui/TaskUsage'))
export function NewPlan({ project }: { project?: string }) {
  const [open, set] = useState(false)
  return (
    <>
      <IconButton icon={ListChecks} label="新建任务计划" onClick={() => set(true)} />
      {open && (
        <Suspense fallback={<Spinner />}>
          <Editor project={project} close={() => set(false)} />
        </Suspense>
      )}
    </>
  )
}
type Ref = { thread: Thread; entry: ChatEntry }
export function AnswerToPlan({ thread, entry }: Ref) {
  const [open, set] = useState(false)
  if (thread.origin || entry.plan || entry.planStep || entry.state !== 'done') return null
  return (
    <>
      <IconButton icon={ListChecks} size={15} label="把回答整理成计划" onClick={() => set(true)} />
      {open && (
        <Suspense fallback={<Spinner />}>
          <Editor
            thread={thread}
            origin={entry.id}
            initial={roughPlan(thread.title, entry.text)}
            close={() => set(false)}
          />
        </Suspense>
      )}
    </>
  )
}
type RunProps = { thread: Thread; plan: WorkPlan; summary: PlanSummary; origin: string; close: () => void }
function StartPlan({ thread, plan, summary, origin, close }: RunProps) {
  const { choose, bindings, snapshot } = useActors(thread)
  const [all, together] = useState(false)
  const candidates = summary.rows.filter((r) => !settledPart(r.result.state))
  const next = candidates[0]
  const repeat = !!next?.attempts.length
  const retryIndex = candidates.findIndex((r) => r.attempts.length)
  const confirmedRange = retryIndex > 0 ? candidates.slice(0, retryIndex) : candidates
  const pauseAt = confirmedRange.findIndex((row) => row.step.pauseAfter)
  const continuous = pauseAt < 0 ? confirmedRange : confirmedRange.slice(0, pauseAt + 1)
  const available = all && !repeat ? continuous : candidates.slice(0, 1)
  const actors = available.map((r) => choose(r.step))
  const needsChoice = actors.some((a, i) => !a.binding && !available[i].step.binding)
  const problem = actors.find((a) => a.problem)?.problem
  const pinnedIssue = actors.some((a, i) => a.missingRole || (!a.binding && !!available[i].step.binding))
  const combinations = new Set(actors.map((a) => a.id).filter(Boolean))
  const files = thread.usePriorMaterials === false ? [] : earlierMaterials(thread.entries, [])
  const [reuse, allow] = useState(files.length > 0)
  const blocked = available
    .map(
      (r) =>
        planBlock(thread, r.step) ||
        (missingSources(plan, r.step)
          ? '请返回「调整计划」，为「' + r.step.title + '」重新指定原计划缺失的资料。'
          : ''),
    )
    .find(Boolean)
  const start = () => {
    if (!next) return
    if (needsChoice) {
      close()
      show({ activeDialog: bindings.length || snapshot?.profile ? 'route' : 'login' })
      return
    }
    close()
    if (ui().thread !== thread.id) openThread(thread.id)
    else show({ focusEntry: undefined })
    void executePlan(
      thread.id,
      { origin, step: next.step.id, updated: plan.updated, all: all && !repeat, carryFiles: reuse },
      new Map(available.map((r, i) => [r.step.id, actors[i].signature])),
    ).catch(warn)
  }
  return (
    <Modal
      title={repeat ? '重试这一步' : '开始执行计划'}
      hint={plan.title}
      close={close}
      extra="ly-plan-check"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!next || !!blocked || pinnedIssue || !!busy(thread)}
            onClick={start}
          >
            <Play size={15} />
            {needsChoice && !pinnedIssue
              ? '选择模型'
              : repeat
                ? '核对后重试'
                : '执行 ' + available.length + ' 步'}
          </button>
        </>
      }
    >
      {repeat && (
        <p className="alert-panel">上次可能已完成部分操作。请先检查原文件和作品，避免重复创建。</p>
      )}
      {!repeat && continuous.length > 1 && (
        <div className="ly-run-range" role="group" aria-label="本次执行范围">
          <button aria-pressed={!all} onClick={() => together(false)}>
            只做下一步
          </button>
          <button aria-pressed={all} onClick={() => together(true)}>
            按顺序连续执行
          </button>
        </div>
      )}
      {available.at(-1)?.step.pauseAfter && candidates.length > available.length && (
        <p className="footnote">已安排在「{available.at(-1)?.step.title}」之后暂停。请核对结果再继续。</p>
      )}
      {combinations.size > 1 && (
        <p className="alert-panel">
          本次将使用 {combinations.size} 个模型方案。后续方案可能收到近期对话、前面步骤的回答和工具结果。
        </p>
      )}
      <div className="ly-run-parts">
        {available.map(({ step }, i) => (
          <div key={step.id}>
            <small>{products[step.product]}</small>
            <strong>{step.title}</strong>
            <div className="ly-run-actor" data-issue={!!actors[i].problem}>
              <b>{actors[i].roleName}</b>
              {actors[i].alias && <span>{actors[i].alias}</span>}
              <span>{actors[i].problem || actors[i].label}</span>
            </div>
            <p>{step.task}</p>
            <PreviewSources items={stepSources(plan, step)} />
            {step.check && <p>验收要点　{step.check}</p>}
          </div>
        ))}
      </div>
      <div className="ly-run-account">
        {!!files.length && (
          <div>
            <span>沿用近期文字材料</span>
            <Toggle label="沿用近期文字材料" value={reuse} onChange={allow} />
          </div>
        )}
      </div>
      {!!files.length && reuse && (
        <p className="footnote">
          按对话设置沿用当前可用的材料，执行下一步时范围可能缩小。{files.map((f) => f.file.name).join('、')}
        </p>
      )}
      <p className="footnote">
        每步可能多次调用模型并产生费用。保留原对话上下文，不会发送输入框里的未发草稿。文件修改、命令和外部服务需要另行确认。
      </p>
      {thread.workspace && (
        <p className="footnote">涉及只读或执行工具时，可访问关联代码项目「{thread.workspace.name}」。</p>
      )}
      {all && (
        <p className="footnote">
          如遇未获批准的操作、交付缺失、模型变更或新要求，后续步骤将暂停。可在本步完成后暂停。
        </p>
      )}
      {all && retryIndex > 0 && <p className="footnote">到上次需要重试的步骤前暂停，避免重复操作。</p>}
      {(blocked || problem) && (
        <p className="alert-panel">
          {blocked || (pinnedIssue ? '请返回「调整计划」，重新选择已失效的技能或模型方案。' : problem)}
        </p>
      )}
    </Modal>
  )
}

function Receipt({
  row,
  thread,
  origin,
  locked,
}: {
  row: PlanRow
  thread: Thread
  origin: string
  locked: boolean
}) {
  const { step, result } = row
  const mark = (value?: 'skipped' | 'manual') => {
    try {
      markPart(thread.id, origin, step.id, value)
    } catch (error) {
      warn(error)
    }
  }
  const jump = result.message
  const receipt = row.attempts.at(-1)
  const related = jump && thread.entries.some((m) => m.id === jump)
  return (
    <div className="ly-step-detail">
      {!thread.origin && receipt && (
        <p>
          <b>上次执行</b>　
          {[
            receipt.skill
              ? receipt.skillName || skillById(receipt.skill)?.name || '已移除技能'
              : '灵元通用',
            receipt.routeName,
            receipt.model,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <p>{step.task}</p>
      {step.check && (
        <p>
          <b>核对</b>　{step.check}
        </p>
      )}
      {result.note && <p className="ly-step-note">{result.note}</p>}
      <div className="row wrap">
        {related && (
          <button className="text-btn" onClick={() => openThread(thread.id, jump)}>
            查看结果 <ArrowUpRight size={14} />
          </button>
        )}
        <button
          className="text-btn"
          onClick={() =>
            openPlan({
              thread: thread.id,
              title: step.title,
              project: thread.project,
              text: [step.task, step.check].filter(Boolean).join('\n\n'),
            })
          }
        >
          <CalendarPlus size={14} />
          加到待办
        </button>
        {!thread.origin &&
          result.state !== 'completed' &&
          result.state !== 'recorded' &&
          (step.mark ? (
            <button className="text-btn" disabled={locked} onClick={() => mark()}>
              <RotateCcw size={14} />
              撤回标记
            </button>
          ) : (
            <>
              <button className="text-btn" disabled={locked} onClick={() => mark('manual')}>
                <Check size={14} />
                手动完成
              </button>
              <button className="text-btn subtle" disabled={locked} onClick={() => mark('skipped')}>
                <SkipForward size={14} />
                跳过此步
              </button>
            </>
          ))}
      </div>
    </div>
  )
}

function PlanFiles({ plan, summary }: { plan: WorkPlan; summary: PlanSummary }) {
  const files = new Set<string>()
  for (const row of summary.rows) {
    const last = row.attempts.at(-1)
    if (!last || row.result.state === 'skipped') continue
    for (const item of last.artifacts ?? []) files.add(item.kind + ':' + item.id)
    for (const action of last.steps ?? []) {
      if (action.status === 'success' && action.reference && /^(?:note|board):/.test(action.reference))
        files.add(action.reference)
    }
  }
  if (!files.size) return null
  return (
    <button
      className="text-btn"
      onClick={() =>
        go('transfer', {
          archive: undefined,
          delivery: { id: id(), title: plan.title, keys: [...files], from: '任务计划' },
        })
      }
    >
      <PackageOpen size={15} />
      打包成果 · {files.size}
    </button>
  )
}

export function StepFollowUp({ thread, entry }: Ref) {
  const ref = entry.planStep
  if (!ref || entry.state === 'running' || entry.state === 'review') return null
  const anchor = thread.entries.find((m) => m.id === ref.origin)
  if (!anchor?.plan) return null
  const summary = summarize(thread, ref.origin, anchor.plan)
  const row = summary.rows.find((r) => r.step.id === ref.id)
  if (row?.result.message !== entry.id) return null
  const warning = row.result.state === 'review' || row.result.state === 'paused'
  return (
    <div className="ly-step-result" data-held={warning}>
      <b>{warning ? '等待核对' : stateLabels[row.result.state]}</b>
      {warning && <span>{row.result.note}</span>}
      <button className="text-btn" onClick={() => openThread(thread.id, ref.origin)}>
        <ListChecks size={15} />
        查看计划
      </button>
      {!thread.origin && !summary.next && <PlanFiles plan={anchor.plan} summary={summary} />}
    </div>
  )
}

export function PlanCard({ thread, entry }: Ref) {
  const plan = entry.plan!
  const origin = entry.id
  const job = usePlanJobs((s) => s.active[thread.id])
  const paused = usePlanJobs((s) => s.messages[origin])
  const [opened, display] = useState<string>()
  const [panel, pick] = useState<'edit' | 'start' | 'more' | 'edit-copy' | 'usage'>()
  const locked = !!job || !!busy(thread)
  const summary = summarize(thread, origin, plan)
  const { next, rows, total, finished, skipped } = summary
  const focus = opened ?? next?.step.id
  const close = () => pick(undefined)
  const copy = () => {
    const content = planBody(plan)
    void copyText(content)
      .then(() => toast('已复制计划正文。'))
      .catch(warn)
  }
  const file = () => {
    const text = [
      planBody(plan),
      '## 进度记录',
      ...rows.map(
        ({ step, result }) =>
          '- ' + step.title + ' · ' + stateLabels[result.state] + (result.note ? ' · ' + result.note : ''),
      ),
    ].join('\n\n')
    void platform
      .saveFile(plan.title + '.md', 'text/markdown', new TextEncoder().encode(text))
      .then(close)
      .catch(warn)
  }
  return (
    <section className="ly-task-plan" aria-label="任务计划">
      <div className="ly-task-plan-top">
        <span>
          <ListChecks size={16} />
          任务计划
        </span>
        <small>
          完成 {finished} / {total}
          {skipped ? ' · 跳过 ' + skipped : ''}
        </small>
        <IconButton label="计划选项" size={16} icon={Ellipsis} onClick={() => pick('more')} />
      </div>
      <h3>{plan.title}</h3>
      {!!plan.goal && <p className="ly-plan-goal">{plan.goal}</p>}
      {!thread.origin && plan.materials && <PreviewSources label="计划资料" items={plan.materials} />}
      <div className="ly-plan-progress" aria-hidden="true">
        {rows.map((r) => (
          <span key={r.step.id} data-part={r.result.state} />
        ))}
      </div>
      <div className="ly-plan-lines">
        {rows.map((r, i) => {
          const { result, step } = r
          const waiting = result.state === 'approval' || result.state === 'question'
          const done = completedPart(result.state)
          return (
            <div
              className="ly-plan-line"
              key={step.id}
              data-part={result.state}
              data-next={step.id === next?.step.id}
            >
              <button
                className="ly-part-toggle"
                aria-expanded={focus === step.id}
                onClick={() => display(focus === step.id ? '' : step.id)}
              >
                <span className="ly-plan-order">
                  {done ? (
                    <Check size={15} />
                  ) : result.state === 'running' ? (
                    <Spinner />
                  ) : waiting || result.state === 'review' ? (
                    <CircleAlert size={15} />
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="ly-plan-line-label">
                  <b>{step.title}</b>
                  <small>
                    {products[step.product]}
                    {step.pauseAfter && i < total - 1 && ' · 核对后继续'}
                    {!thread.origin && step.role && ' · ' + (skillById(step.role)?.name || '技能已移除')}
                    {r.attempts.length > 1 ? ' · 第 ' + r.attempts.length + ' 次' : ''}
                  </small>
                </span>
                <small>{stateLabels[result.state]}</small>
                <ChevronDown size={15} />
              </button>
              {focus === step.id && <Receipt row={r} thread={thread} origin={origin} locked={locked} />}
            </div>
          )
        })}
      </div>
      {next && paused && !job && paused !== next.result.note && <p className="ly-pause-cause">{paused}</p>}
      <div className="ly-plan-foot">
        {!thread.origin && (
          <button className="text-btn" disabled={locked} onClick={() => pick('edit')}>
            <FilePenLine size={15} />
            调整计划
          </button>
        )}
        {!thread.origin && <PlanFiles plan={plan} summary={summary} />}
        {!next ? (
          <span className="ly-plan-confirmed">
            <CircleCheck size={16} />
            计划已结束
          </span>
        ) : job?.origin === origin && job.all ? (
          <button className="btn sm" disabled={job.pause} onClick={() => pausePlan(thread.id)}>
            <Pause size={15} />
            {job.pause ? '本步后将暂停' : '本步后暂停'}
          </button>
        ) : !thread.origin ? (
          <button className="btn sm primary" onClick={() => pick('start')} disabled={locked}>
            <Play size={15} />
            {next.attempts.length ? '核对与重试' : finished || skipped ? '继续计划' : '执行计划'}
          </button>
        ) : (
          <RemoteStep key={origin + next.step.id} thread={thread} origin={origin} plan={plan} next={next} />
        )}
      </div>
      {panel === 'edit' && (
        <Suspense fallback={<Spinner />}>
          <Editor thread={thread} origin={origin} close={close} />
        </Suspense>
      )}
      {panel === 'start' && (
        <StartPlan thread={thread} origin={origin} plan={plan} summary={summary} close={close} />
      )}
      {panel === 'usage' && (
        <Suspense fallback={<Spinner />}>
          <TaskUsage target={{ thread: thread.id, plan: origin }} title={plan.title} close={close} />
        </Suspense>
      )}
      {panel === 'more' && (
        <Modal title="计划选项" hint={plan.title} small close={close}>
          <div className="ly-plan-options">
            {!thread.origin && (
              <button className="btn" onClick={() => pick('usage')}>
                <ReceiptText size={15} />
                按步骤核对用量
              </button>
            )}
            <button className="btn" onClick={copy}>
              <Copy size={15} />
              复制计划正文
            </button>
            <button className="btn" onClick={file}>
              <FileDown size={15} />
              导出计划和进度
            </button>
            <button className="btn" onClick={() => pick('edit-copy')}>
              <SquarePen size={15} />
              另存为新计划
            </button>
          </div>
          <p className="footnote">
            完成标记按工具回执或文字答复判断，内容质量需要人工核对。手动完成和跳过只改变计划记录。
          </p>
        </Modal>
      )}
      {panel === 'edit-copy' && (
        <Suspense fallback={<Spinner />}>
          <Editor
            copy
            initial={{
              ...plan,
              materials: undefined,
              title: (plan.title + ' · 副本').slice(0, 100),
              createdBy: 'user',
              steps: plan.steps.map((s) => ({
                ...s,
                id: crypto.randomUUID(),
                sourceIds: undefined,
                sourceCount: stepSources(plan, s).length || s.sourceCount,
                result: undefined,
                mark: undefined,
              })),
            }}
            project={thread.project}
            close={close}
          />
        </Suspense>
      )}
    </section>
  )
}

export function PlanBar({ thread }: { thread: Thread }) {
  const active = latestPlan(thread)
  const job = usePlanJobs((s) => s.active[thread.id])
  const [showRemote, preview] = useState(false)
  const head = thread.sharedPlan
  if (!active?.summary.next && head && thread.origin)
    return (
      <div className="ly-plan-strip">
        <button onClick={() => preview(true)}>
          <ClipboardList size={15} />
          查看计划 · {head.plan.title}
        </button>
        {showRemote && (
          <Modal title="原设备计划" close={() => preview(false)}>
            <PlanCard
              thread={thread}
              entry={{
                id: head.origin,
                role: 'assistant',
                text: '',
                at: head.plan.updated,
                plan: head.plan,
              }}
            />
          </Modal>
        )}
      </div>
    )
  if (!active?.summary.next) return null
  const { origin, summary, plan } = active
  const { next } = summary
  const target = next?.result.message
  const jump =
    target &&
    next &&
    ['running', 'approval', 'question'].includes(next.result.state) &&
    thread.entries.some((m) => m.id === target)
      ? target
      : origin
  return (
    <div className="ly-plan-strip">
      <button
        className="ly-plan-jump"
        title={plan.title}
        onClick={() => (head && jump === head.origin ? preview(true) : openThread(thread.id, jump))}
      >
        <ClipboardList size={15} />
        <b>
          {summary.finished + summary.skipped} / {summary.total}
        </b>
        <span>{next?.step.title}</span>
        <small>{next && stateLabels[next.result.state]}</small>
        <ArrowRight size={14} />
      </button>
      {showRemote && head && (
        <Modal title="原设备计划" close={() => preview(false)}>
          <PlanCard
            thread={thread}
            entry={{ id: head.origin, role: 'assistant', text: '', at: head.plan.updated, plan: head.plan }}
          />
        </Modal>
      )}
      {job?.all && (
        <button onClick={() => pausePlan(thread.id)} disabled={job.pause} className="text-btn">
          <Pause size={14} />
          {job.pause ? '本步后暂停' : '暂停计划'}
        </button>
      )}
    </div>
  )
}
export function StepTag({ entry, thread }: Ref) {
  const step = entry.planStep
  if (!step) return null
  return (
    <button
      className="ly-step-tag"
      title="回到任务计划"
      disabled={!thread.entries.some((e) => e.id === step.origin)}
      onClick={() => openThread(thread.id, step.origin)}
    >
      <ArrowDownToLine size={13} />第 {step.index + 1} / {step.count} 步 · {products[step.product]}
    </button>
  )
}

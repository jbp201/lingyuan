import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlignLeft, ChevronDown, History, Layers3, ListFilter, ShieldCheck } from 'lucide-react'
import { useData, useStoreStatus, useUI, safeError, scope, toast, show, ui } from '../core/app'
import { useConversationModel } from '../core/conversation-model'
import { useAccount } from '../core/models'
import { useProjectChat, activeDraft, editCodeDraft } from '../core/project-chat'
import { freshDraft, freshRequest, withoutDirective } from './fresh'
import { ownsComputer, useComputer } from '../computer/session'
import type { Thread } from '../core/types'
import { Modal } from '../ui/primitives'
import { boundary, number, occupied, rangeNames, type HistoryRange } from './policy'
import { forecast, modeLabels, type ContextDraft, type PreviewOptions } from './inspect'
import { applyContext, setGoalRelay, setHistoryRange } from './session'
import GoalInfo, { type GoalActions } from './GoalInfo'
import { begin, Editor, noteFor, outdated, type Editing } from './Editor'
import { Records, Review } from './Report'
import './context.css'
import { BriefEditor } from './BriefEditor'
import './brief.css'

type Tab = 'next' | 'record' | 'compact'
export type ContextProps = {
  thread: Thread
  close: () => void
  initial?: Tab
  entry?: string
  /** Project assistant owns a separate editor draft. Pass its visible fields. */
  draft?: ContextDraft
}
export type { ContextDraft } from './inspect'

export default function ConversationContext(props: ContextProps) {
  const [owner] = useState(() => scope())
  const ready = useStoreStatus((s) => s.ready && s.scope === owner)
  const id = props.thread.id
  const live = useData((s) => s.threads.find((t) => t.id === id))
  const page = useUI((s) => s.page)
  const current = useUI((s) => s.thread)
  const active = useProjectChat((s) => s.session?.active)
  const project = page === 'code' && !!live?.workspace && active === id
  if (
    !ready ||
    !live ||
    live.origin ||
    props.thread.origin ||
    !((page === 'thread' && id === current) || project)
  )
    return (
      <Modal title="对话上下文" close={props.close} small>
        <p>请在原设备的本机对话中查看上下文。</p>
      </Modal>
    )
  return <Inspector key={owner + '/' + id} {...props} thread={live} project={project} owner={owner} />
}

function Inspector({
  thread,
  close,
  initial,
  entry,
  draft: supplied,
  owner,
  project,
}: ContextProps & { owner: string; project: boolean }) {
  const [tab, select] = useState<Tab>(initial ?? (entry ? 'record' : 'next'))
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = container.current?.parentElement
    if (box) box.scrollTop = 0
  }, [tab])
  const busy = occupied(thread)
  const rangeGroup = useId()
  const [edit, change] = useState<Editing | undefined>(() =>
    tab === 'compact' && !busy ? begin(thread) : undefined,
  )
  const info = useMemo(() => (edit ? noteFor(edit) : undefined), [edit])
  const [problem, report] = useState('')
  const { binding, problem: modelIssue } = useConversationModel(thread)
  const snapshot = useAccount((s) => s.snapshot)
  const auth = useAccount((s) => !!s.signingOut || !!s.authBusy)
  const text = useUI((s) => s.draft)
  const mode = useUI((s) => s.mode)
  const attachments = useUI((s) => s.attachments)
  const web = useUI((s) => s.web)
  const skillId = useUI((s) => s.skillId)
  const granted = useComputer((s) => s.status === 'active' && s.threadId === thread.id)
  const windowOpen = !project && granted && ownsComputer(owner, thread.id)
  const fallback = useMemo<ContextDraft>(
    () =>
      project
        ? {
            draft: '',
            mode: thread.composerMode ?? thread.mode ?? 'auto',
            attachments: [],
            skillId: 'full-stack',
          }
        : { draft: text, mode, attachments, web, skillId },
    [project, thread.composerMode, thread.mode, text, mode, attachments, web, skillId],
  )
  const draft = supplied ?? fallback
  const detached = freshRequest(draft.draft)
  function toggleFresh() {
    if (auth || scope() !== owner) return
    const s = ui()
    const code = useProjectChat.getState().session
    const original = project ? activeDraft(code).text : s.draft
    if (
      original !== draft.draft ||
      (project
        ? s.page !== 'code' || code?.active !== thread.id
        : s.page !== 'thread' || s.thread !== thread.id)
    ) {
      return report('草稿已更改，请重新打开。')
    }
    const next = detached ? withoutDirective(original) : freshDraft(original)
    if (next.length > 60000) return report('请先缩短草稿。')
    if (project) editCodeDraft({ text: next }, true)
    else show({ draft: next })
    close()
  }
  const options = useMemo<PreviewOptions>(
    () => ({ draft, binding, snapshot, windowOpen, owner }),
    [draft, binding, snapshot, windowOpen, owner],
  )
  const status = useMemo(() => boundary(thread), [thread])
  const view = useMemo(() => {
    if (tab === 'record' || busy) return {}
    try {
      return { value: forecast(thread, options) }
    } catch (e) {
      return { error: safeError(e) }
    }
  }, [thread, options, tab, busy])
  const reset = () => {
    report('')
    change(begin(thread))
  }
  function switchTo(next: Tab) {
    report('')
    if (next === 'compact' && !edit && !busy) reset()
    select(next)
  }
  function chooseRange(range?: HistoryRange) {
    try {
      setHistoryRange(owner, thread, range)
      report('')
    } catch (e) {
      report(safeError(e))
    }
  }
  function commit(restore = false) {
    if (!restore && (!edit || !info || info.error)) return
    try {
      if (restore) applyContext(owner, thread)
      else applyContext(owner, edit!.base, info!.text, info!.recent)
      close()
      toast(restore ? '已恢复原先的上文规则。' : '本机摘录已应用，草稿未发送。')
    } catch (e) {
      report(safeError(e))
    }
  }
  const goals: GoalActions = {
    editing: !!edit,
    disabled: auth || busy,
    toggle(enabled) {
      try {
        report('')
        setGoalRelay(owner, thread, enabled)
      } catch (e) {
        report(safeError(e))
      }
    },
    edit(text) {
      if (!edit) change({ ...begin(thread), selected: new Set(), carry: false, manual: text })
      report('')
      select('compact')
    },
  }
  const canApply =
    !!thread.entries.length && !auth && !busy && !!edit && !!info && !info.error && !outdated(thread, edit)
  const tabs = [
    ['next', '下次提问', Layers3],
    ['record', '请求回查', History],
    ['compact', '本机整理', AlignLeft],
  ] as const
  return (
    <Modal
      title="对话上下文"
      close={close}
      extra="ly-cctx"
      wide
      foot={
        <>
          {problem && (
            <p className="ly-cctx-warning" role="alert">
              {problem}
            </p>
          )}
          <button className="btn" type="button" onClick={close}>
            {tab === 'compact' ? '取消' : '关闭'}
          </button>
          {tab === 'compact' ? (
            <button className="btn primary" type="button" disabled={!canApply} onClick={() => commit()}>
              {thread.historyRange ? '启用摘录并切回连续' : '应用并继续'}
            </button>
          ) : (
            <button
              className="btn primary"
              type="button"
              disabled={busy || !thread.entries.length}
              onClick={() => switchTo('compact')}
            >
              <ListFilter size={16} />
              整理上下文
            </button>
          )}
        </>
      }
    >
      <div ref={container} className="ly-cctx-wrap">
        <nav className="ly-cctx-tabs" aria-label="上下文视图">
          {tabs.map(([key, name, Icon]) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => switchTo(key)}>
              <Icon size={15} />
              {name}
            </button>
          ))}
        </nav>
        <div className="ly-cctx-pane" key={tab}>
          {tab === 'next' && (
            <>
              <div className="ly-cctx-line">
                <h3>{binding ? binding.name : modelIssue || '未选择模型方案'}</h3>
                {view.value?.mode && (
                  <span>
                    {binding && !binding.name.includes(binding.route.model)
                      ? binding.route.model + ' · '
                      : ''}
                    {modeLabels[view.value.mode]}
                  </span>
                )}
              </div>
              <div className="ly-cctx-range">
                <div
                  role="radiogroup"
                  aria-label="后续提问的上文范围"
                  aria-describedby={rangeGroup + '-scope'}
                >
                  {(['all', 'recent', 'single'] as const).map((range) => (
                    <label key={range}>
                      <input
                        type="radio"
                        name={rangeGroup}
                        value={range}
                        checked={(thread.historyRange ?? 'all') === range}
                        disabled={auth || busy}
                        onChange={() => chooseRange(range === 'all' ? undefined : range)}
                      />
                      <span>{rangeNames[range]}</span>
                    </label>
                  ))}
                </div>
                <small role="status" id={rangeGroup + '-scope'} aria-atomic="true">
                  常规范围为「{rangeNames[thread.historyRange ?? 'all']}」。
                  {thread.historyRange === 'single'
                    ? '本对话后续提问不带历史消息、摘录和旧附件。当前材料、工具和项目约定仍按原设置处理。'
                    : thread.historyRange === 'recent'
                      ? '仅选最近三轮可用的本机问答正文，隐藏常见敏感片段和代码块。不带旧附件或历史思考。'
                      : '按可用空间带入先前问答。切换范围保留消息和草稿。'}
                  {thread.historyRange && status.state === 'active'
                    ? '已有摘录已暂停，切回连续即可恢复。'
                    : ''}
                </small>
                <button
                  type="button"
                  className="text-btn"
                  disabled={auth || windowOpen}
                  aria-pressed={detached}
                  onClick={toggleFresh}
                >
                  {detached ? '取消本轮不带上文' : '仅下一条不带上文'}
                </button>
                {detached && (
                  <small>这轮单独提问，不读历史和固定要点。问答仍保留，后续自动带入上文时会跳过它。</small>
                )}
              </div>
              <BriefEditor thread={thread} owner={owner} disabled={auth || busy} />
              {status.state !== 'plain' && (!thread.historyRange || status.state === 'invalid') && (
                <section className="ly-cctx-active">
                  <b>{status.note ? '正在使用本机摘录' : '整理记录已失效'}</b>
                  <small>
                    {status.note
                      ? '用摘录替代前 ' +
                        number(status.cut) +
                        ' 条消息。' +
                        (status.note.recent
                          ? '整理时另留了 ' + status.note.recent.count + ' 轮问答原文。'
                          : '') +
                        '后续问答按可用空间带入。'
                      : '原消息或关联范围已变化，暂不带入摘录和上文。请重新整理或恢复原规则。'}
                    旧附件不再自动带入。
                  </small>
                  <details>
                    <summary>
                      恢复原规则
                      <ChevronDown size={14} />
                    </summary>
                    <p>
                      会清除本机摘录。后续请求可能再次带入早期问答、按对话设置复用的附件和兼容模型所需的思考字段。当前不会发送。
                    </p>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={auth || busy}
                      onClick={() => commit(true)}
                    >
                      清除摘录并恢复
                    </button>
                  </details>
                </section>
              )}
              {busy && (
                <p className="ly-cctx-warning">
                  还有任务或排队消息。任务结束后可预估和整理，已完成的请求仍可回查。
                </p>
              )}
              {view.value ? (
                <Review thread={thread} report={view.value} real={false} close={close} goals={goals} />
              ) : (
                <>
                  {view.error && <p className="ly-cctx-warning">{view.error}</p>}
                  <GoalInfo thread={thread} actions={goals} close={close} />
                </>
              )}
              {draft.attachments.some((f) => f.analysis) && (
                <small>本机分析表的列名与授权范围按原分析设置处理，不计入普通文字资料。</small>
              )}
              <div className="ly-cctx-notes">
                <p>实际范围随问题、资料、工具和模型方案变化，发送后可逐次回查。</p>
                {status.state === 'plain' && !thread.historyRange && (
                  <p>界面隐藏的片段仍可能随原消息发送。只有同一模型方案和协议才会复用历史思考字段。</p>
                )}
              </div>
            </>
          )}
          {tab === 'record' && <Records thread={thread} requested={entry} close={close} />}
          {tab === 'compact' && (
            <>
              <div className="ly-cctx-private">
                <ShieldCheck size={16} />
                不调用模型 · 不额外计费
              </div>
              {!thread.entries.length ? (
                <p className="ly-cctx-none">对话中尚无可整理的消息。</p>
              ) : edit && info ? (
                <Editor
                  thread={thread}
                  edit={edit}
                  info={info}
                  change={change}
                  options={options}
                  before={view.value}
                />
              ) : busy ? (
                <p className="ly-cctx-none">请等当前任务与排队消息结束后再整理。</p>
              ) : (
                <button type="button" className="btn" onClick={reset}>
                  从已完成问答中摘取
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

import { maskText } from '../shared/credential-preview'
import { useState } from 'react'
import { ArrowUpRight, ClipboardList, RotateCcw } from 'lucide-react'
import { priorRequest, resumeText } from '../core/recovery'
import { unanswered } from '../core/history'
import { restoreQuestion } from '../conversation-context/fresh'
import { openThread, saveAside, show, short, scope, threadById, toast, ui, warn } from '../core/app'
import { selectConversation, useConversationModel } from '../core/conversation-model'
import { modelTarget, isModelTarget } from '../core/quick-binding'
import { canContinueText, detailsOf, recoveryItem } from '../recovery/model'
import { busy, modeLabels, submit } from '../core/runner'
import type { ChatEntry, Thread } from '../core/types'
import type { Mode } from '../engine'
import { redactShare } from '../sync/wire'
import { Modal, Row, Toggle } from './primitives'
import './continue-task.css'

export default function ContinueTask({
  thread,
  answer,
  edit,
  inline = false,
  fromShelf,
}: {
  thread: Thread
  answer: ChatEntry
  edit?: (e: ChatEntry) => void
  inline?: boolean
  fromShelf?: () => void
}) {
  const source = priorRequest(thread, answer)
  const [editing, view] = useState(false)
  const [owner] = useState(scope)
  const [sending, setSending] = useState(false)
  const [attachments, include] = useState(false)
  const { binding } = useConversationModel(thread)
  const steps = (answer.steps || []).filter((s) => s.name !== 'update_progress' || s.status !== 'success')
  const {
    finished: completed,
    checks: uncertain,
    changed,
    pending,
    progress,
    produced,
    requests,
  } = detailsOf(answer)
  const ask = source?.mode || 'chat'
  const [mode, select] = useState<Mode>(
    ask === 'execute' &&
      (uncertain.length || changed.length || requests.length || answer.windowTask || produced)
      ? 'plan'
      : ask,
  )
  const [text, type] = useState(() => {
    const prior =
      source?.text &&
      (thread.entries.at(-1)?.id !== answer.id ||
        thread.historyRange ||
        source.freshTurn ||
        thread.localContext ||
        unanswered(source, answer)) &&
      !thread.origin &&
      !source.origin &&
      !source.sentBy &&
      !source.windowTask
        ? '此前要接续的要求（摘录）\n' + source.text.slice(0, 800)
        : ''
    const remaining = pending.length
      ? '未完成清单（仍需按原要求核对）\n' +
        pending
          .map((item) => '• ' + item.title + (item.status === 'blocked' ? '（先核实受阻原因）' : ''))
          .join('\n')
      : ''
    return redactShare([prior, remaining, resumeText(answer)].filter(Boolean).join('\n\n'))
  })
  const canAttach = !!source?.attachments?.length && !edit
  const table = !!source?.attachments?.some((m) => m.analysis)
  if (!source || thread.origin || owner !== scope() || answer.consultOnly) return null
  const stageReady =
    !sending && !!text.trim() && text.length <= 60000 && !(attachments && table && mode !== 'execute')
  const canSend =
    !edit && stageReady && mode === 'chat' && canContinueText(thread, answer, source, binding?.id)
  const getCurrent = () => {
    const t = threadById(thread.id)
    if (
      owner !== scope() ||
      !t ||
      t.origin ||
      t.created !== thread.created ||
      busy(t) ||
      t.entries.find((m) => m.id === answer.id) !== answer ||
      priorRequest(t, answer) !== source ||
      t.workspace?.id !== thread.workspace?.id ||
      t.project !== thread.project ||
      t.historyRange !== thread.historyRange ||
      t.brief !== thread.brief ||
      (fromShelf ? recoveryItem(t)?.key !== answer.id : !isModelTarget(modelTarget(t, !!edit)))
    ) {
      toast('原任务或项目已变化，请重新打开。', 'alert')
      return
    }
    return t
  }
  const continueText = async () => {
    if (!canSend || !binding) return
    const t = getCurrent()
    if (!t) return
    const route = selectConversation(t, t.project, undefined, true)
    if (!canContinueText(t, answer, source, route?.id) || route !== binding) {
      toast('模型或目标已更改，请核对后再发送。', 'alert')
      return
    }
    setSending(true)
    try {
      const tid = await submit({
        text: text.trim(),
        thread: t.id,
        freshTurn: source.freshTurn,
        mode: 'chat',
        composerMode: t.composerMode ?? source.composerMode ?? 'chat',
        skill: t.skill,
        binding,
        quiet: true,
        web: 'off',
        carryFiles: false,
      })
      if (!tid || scope() !== owner) return
      if (fromShelf || ui().thread !== tid) openThread(tid)
      else show({ focusEntry: undefined })
      view(false)
      fromShelf?.()
    } catch (e) {
      if (scope() === owner) warn(e)
    } finally {
      setSending(false)
    }
  }
  const prepare = () => {
    if (!stageReady || !getCurrent()) return
    if (fromShelf) openThread(thread.id, answer.id)
    if (edit) {
      edit({ ...source, text: text.trim(), mode, composerMode: mode })
    } else {
      if (ui().thread !== thread.id) return
      saveAside(thread.id)
      show({
        draft: restoreQuestion({ ...source, text: text.trim() }),
        mode,
        web: 'off',
        skillId: source.skill,
        attachments: attachments && canAttach ? source.attachments! : [],
        focusEntry: undefined,
      })
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
    }
    view(false)
    fromShelf?.()
  }
  return (
    <>
      {inline ? (
        <button className="text-btn" onClick={() => view(true)}>
          <RotateCcw size={14} />
          准备继续
        </button>
      ) : (
        <div className="ly-paused-card">
          <span>
            {completed.length ? '已完成 ' + completed.length + ' 步' : '任务尚未完成'}
            {uncertain.length ? ' · ' + uncertain.length + ' 步需核对' : ''}
          </span>
          <button className="text-btn" onClick={() => view(true)}>
            <RotateCcw size={14} />
            准备继续
          </button>
        </div>
      )}
      {editing && (
        <Modal
          title="继续未完成的任务"
          hint={
            canSend
              ? '继续回答会发起一次模型请求，输入框内的草稿会保留。'
              : '先核对执行状态，再把下一步要求带到输入框。'
          }
          close={() => view(false)}
          foot={
            <>
              <button className="btn" onClick={() => view(false)}>
                取消
              </button>
              <button className={canSend ? 'btn' : 'btn primary'} disabled={!stageReady} onClick={prepare}>
                放到输入框
                <ArrowUpRight size={15} />
              </button>
              {canSend && (
                <button type="button" className="btn primary" onClick={() => void continueText()}>
                  继续回答
                </button>
              )}
            </>
          }
        >
          <div className="ly-resume-task">
            <div className="ly-original-request">
              <ClipboardList size={17} />
              <span>{short(maskText(source.text), 235)}</span>
            </div>
            {(progress || produced > 0 || requests.length > 0) && (
              <div className="ly-resume-facts">
                {progress && (
                  <span>
                    进度 {progress.done}/{progress.total}
                  </span>
                )}
                {produced > 0 && <span>{produced} 份成果</span>}
                {requests.length > 0 && <span>{requests.length} 项审批已关闭</span>}
              </div>
            )}
            {answer.text.trim() && (
              <details className="ly-resume-tail">
                <summary>上次回复的末尾</summary>
                <p>
                  {answer.text.length > 520 ? '…' : ''}
                  {answer.text.slice(-520)}
                </p>
              </details>
            )}
            {!!steps.length && (
              <div className="ly-resume-log">
                {steps.map((s, i) => (
                  <div key={s.id + i}>
                    <strong>
                      {s.status === 'success'
                        ? '完成'
                        : s.interrupted === 'pending'
                          ? '审批已关闭'
                          : s.status === 'denied'
                            ? '已拒绝'
                            : s.status === 'error'
                              ? '出错'
                              : s.status === 'cancelled' && s.decision !== 'allowed' && !s.interrupted
                                ? '已取消'
                                : '待核对'}
                    </strong>
                    <span>{short(s.summary, 108)}</span>
                  </div>
                ))}
              </div>
            )}
            {!!uncertain.length && (
              <p className="ly-recovery-warn">
                {uncertain.some((step) => step.name === 'computer_act')
                  ? '窗口操作可能已经生效。请在原应用窗口中核对，避免重复操作。'
                  : '中断的操作可能已经生效。请在原项目或作品列表中检查，避免重复修改。'}
              </p>
            )}
            <label className="field">
              <span>下一步要求</span>
              <textarea
                value={text}
                onChange={(e) => type(e.target.value)}
                rows={6}
                maxLength={60000}
                aria-label="继续任务的要求"
              />
            </label>
            <label className="field">
              <span>继续方式</span>
              <select aria-label="继续方式" value={mode} onChange={(e) => select(e.target.value as Mode)}>
                {Object.entries(modeLabels).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {canAttach && (
              <Row
                title={'重新附上 ' + source.attachments!.length + ' 份原材料'}
                note={
                  table
                    ? '含本机分析表，需要切换到执行模式并重新审批。'
                    : '会放回上次使用的副本，发送前可以再次检查。'
                }
              >
                <Toggle
                  label="重新附上原材料"
                  value={attachments}
                  onChange={(v) => {
                    include(v)
                    if (v && table) select('execute')
                  }}
                />
              </Row>
            )}
            <p className="footnote">
              当前方案 · {binding?.name || '发送前需重新选择'}
              {thread.brief && !thread.historyRange && ' · 已设置本对话固定要点'}
              {canSend
                ? '。只继续文字回答，沿用当前对话中的文字，不重新附加历史文件或调用工具。用量按所选模型计。'
                : '。在输入框里可检查模型与资料。旧的单次审批和本轮授权均已结束。'}
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}

import { useState } from 'react'
import { ArrowUpRight, ClipboardList, RotateCcw } from 'lucide-react'
import { priorRequest, resumeText } from '../core/recovery'
import { saveAside, show, short, ui } from '../core/app'
import { useConversationModel } from '../core/conversation-model'
import { modeLabels } from '../core/runner'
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
}: {
  thread: Thread
  answer: ChatEntry
  edit?: (e: ChatEntry) => void
  inline?: boolean
}) {
  const source = priorRequest(thread, answer)
  const [editing, view] = useState(false)
  const [attachments, include] = useState(false)
  const { binding } = useConversationModel(thread)
  const steps = answer.steps || []
  const completed = steps.filter((s) => s.status === 'success')
  const uncertain = steps.filter(
    (s) => s.interrupted === 'running' || (s.status === 'cancelled' && s.decision === 'allowed'),
  )
  const ask = source?.mode || 'chat'
  const [mode, select] = useState<Mode>(
    ask === 'execute' && (uncertain.length || completed.some((s) => s.risk !== 'read')) ? 'plan' : ask,
  )
  const [text, type] = useState(() => redactShare(resumeText(answer)))
  const canAttach = !!source?.attachments?.length && !edit
  const table = !!source?.attachments?.some((m) => m.analysis)
  if (!source || thread.origin) return null
  const prepare = () => {
    if (!text.trim()) return
    if (edit) {
      edit({ ...source, text: text.trim(), mode, composerMode: mode })
    } else {
      if (ui().thread !== thread.id) return
      saveAside(thread.id)
      show({
        draft: text.trim(),
        mode,
        web: 'off',
        skillId: source.skill,
        attachments: attachments && canAttach ? source.attachments! : [],
        focusEntry: undefined,
      })
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
    }
    view(false)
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
          hint="先核对执行状态，再把下一步要求带到输入框。"
          close={() => view(false)}
          foot={
            <>
              <button className="btn" onClick={() => view(false)}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={!text.trim() || (attachments && table && mode !== 'execute')}
                onClick={prepare}
              >
                放到输入框
                <ArrowUpRight size={15} />
              </button>
            </>
          }
        >
          <div className="ly-resume-task">
            <div className="ly-original-request">
              <ClipboardList size={17} />
              <span>{short(source.text, 235)}</span>
            </div>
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
              。原来的对话正文和允许沿用的上文资料仍可作为参考。不会自动提交或沿用上次授权。
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}

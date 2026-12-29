import { useState } from 'react'
import { ArrowRight, Play, SendHorizontal } from 'lucide-react'
import { openThread, safeError, toast } from '../core/app'
import { busy } from '../core/runner'
import type { Thread } from '../core/types'
import { requestPlanStep, useHub } from '../sync/coordinator'
import { peerKey } from '../sync/wire'
import { terminal } from '../sync/dispatch'
import { errorCaption, Modal, Spinner } from '../ui/primitives'
import { products, type PlanRow, type WorkPlan } from './state'
import { dispatchKey, type StepRequest } from './transfer'

export default function RemoteStep({
  thread,
  origin,
  plan,
  next,
}: {
  thread: Thread
  origin: string
  plan: WorkPlan
  next: PlanRow
}) {
  const source = thread.origin!
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(source)))
  const [preview, show] = useState<StepRequest>()
  const [sending, set] = useState(false)
  const [issue, fail] = useState('')
  const ref: StepRequest = {
    origin,
    step: next.step.id,
    revision: plan.updated,
    seen: thread.originAt ?? 0,
  }
  const record = useHub((s) => s.reports.find((r) => r.thread === thread.id && r.key === dispatchKey(ref)))
  const pending = !!record && !terminal(record.stage)
  const jump = next.result.message
  if (thread.sourceUnavailable || !peer) return <small>原设备未连接，当前仅供阅读</small>
  if (
    jump &&
    thread.entries.some((e) => e.id === jump) &&
    ['approval', 'question', 'running'].includes(next.result.state)
  )
    return (
      <button className="text-btn" onClick={() => openThread(thread.id, jump)}>
        前往当前步骤 <ArrowRight size={15} />
      </button>
    )
  if (next.result.state !== 'todo') return <small>请在「{source.name}」核对这一步的结果</small>
  const send = async () => {
    if (!preview || sending) return
    set(true)
    fail('')
    try {
      await requestPlanStep(thread, preview)
      show(undefined)
      toast('已请求 ' + source.name + ' 处理下一步。')
    } catch (e) {
      fail(safeError(e))
    } finally {
      set(false)
    }
  }
  const stale =
    !!preview &&
    (ref.revision !== preview.revision || ref.seen !== preview.seen || ref.step !== preview.step)
  return (
    <>
      <small>
        {pending
          ? record.note || '等待对方接收'
          : source.name + ' · ' + (peer.channel === 'lan' ? '局域网' : '账号连接')}
      </small>
      <button
        className="btn primary sm"
        disabled={!!busy(thread) || pending || sending}
        onClick={() => {
          fail('')
          show(ref)
        }}
      >
        <Play size={14} />
        {pending ? '已请求执行' : '让原设备执行下一步'}
      </button>
      {preview && (
        <Modal
          title="请求原设备执行一步"
          hint={source.name + ' · ' + plan.title}
          small
          close={() => {
            if (!sending) show(undefined)
          }}
          foot={
            <>
              <button className="btn" disabled={sending} onClick={() => show(undefined)}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={stale || sending || pending || !!busy(thread)}
                onClick={() => void send()}
              >
                {sending ? <Spinner /> : <SendHorizontal size={16} />}发送执行请求
              </button>
            </>
          }
        >
          <div className="ly-run-parts">
            <div>
              <small>{products[next.step.product]}</small>
              <strong>{next.step.title}</strong>
              <p>{next.step.task}</p>
              {next.step.check && <p>核对要求　{next.step.check}</p>}
            </div>
          </div>
          {!!next.step.sourceCount && (
            <p className="alert-panel">
              原设备上的这一步关联了 {next.step.sourceCount}{' '}
              份资料，需在原设备确认使用。原文不随请求传输，回答可能引用其中的内容。
            </p>
          )}
          <p className="footnote">
            这一步由对方使用其当前模型方案执行，可能产生费用。若对方未开启自动执行，需要在原设备接收。不会自动附带原始文件或继续后续步骤。涉及修改仍需单独审核。
          </p>
          {!peer.online && <p className="alert-panel">原设备当前离线，等待投递超过 3 分钟会失效。</p>}
          {errorCaption(stale ? '计划或对话已有新进度，请关闭后重新核对。' : issue)}
        </Modal>
      )}
    </>
  )
}

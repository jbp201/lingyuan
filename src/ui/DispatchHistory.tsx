import { ArrowUpRight, Copy, Undo2, X } from 'lucide-react'
import { openThread, short, threadById, toast, warn, when } from '../core/app'
import { copyText } from '../core/clipboard'
import { clearReport, fileReceiver, useHub, withdrawRequest } from '../sync/coordinator'
import { sameLink, type SpaceLink, type DispatchStage, type DispatchRecord } from '../sync/wire'
import { terminal, waitingFor } from '../sync/dispatch'
import { IconButton } from './primitives'

const stages: Record<DispatchStage, string> = {
  sending: '待发送',
  sent: '等待送达',
  waiting: '已送达',
  running: '正在执行',
  done: '已结束',
  stopped: '已停止',
  failed: '未完成',
  review: '待审核',
  declined: '已拒绝',
  confirmed: '已确认',
  unpaired: '配对已解除',
}
function ReportAction({ item }: { item: DispatchRecord }) {
  const active = useHub((s) => s.reports.some((r) => waitingFor(r, 'withdraw/' + item.id)))
  if (item.files && !terminal(item.stage))
    return (
      <IconButton
        label="取消文件申请"
        icon={Undo2}
        size={15}
        onClick={() => void fileReceiver.cancel(item).catch(warn)}
      />
    )
  if (!item.draft) return null
  if (item.stage === 'sent' || item.stage === 'waiting')
    return (
      <IconButton
        label={active ? '正在取回' : '取回消息'}
        icon={Undo2}
        disabled={active}
        size={15}
        onClick={() => void withdrawRequest(item.peer, item.id).catch(warn)}
      />
    )
  if (
    item.stage === 'stopped' ||
    item.stage === 'declined' ||
    item.stage === 'failed' ||
    item.stage === 'unpaired'
  )
    return (
      <IconButton
        label="复制原消息"
        icon={Copy}
        size={15}
        onClick={() =>
          void copyText(item.draft!)
            .then(() => toast('已复制原消息'))
            .catch(warn)
        }
      />
    )
  return null
}
export function DispatchHistory({
  thread,
  compact = false,
  space,
}: {
  thread?: string
  compact?: boolean
  space?: SpaceLink
}) {
  const reports = useHub((s) => s.reports)
  const list = reports.filter((r) =>
    space
      ? !!r.space && sameLink(space, r.peer, r.space)
      : thread
        ? r.thread === thread || r.fromThread === thread
        : true,
  )
  if (compact) {
    const item = list.find((r) => !r.collapsed)
    if (!item) return null
    return (
      <div className="dispatch-active">
        <span className="small-dot" data-state={item.stage} />
        <b>{stages[item.stage]}</b>
        <span title={item.text}>{item.note || short(item.text, 44)}</span>
        {item.fromThread && item.thread && item.thread !== thread && threadById(item.thread) && (
          <button className="text-btn" onClick={() => openThread(item.thread!)}>
            查看接力
            <ArrowUpRight size={13} />
          </button>
        )}
        <ReportAction item={item} />
        <IconButton
          label="收起反馈"
          icon={X}
          onClick={() => void clearReport(item.id, true).catch(warn)}
          size={13}
        />
      </div>
    )
  }
  if (!list.length) return null
  return (
    <details open className="dispatch-list">
      <summary>
        发出的任务与操作 <small>{list.length}</small>
      </summary>
      <div className="group-list">
        {list
          .filter((r, i) => i < 25 || (r.files && !terminal(r.stage)))
          .map((r) => {
            const available = !!r.thread && !!threadById(r.thread)
            return (
              <div className="binding-row" key={r.id}>
                <button
                  className="choose-binding"
                  disabled={!available}
                  onClick={() => r.thread && openThread(r.thread)}
                >
                  <span className="small-dot" data-state={r.stage} />
                  <span className="row-data">
                    <strong>
                      {r.title} · {r.peer.name}
                    </strong>
                    <small>
                      {when(r.at)} · {r.note || r.text}
                    </small>
                  </span>
                  <span className="tag">{stages[r.stage]}</span>
                </button>
                <ReportAction item={r} />
                {(!r.files || terminal(r.stage)) && (
                  <IconButton
                    label={r.files && r.stage === 'confirmed' ? '删除回执和对话中的副本入口' : '删除回执'}
                    icon={X}
                    onClick={() => void clearReport(r.id).catch(warn)}
                    size={15}
                  />
                )}
              </div>
            )
          })}
      </div>
    </details>
  )
}

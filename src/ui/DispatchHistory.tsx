import { X } from 'lucide-react'
import { openThread, short, threadById, warn, when } from '../core/app'
import { clearReport, useHub } from '../sync/coordinator'
import type { DispatchStage } from '../sync/wire'
import { IconButton } from './primitives'

const stages: Record<DispatchStage, string> = {
  sending: '待发送',
  sent: '等待送达',
  waiting: '等待接收',
  running: '正在执行',
  done: '已结束',
  stopped: '已停止',
  failed: '未完成',
  review: '待审核',
  declined: '已拒绝',
  confirmed: '已确认',
}
export function DispatchHistory({ thread, compact = false }: { thread?: string; compact?: boolean }) {
  const reports = useHub((s) => s.reports)
  const list = reports.filter((r) => (thread ? r.thread === thread : true))
  if (compact) {
    const item = list[0]
    if (!item) return null
    return (
      <div className="dispatch-active">
        <span className="small-dot" data-state={item.stage} />
        <b>{stages[item.stage]}</b>
        <span title={item.text}>{item.note || short(item.text, 44)}</span>
        <IconButton
          label="收起反馈"
          icon={X}
          onClick={() => void clearReport(item.id).catch(warn)}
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
        {list.slice(0, 25).map((r) => {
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
              <IconButton
                label="删除回执"
                icon={X}
                onClick={() => void clearReport(r.id).catch(warn)}
                size={15}
              />
            </div>
          )
        })}
      </div>
    </details>
  )
}

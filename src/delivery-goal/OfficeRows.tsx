import { ArrowUpRight, Check, CircleAlert, CircleDashed } from 'lucide-react'
import { openStudio, toast, useStoreStatus } from '../core/app'
import type { Artifact } from '../core/types'
import { formatName, type OfficeKind, type officeProgress } from './office'

type Progress = ReturnType<typeof officeProgress>
const states = {
  pending: '待确认',
  running: '生成中',
  denied: '已拒绝',
  error: '未成功',
  cancelled: '已停止',
}

export function OfficeRows({
  kinds,
  progress,
  active,
}: {
  kinds: OfficeKind[]
  progress: Progress
  active: boolean
}) {
  const session = useStoreStatus.getState()
  async function open(item: Artifact) {
    if (!session.ready || session !== useStoreStatus.getState()) return
    try {
      const { studioRevision } = await import('../studio/library')
      if (session !== useStoreStatus.getState()) return
      const current = await studioRevision(item.id, session.scope)
      if (session !== useStoreStatus.getState()) return
      if (current?.kind !== item.kind) {
        toast('没有找到对应的本机作品，请在科研办公里核对。', 'alert')
        return
      }
      openStudio({ kind: item.kind, itemId: item.id })
    } catch {
      if (session === useStoreStatus.getState()) toast('无法打开这份作品，请稍后再试。', 'alert')
    }
  }
  return (
    <ul className="ly-goal-receipts" aria-label="办公文件清单">
      {kinds.map((kind) => {
        const name = formatName[kind]
        const item = progress.results.get(kind)
        const uncertain = progress.uncertain.has(kind)
        const state = progress.waiting.get(kind)
        const waiting = active && (!state || state === 'pending' || state === 'running')
        const Mark = waiting && !uncertain ? CircleDashed : CircleAlert
        const status = uncertain
          ? '待核对'
          : state && (active || (state !== 'pending' && state !== 'running'))
            ? states[state]
            : active
              ? '待生成'
              : '未交付'
        return (
          <li key={kind}>
            {item && !uncertain ? (
              <button
                type="button"
                title={item.title}
                aria-label={'打开已生成的' + name + '《' + item.title + '》'}
                onClick={() => void open(item)}
              >
                <Check size={15} aria-hidden />
                {name}
                <ArrowUpRight size={13} aria-hidden />
              </button>
            ) : (
              <span>
                <Mark size={14} aria-hidden />
                {name}
                <small>{status}</small>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

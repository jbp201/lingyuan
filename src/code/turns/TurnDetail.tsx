import { useEffect, useState } from 'react'
import { FileClock, TriangleAlert } from 'lucide-react'
import { Spinner } from '../../ui/primitives'
import type { TurnDiff, TurnFile, TurnMode } from './contracts'
import type { ReviewProps } from './TurnReview'
import { TurnDifference } from './TurnDiff'

const date = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
type Props = {
  review: ReviewProps
  entry: TurnFile
  reason: string
  plan?: { mode: TurnMode; file: TurnDiff }
  timeline: () => void
  busy: boolean
}
export function TurnDetail({ review, entry, reason, plan, timeline, busy }: Props) {
  const { workspace, data, query, lease } = review
  const { path } = entry
  const records = entry.points
    .map((id) => data.records.find((r) => r.id === id))
    .filter((r) => !!r)
    .reverse()
  const [batch, show] = useState(() =>
    !plan && entry.separate ? (records.find((r) => !r.pending)?.id ?? records[0].id) : '',
  )
  const selected = records.find((r) => r.id === batch)
  const [compare, other] = useState(false)
  const [remote, set] = useState<{ key: string; diff: TurnDiff }>()
  const [error, fail] = useState('')
  const detailKey = batch || (compare ? 'current' : 'history')
  const diff =
    plan?.file ??
    (batch || compare ? undefined : entry.diff) ??
    (remote?.key === detailKey ? remote.diff : undefined)
  const need = !plan && !diff
  useEffect(() => {
    if (!need) return
    let alive = true
    fail('')
    async function read() {
      if (batch) {
        if (selected?.pending) throw Error('这一批写入尚未确认完成。请先在编程台核对。')
        const value = await workspace.backup(batch, path, lease)
        if (!value.exact) throw Error('这一批没有完整的写入后版本，请到文件时间线核对。')
        return { path, before: value.before, after: value.text }
      }
      const next = await workspace.turnHistory(query, lease, path, compare)
      if (
        next.records.length !== data.records.length ||
        next.records.some((c, i) => c.id !== data.records[i].id) ||
        next.files[0]?.state !== entry.state
      )
        throw Error('核对期间记录已有变化，请刷新本轮记录。')
      const result = next.files[0]?.diff
      if (!result || (compare && result.current === undefined))
        throw Error(compare ? '无法核对当前内容，请检查文件状态。' : '无法查看这一版的完整差异。')
      return result
    }
    const timer = setTimeout(
      () =>
        void read()
          .then((value) => {
            if (alive && review.valid()) set({ key: detailKey, diff: value })
          })
          .catch((e) => {
            if (alive) fail(e instanceof Error ? e.message : '无法读取此文件的差异。')
          }),
      65,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [path, compare, query, data, need, workspace, lease, entry.state, batch, detailKey])
  const view = plan?.mode ?? (batch ? 'batch' : compare ? 'current' : 'history')
  const staged =
    plan?.mode === 'recover'
      ? entry.created
        ? '放回原路径'
        : '恢复本轮写入'
      : entry.created
        ? '收回本轮新建文件'
        : '退回本轮写入前'
  return (
    <section className="lyc-turn-detail">
      <div className="lyc-turn-path">
        <b title={path} dir="ltr">
          {path}
        </b>
        {!plan && (
          <button
            type="button"
            className="text-btn"
            disabled={busy}
            onClick={timeline}
            title="打开文件时间线，按片段恢复到草稿"
          >
            <FileClock size={15} />
            文件时间线
          </button>
        )}
      </div>
      {plan ? (
        <p className="lyc-turn-note">{staged}</p>
      ) : records.length > 1 ? (
        <label className="lyc-turn-steps">
          <span>对照范围</span>
          <select
            value={batch}
            aria-label="选择对照范围"
            onChange={(e) => {
              show(e.target.value)
              other(false)
              fail('')
            }}
          >
            {!entry.separate && <option value="">合并查看本轮 {records.length} 次写入</option>}
            {records.map((c, i) => (
              <option key={c.id} value={c.id}>
                第 {i + 1} 次 · {date.format(c.at)} · {c.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="lyc-turn-note">
          {date.format(records[0].at)} · {records[0].title}
        </p>
      )}
      {reason && (
        <div className="lyc-turn-alert" role="status">
          <TriangleAlert size={15} />
          <span>{reason}</span>
          {!plan && !batch && entry.canCompare && entry.state === 'blocked' && (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                other(!compare)
                fail('')
              }}
            >
              {compare ? '返回本轮差异' : '对比当前'}
            </button>
          )}
        </div>
      )}
      {error ? (
        <p className="lyc-turn-empty" role="alert">
          {error}
        </p>
      ) : diff ? (
        <TurnDifference key={view + batch} diff={diff} view={view} />
      ) : (
        <div className="lyc-turn-empty">
          <Spinner />
          正在读取文件差异…
        </div>
      )}
    </section>
  )
}

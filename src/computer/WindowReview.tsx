import { useEffect, useState } from 'react'
import { Pause } from 'lucide-react'
import type { Approval } from '../core/types'
import { currentGrant, pauseComputer, useComputer } from './session'
import { currentMap } from './steps'
import type { StepMap } from './contracts'
import './review.css'

function Location({ map }: { map: StepMap }) {
  const target = map.boxes[map.selected]
  const status = map.checked === undefined ? undefined : map.boxes[map.checked]
  if (!target || map.width <= 0 || map.height <= 0) return null
  const radius = Math.max(map.width / 158, map.height / 90) * 3.5
  return (
    <figure className="ly-step-place">
      <svg
        viewBox={'0 0 ' + map.width + ' ' + map.height}
        aria-label="上次核对的窗口相对位置，强调本次目标"
        role="img"
      >
        <rect width={map.width} height={map.height} className="ly-step-window" />
        {map.boxes.map((item, i) => (
          <rect key={i} {...item} />
        ))}
        <rect {...target} className="ly-step-active" />
        {status && <rect {...status} className="ly-step-status" />}
        <circle cx={map.x} cy={map.y} r={radius} />
      </svg>
      <figcaption>
        {status ? '实线操作 · 虚线核对' : '目标位置示意'}
        {map.step > 1 ? ' · 同页第 ' + map.step + ' 项' : ''}
      </figcaption>
    </figure>
  )
}

/** Format the reviewed text itself. The map contains no additional labels,
 * input contents or window names. Unknown rows remain visible as received. */
function ActionText({ text }: { text: string }) {
  return (
    <div className="ly-step-lines">
      {text.split('\n').map((line, i) => {
        const row = /^(窗口|控件|位置|替换为|核对位置|预期)　(.+)$/u.exec(line)
        return row ? (
          <div key={i} data-fill={row[1] === '替换为'}>
            <span>{row[1]}</span>
            <bdi>{row[2]}</bdi>
          </div>
        ) : (
          <p key={i}>{line}</p>
        )
      })}
    </div>
  )
}

export default function WindowReview({
  request,
  owner,
  thread,
}: {
  request: Approval
  owner: string
  thread: string
}) {
  const status = useComputer((state) => state.status)
  const deadline = useComputer((state) => state.expiresAt)
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const live = status === 'active' && !!currentGrant(owner, thread)
  const map =
    request.name === 'computer_act' && live
      ? currentMap(owner, thread, request.runId, request.id)
      : undefined
  const remaining = Math.max(
    0,
    Math.ceil(
      (Math.min(map?.expiresAt ?? Infinity, deadline ?? Infinity, request.at + 73000) - now) / 1000,
    ),
  )
  useEffect(() => {
    if (remaining === 0 && map?.expiresAt && currentMap(owner, thread, request.runId, request.id) === map)
      pauseComputer('本页核对已到期，请重新观察窗口。')
  }, [remaining, map, owner, thread, request.runId, request.id])
  return (
    <div className="ly-step">
      <div className="ly-step-content" data-place={!!map}>
        {map && <Location map={map} />}
        {map && request.detail ? <ActionText text={request.detail} /> : <pre>{request.detail}</pre>}
      </div>
      {live && (
        <div className="ly-step-control">
          <span>
            仅本次 · 剩余 <time>{remaining}</time> 秒
          </span>
          <button
            type="button"
            className="text-btn"
            title="暂停授权并停止本轮任务"
            onClick={() => pauseComputer()}
          >
            <Pause size={14} />
            暂停并停止本轮
          </button>
        </div>
      )}
    </div>
  )
}

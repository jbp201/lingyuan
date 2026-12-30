import { useEffect, useState } from 'react'
import type { ChatEntry } from '../core/types'
import { useLiveRun } from '../core/live-run'

function seconds(at: number) {
  const elapsed = Math.max(0, Math.floor((Date.now() - at) / 1000))
  return elapsed < 5
    ? ''
    : elapsed < 60
      ? elapsed + ' 秒'
      : Math.floor(elapsed / 60) + ' 分 ' + (elapsed % 60) + ' 秒'
}
function Clock({ at }: { at: number }) {
  const [time, set] = useState(() => seconds(at))
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) set(seconds(at))
    }
    const timer = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [at])
  return time ? <small>{time}</small> : null
}

export default function LiveRun({ entry, remote }: { entry: ChatEntry; remote: boolean }) {
  const stage = useLiveRun((s) => (remote ? undefined : s.get(entry.id)))
  const preparing = stage?.phase === 'draft'
  if (entry.text && !preparing && stage?.phase !== 'waiting' && stage?.phase !== 'thinking') return null
  const title = preparing
    ? stage.title
    : stage?.phase === 'thinking'
      ? '正在思考'
      : stage?.phase === 'waiting'
        ? stage.round > 1
          ? '等待模型继续'
          : '等待模型回复'
        : '正在处理'
  return (
    <div
      className="stream-pulse"
      aria-label={title}
      title={preparing ? '模型正在准备工具参数，尚未执行。字符数是已收到的参数长度。' : undefined}
    >
      <i />
      <i />
      <i />
      <span>
        {title}
        {preparing && (stage.total ?? 0) > 1 && <small>已收到 {stage.total} 项</small>}
        {preparing && (stage.characters ?? 0) > 0 && (
          <small>{stage.characters?.toLocaleString('zh-CN')} 字符</small>
        )}
        {!remote && <Clock at={entry.at} />}
      </span>
    </div>
  )
}

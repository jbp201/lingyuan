import { useEffect, useState } from 'react'
import type { ChatEntry } from '../core/types'
import { useLiveRun } from '../core/live-run'
import { displayStep } from '../activity/labels'
import { unfinished } from './operation-copy'
import './operation-trace.css'

function seconds(at: number, now: number) {
  const elapsed = Math.max(0, Math.floor((now - at) / 1000))
  return elapsed < 5
    ? ''
    : elapsed < 60
      ? elapsed + ' 秒'
      : Math.floor(elapsed / 60) + ' 分 ' + (elapsed % 60) + ' 秒'
}
function Clock({ at, started, received }: { at: number; started?: number; received?: number }) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) set(Date.now())
    }
    const timer = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [at])
  const time = seconds(at, now)
  if (!time) return null
  const quiet = received ? now - received : 0
  const notice =
    started && now - started >= 20000
      ? !received
        ? '尚未收到内容'
        : quiet >= 15000
          ? Math.floor(quiet / 1000) + ' 秒无新内容'
          : quiet <= 4500
            ? '仍在接收'
            : ''
      : ''
  return (
    <>
      <small title="从任务开始计时">已用 {time}</small>
      {!!notice && (
        <small className="ly-live-data" title="按本次请求收到的文字、思考或工具参数计算，不代表执行进度。">
          {notice}
        </small>
      )}
    </>
  )
}

export default function LiveRun({ entry, remote }: { entry: ChatEntry; remote: boolean }) {
  const stage = useLiveRun((s) => (remote ? undefined : s.get(entry.id)))
  if (entry.state !== 'running' || entry.approval) return null
  // The live action already has its name and state in the operation log.
  if (entry.steps?.some((s) => unfinished(s) && displayStep(s, remote))) return null
  const preparing = stage?.phase === 'draft'
  if (entry.text && !preparing && stage?.phase !== 'waiting' && stage?.phase !== 'thinking') return null
  const title = preparing
    ? stage.title?.startsWith('准备')
      ? stage.title
      : '准备' + (stage.title || '操作')
    : stage?.phase === 'thinking'
      ? '正在思考'
      : stage?.phase === 'waiting'
        ? '等待模型回复'
        : stage?.phase === 'responding'
          ? '正在回复'
          : '正在处理'
  return (
    <div
      className="stream-pulse"
      aria-label={preparing ? title + '，尚未执行' : title}
      title={preparing ? '模型正在准备工具参数，尚未执行。字符数是已收到的参数长度。' : undefined}
    >
      <i />
      <i />
      <i />
      <span className="ly-live-copy">
        <b role="status">
          {title}
          {preparing && '，尚未执行'}
        </b>
        {!!stage && stage.round > 1 && <small>第 {stage.round} 次请求</small>}
        {preparing && (stage.total ?? 0) > 1 && <small>{stage.total} 项操作</small>}
        {preparing && (stage.characters ?? 0) > 0 && (
          <small>已接收 {stage.characters?.toLocaleString('zh-CN')} 字符</small>
        )}
        {!remote && <Clock at={entry.at} started={stage?.started} received={stage?.received} />}
      </span>
    </div>
  )
}

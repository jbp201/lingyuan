import { useEffect, useState } from 'react'
import { AppWindow, Pause, X } from 'lucide-react'
import { pauseComputer, stopComputer, useComputer } from './session'
import { levels } from './limits'
import './bar.css'

export default function ComputerBar({ open }: { open: () => void }) {
  const { status, title, app, expiresAt, reason, sent, level, recent } = useComputer()
  const [now, update] = useState(Date.now)
  useEffect(() => {
    const refresh = () => update(Date.now())
    const timer = setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const left = Math.max(0, Math.ceil(((expiresAt || now) - now) / 1000))
  const paused = status === 'paused'
  return (
    <div className="ly-computer-strip" aria-label="授权窗口">
      <button className="ly-computer-target" onClick={open} title={reason || title || app}>
        <AppWindow size={17} />
        <span>
          <strong>{title || app || '电脑操作'}</strong>
          <small>
            {paused
              ? '已暂停 · 点击查看'
              : left > 0
                ? sent
                  ? levels[level ?? 'full'] +
                    ' · 已发送 ' +
                    sent +
                    ' 步 · ' +
                    (recent?.[0]?.verdict === 'changed' ? '已核对变化' : '查看回执')
                  : levels[level ?? 'full'] + ' · 仅本机'
                : '已过期 · 重新选择窗口'}
          </small>
        </span>
        {left > 0 && (
          <time>
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </time>
        )}
      </button>
      {!paused && left > 0 && (
        <button title="暂停电脑操作" onClick={() => pauseComputer()}>
          <Pause size={14} /> 暂停
        </button>
      )}
      <button title="撤销当前窗口授权" onClick={stopComputer}>
        <X size={15} /> 撤销
      </button>
      {paused && reason && <p role="status">{reason}</p>}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { ChevronRight, Clock3, MessageSquareText, Radio, Square } from 'lucide-react'
import { safeError, useData } from '../core/app'
import { platform } from '../platform'
import type { RelayDuration } from '../platform/contracts'
import { useHub } from '../sync/coordinator'
import { startStandby, stopStandby, useStandby } from '../sync/standby'
import { Modal, Spinner, errorCaption } from './primitives'
import './standby.css'

const times: Exclude<RelayDuration, 0>[] = [15, 30, 60, 120]

export function Standby() {
  const [visible, open] = useState(false)
  const [duration, choose] = useState<Exclude<RelayDuration, 0>>(30)
  const [error, problem] = useState('')
  const { until, pending, held, channels } = useStandby()
  const native = channels?.map((c) => (c === 'lan' ? '局域网' : '账号')).join('、')
  const notify = useData((s) => s.notify)
  const share = useData((s) => s.syncConversations)
  const paired = useHub((s) => s.peers.some((p) => p.permission.share))
  const [at, tick] = useState(Date.now)
  const active = until > at
  useEffect(() => {
    if (!until) return
    tick(Date.now())
    const t = setInterval(() => tick(Date.now()), 12000)
    return () => clearInterval(t)
  }, [until])
  const deadline = new Date(until).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const begin = async () => {
    problem('')
    try {
      await startStandby(duration)
      open(false)
    } catch (e) {
      problem(safeError(e))
    }
  }
  const help = !share
    ? '请先在「本机同步偏好」中开启「允许本机任务接力」。'
    : !paired
      ? '请先配对一台允许任务接力的设备。'
      : ''
  return (
    <>
      <section className="ly-standby" data-on={active}>
        <button
          className="ly-standby-main"
          onClick={() => {
            problem('')
            open(true)
          }}
          aria-label="限时后台接力"
        >
          <span className="ly-standby-icon">{active ? <Radio size={19} /> : <Clock3 size={19} />}</span>
          <span>
            <strong>{active ? '后台接力已开启 · ' + deadline + ' 结束' : '限时后台接力'}</strong>
            <small>
              {held
                ? '有待接收的其他内容，请保持灵元在前台。'
                : active
                  ? native
                    ? '原生提醒 · ' + native
                    : '设备暂不支持原生提醒，长时锁屏后请回前台查看'
                  : '切换应用或锁屏时接收新消息提醒'}
            </small>
          </span>
          {!active && <ChevronRight size={17} />}
        </button>
        {active && (
          <button className="btn sm" onClick={stopStandby} title="停止后台接力">
            <Square size={13} />
            停止
          </button>
        )}
      </section>
      {visible && (
        <Modal
          title="限时后台接力"
          small
          close={() => {
            if (!pending) open(false)
          }}
          hint="使用已配对设备的加密通道收取文字消息与任务进度。"
          foot={
            active ? (
              <button
                className="btn primary"
                onClick={() => {
                  stopStandby()
                  open(false)
                }}
              >
                停止接力
              </button>
            ) : (
              <>
                <button className="btn" onClick={() => open(false)} disabled={pending}>
                  取消
                </button>
                <button disabled={!!help || pending} className="btn primary" onClick={() => void begin()}>
                  {pending ? <Spinner /> : <MessageSquareText size={16} />}
                  {'开启 ' + duration + ' 分钟'}
                </button>
              </>
            )
          }
        >
          {active ? (
            <div className="ly-standby-until">
              到 {deadline} 结束 · 剩余约 {Math.max(1, Math.ceil((until - at) / 60000))} 分钟
            </div>
          ) : (
            <div className="ly-standby-durations" role="group" aria-label="后台接力时长">
              {times.map((v) => (
                <button key={v} aria-pressed={duration === v} disabled={pending} onClick={() => choose(v)}>
                  <b>{v}</b> 分钟
                </button>
              ))}
            </div>
          )}
          <div className="ly-standby-help">
            <p>通知栏会显示接力状态，可以随时停止。仅本次有效，移除应用、切换账号或解除配对会结束接力。</p>
            <p>
              新任务留在手机等待确认。手机在后台时不会自动接受请求或批准写入。遇到文件、日程等内容，请回到灵元继续接收。
            </p>
            <p>
              锁屏时间较长时，原生提醒只查询是否有新消息，回到灵元再读取正文。请保持电脑运行，系统省电与网络中断可能延迟提醒，收信会使用电量与流量。
            </p>
            {!notify && <p>开启后将同时打开灵元的任务通知。</p>}
            {help && <strong>{help}</strong>}
            {errorCaption(error)}
            {error && platform.openNotificationSettings && (
              <button
                className="text-btn"
                onClick={() =>
                  void platform.openNotificationSettings!().catch((e) => problem(safeError(e)))
                }
              >
                通知设置
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

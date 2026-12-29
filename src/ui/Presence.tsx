import { useEffect, useState } from 'react'
import { Bell, PanelBottomClose, LockKeyhole, PanelsTopLeft } from 'lucide-react'
import { toast, update, useData, warn } from '../core/app'
import { isDesktop, platform } from '../platform'
import { call } from '../platform/desktop'
import { useHub } from '../sync/coordinator'
import { useLocal } from '../sync/local'
import { useTasks } from './useTasks'
import { busy } from '../core/runner'
import { useDeferredNotice, followNotice, dismissNotice } from '../core/notifications'
import { Row, Toggle } from './primitives'

export function NoticeBanner() {
  const pending = useDeferredNotice((s) => s.target)
  if (!pending) return null
  return (
    <div className="ly-notice-banner" role="status">
      <Bell size={15} />
      <span>有一条待查看的提醒</span>
      <button className="text-btn" onClick={() => followNotice(pending)}>
        继续查看
      </button>
      <button className="text-btn subtle" onClick={dismissNotice}>
        忽略
      </button>
    </div>
  )
}
export function TrayActivity() {
  const enabled = useData((s) => s.keepTray)
  const asks = useHub(
    (s) => s.requests.length + (s.cloud?.invites.filter((i) => i.to === s.cloud?.selfId).length ?? 0),
  )
  const invites = useLocal((s) => s.host?.pending.length || 0)
  const threads = useTasks()
  const waiting = enabled ? threads.filter((t) => busy(t)?.state === 'review').length : 0
  const running = enabled ? threads.filter((t) => busy(t)?.state === 'running').length : 0
  useEffect(() => {
    if (!isDesktop) return
    let active = true
    void call('desktop.tray', { enabled, pending: asks + invites + waiting, running })
      .then((visible) => {
        if (active && enabled && !visible) {
          update({ keepTray: false })
          toast('系统托盘不可用，关闭窗口仍会退出灵元。', 'alert')
        }
      })
      .catch(warn)
    return () => {
      active = false
    }
  }, [enabled, asks, invites, waiting, running])
  return null
}

export function PresenceSettings() {
  const notify = useData((s) => s.notify)
  const tray = useData((s) => s.keepTray)
  const privateChat = useData((s) => !!s.privateByDefault)
  const [pinning, pin] = useState(false)
  const [widget, explain] = useState('')
  const requestWidget = async () => {
    if (!platform.requestWidgetPin || pinning) return
    pin(true)
    const manual = '长按手机主屏空白处，打开「小组件 → 灵元」，添加「灵元快捷办公」。'
    try {
      const result = await platform.requestWidgetPin()
      explain(result.status === 'requested' ? '已请求桌面添加，请在系统提示中确认。' : manual)
    } catch {
      explain(manual)
    } finally {
      pin(false)
    }
  }
  const [permission, setPermission] = useState<'granted' | 'prompt' | 'denied' | null>(() =>
    platform.notificationPermission ? null : 'granted',
  )
  useEffect(() => {
    let live = true
    const check = () =>
      void platform
        .notificationPermission?.()
        .then((v) => {
          if (live) setPermission(v)
        })
        .catch(() => {
          if (live) setPermission('denied')
        })
    check()
    const off = platform.onResume?.(check)
    return () => {
      live = false
      off?.()
    }
  }, [])
  const switchNotice = async (enabled: boolean) => {
    if (!enabled) {
      update({ notify: false })
      return
    }
    if (permission === 'denied' && platform.openNotificationSettings) {
      update({ notify: true })
      await platform.openNotificationSettings()
      return
    }
    if (platform.requestNotificationPermission && permission !== 'granted') {
      const granted = await platform.requestNotificationPermission()
      setPermission(granted ? 'granted' : (await platform.notificationPermission?.()) || 'denied')
      if (!granted) {
        toast('系统通知尚未开启，仍可在任务中心查看进度。')
        return
      }
    }
    update({ notify: true })
  }
  return (
    <>
      <Row
        title="任务提醒"
        icon={Bell}
        note={
          permission === 'denied'
            ? '系统已关闭通知，点开关前往系统设置。'
            : permission === 'prompt'
              ? '允许后提醒审批、完成和设备来信'
              : '点击提醒直达任务。通知隐藏会话标题与正文。'
        }
      >
        <Toggle
          value={notify && permission === 'granted'}
          onChange={(v) => void switchNotice(v).catch(warn)}
          label="任务提醒"
        />
      </Row>
      <Row
        title="新对话默认仅本机"
        icon={LockKeyhole}
        note="不自动同步给配对设备。发送时仍会提交给选定的模型。"
      >
        <Toggle
          label="默认仅本机"
          value={privateChat}
          onChange={(privateByDefault) => update({ privateByDefault })}
        />
      </Row>
      {platform.requestWidgetPin && (
        <Row
          title="灵元快捷办公"
          icon={PanelsTopLeft}
          note={widget || '在手机主屏直接开始对话、扫描、新建笔记或查看任务。'}
        >
          <button className="btn sm" disabled={pinning} onClick={() => void requestWidget()}>
            添加到主屏
          </button>
        </Row>
      )}
      {isDesktop && (
        <Row
          title="关闭窗口后留在托盘"
          icon={PanelBottomClose}
          note="保持电脑唤醒时，可继续处理手机请求。右键托盘图标可退出。"
        >
          <Toggle value={tray} label="留在系统托盘" onChange={(keepTray) => update({ keepTray })} />
        </Row>
      )}
    </>
  )
}

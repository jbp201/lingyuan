import { useCallback, useEffect, useRef, useState } from 'react'
import { MonitorSmartphone, RefreshCw, Smartphone, Clock3, LogOut, ChevronDown } from 'lucide-react'
import { engine, useAccount } from '../core/models'
import { safeError, toast } from '../core/app'
import type { LoginDevice } from '../engine'
import { Confirm, Modal, Spinner, errorCaption } from './primitives'
import './login-devices.css'

function time(sec: number) {
  if (!sec || Math.abs(sec) > 8.64e12) return '未提供'
  return new Date(sec * 1000).toLocaleString('zh-CN', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function LoginDevices({ session, close }: { session: string; close: () => void }) {
  const [items, list] = useState<LoginDevice[]>()
  const [selected, choose] = useState<LoginDevice>()
  const [busy, wait] = useState(true)
  const [error, fail] = useState('')
  const job = useRef<AbortController | undefined>(undefined)
  const web = useAccount((s) => s.snapshot?.authKind === 'web')
  const valid = useCallback(
    (ctrl: AbortController) =>
      !ctrl.signal.aborted && job.current === ctrl && useAccount.getState().snapshot?.sessionId === session,
    [session],
  )
  const refresh = useCallback(async () => {
    job.current?.abort()
    const ctrl = (job.current = new AbortController())
    fail('')
    choose(undefined)
    wait(true)
    try {
      const data = await engine.station.loginDevices(ctrl.signal)
      if (valid(ctrl)) list(data)
    } catch (e) {
      if (valid(ctrl)) {
        list(undefined)
        fail(safeError(e))
      }
    } finally {
      if (valid(ctrl)) wait(false)
    }
  }, [valid])
  useEffect(() => {
    void refresh()
    return () => job.current?.abort()
  }, [refresh])
  const remove = async () => {
    if (!selected || selected.current || busy || useAccount.getState().snapshot?.sessionId !== session)
      return
    const ctrl = (job.current = new AbortController())
    wait(true)
    fail('')
    try {
      await engine.station.signOutDevice(selected.handle, ctrl.signal)
      if (!valid(ctrl)) return
      toast('站点已确认退出所选登录。')
      await refresh()
    } catch (e) {
      if (valid(ctrl)) {
        list(undefined)
        choose(undefined)
        wait(false)
        fail(safeError(e))
      }
    }
  }
  return (
    <Modal
      title="登录设备"
      close={close}
      extra="ly-login-devices"
      hint="灵元账号当前的网页登录，包括通过站点登录的客户端。设备配对和模型令牌在各自的页面管理。"
    >
      <div className="ly-login-summary">
        <span role="status">
          {busy ? '正在核对…' : items ? '共 ' + items.length + ' 条登录' : '未读取'}
        </span>
        <button className="text-btn" disabled={busy} onClick={() => void refresh()}>
          {busy ? <Spinner /> : <RefreshCw size={15} />}刷新列表
        </button>
      </div>
      {errorCaption(error)}
      {!busy && items?.length === 0 && <p className="footnote">站点当前没有返回有效的网页登录。</p>}
      {!web && <p className="footnote">当前使用个人访问令牌，该令牌不在网页登录列表中。</p>}
      {items?.map((item) => {
        const Icon = /Android|iOS/.test(item.device) ? Smartphone : MonitorSmartphone
        return (
          <details className="ly-login-device" key={item.handle}>
            <summary>
              <Icon size={21} strokeWidth={1.7} />
              <span>
                <strong>
                  {item.device}
                  {item.current && <em>当前登录</em>}
                </strong>
                <small>最近活动　{time(item.active || item.created)}</small>
              </span>
              <ChevronDown size={16} />
            </summary>
            <dl>
              <dt>登录方式</dt>
              <dd>{item.method}</dd>
              <dt>登录时间</dt>
              <dd>{time(item.created)}</dd>
              <dt>到期时间</dt>
              <dd>{time(item.expires)}</dd>
              {item.network && (
                <>
                  <dt>网络地址</dt>
                  <dd>{item.network}</dd>
                </>
              )}
            </dl>
            {item.current ? (
              <p className="footnote">要退出本机，请使用设置里的「退出当前账号」。</p>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => choose(item)}>
                <LogOut size={15} />
                退出这次登录
              </button>
            )}
          </details>
        )
      })}
      <div className="ly-login-tip">
        <Clock3 size={16} />
        <p>
          名称由客户端信息推断。活动时间按本机时区显示，同一设备可能有多次登录。退出不会删除已保存的资料或解除设备配对。
        </p>
      </div>
      {selected && (
        <Confirm
          title="退出所选登录？"
          action="退出这次登录"
          close={() => choose(undefined)}
          confirm={remove}
          danger
        >
          <p>
            {selected.device}　{time(selected.created)}
          </p>
          <p>
            该客户端会失去本次登录的续期权限。已有访问权限可能在短时间内继续有效。如需停用模型令牌，请到「模型与分组」单独处理。
          </p>
        </Confirm>
      )}
    </Modal>
  )
}

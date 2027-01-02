import { useEffect, useRef, useState } from 'react'
import {
  AppWindow,
  ArrowRight,
  Check,
  Eye,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Timer,
} from 'lucide-react'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import type { Surface, Target, WindowLevel } from './contracts'
import { ScopePicker, Restrict, Results } from './Permissions'
import { levels } from './limits'
import ControlPreview from './ControlPreview'
import {
  authorize,
  inspectWindow,
  listWindows,
  message,
  ownsComputer,
  pauseComputer,
  restoreWindow,
  resumeWindow,
  restrictWindow,
  stopComputer,
  useComputer,
} from './session'
import './computer.css'

type Props = {
  scope: string
  threadId?: string
  close: () => void
  activated?: () => void
  suggested?: WindowLevel
  withoutWindow?: () => void
}
export default function ComputerPanel({
  scope,
  threadId,
  close,
  activated,
  suggested,
  withoutWindow,
}: Props) {
  const session = useComputer()
  const [windows, setWindows] = useState<Target[]>()
  const [minimized, minimize] = useState(false)
  const [restored, restoredOnly] = useState(false)
  const [filter, search] = useState('')
  const [offset, page] = useState(0)
  const [selected, pick] = useState('')
  const [consent, allow] = useState(false)
  const [level, setLevel] = useState<WindowLevel>(suggested ?? 'full')
  const [error, fail] = useState('')
  const [surface, preview] = useState<Surface>()
  const [now, time] = useState(Date.now)
  const mounted = useRef(false)
  const pendingGrant = useRef(false)
  const checking = useRef(false)
  const current = session.status === 'active' || session.status === 'paused'
  const own = ownsComputer(scope, threadId)
  const paused = session.status === 'paused'
  const recovery = own && paused ? session.recovery : undefined
  const reveal = recovery?.stage === 'minimized'
  const target = useRef<HTMLElement>(null)
  useEffect(() => {
    if (recovery) target.current?.scrollIntoView({ block: 'nearest' })
  }, [recovery, error])
  const busy = session.busy
  const remaining = Math.max(0, Math.ceil(((session.expiresAt ?? 0) - now) / 1000))
  const clock = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
  useEffect(() => {
    mounted.current = true
    const timer = setInterval(() => time(Date.now()), 1000)
    return () => {
      mounted.current = false
      clearInterval(timer)
      if (pendingGrant.current && useComputer.getState().status !== 'active') stopComputer()
      if (checking.current && ownsComputer(scope, threadId)) stopComputer()
    }
  }, [])
  useEffect(() => {
    if (session.status !== 'active') preview(undefined)
  }, [session.status])
  const stop = () => {
    stopComputer()
    fail('')
    preview(undefined)
    setWindows(undefined)
    minimize(false)
    restoredOnly(false)
    pick('')
    allow(false)
  }
  const dismiss = () => {
    if (!current || checking.current) stop()
    close()
  }
  async function attempt(work: () => Promise<void>) {
    fail('')
    try {
      await work()
    } catch (e) {
      if (mounted.current) fail(message(e))
    }
  }
  function checkPaused(display: boolean) {
    if (busy || checking.current || !own || !paused || display !== reveal) return
    checking.current = true
    void attempt(async () => {
      try {
        await resumeWindow(scope, threadId, recovery?.key, display)
      } finally {
        checking.current = false
      }
    })
  }
  function refresh(minimal: boolean) {
    setWindows(undefined)
    minimize(minimal)
    restoredOnly(false)
    pick('')
    allow(false)
    search('')
    void attempt(async () => {
      const items = await listWindows(scope, minimal)
      if (mounted.current) setWindows(items)
    })
  }
  function restore() {
    if (!minimized || !selected) return
    void attempt(async () => {
      try {
        const items = await restoreWindow(scope, selected)
        if (mounted.current) {
          minimize(false)
          restoredOnly(true)
          setWindows(items)
        }
      } catch (e) {
        if (mounted.current) {
          setWindows(undefined)
          minimize(false)
        }
        throw e
      } finally {
        if (mounted.current) {
          pick('')
          search('')
          allow(false)
        }
      }
    })
  }
  const grant = () => {
    if (!consent || !selected || minimized) return
    void attempt(async () => {
      pendingGrant.current = true
      try {
        await authorize(scope, threadId, selected, level)
        if (mounted.current) activated?.()
        else stopComputer()
      } finally {
        pendingGrant.current = false
      }
      if (mounted.current) {
        setWindows(undefined)
        restoredOnly(false)
        pick('')
        allow(false)
        time(Date.now())
      }
    })
  }
  const name = windows?.find((item) => item.id === selected)
  const visible = windows?.filter((w) =>
    (w.title + ' ' + w.app).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  )
  function localView(start: number) {
    void attempt(async () => {
      preview(undefined)
      const data = await inspectWindow(start)
      if (mounted.current) {
        page(start)
        preview(data)
      }
    })
  }
  return (
    <Modal
      title="电脑操作"
      hint={
        surface && own && !paused
          ? '剩余 ' + clock + ' · ' + session.app + ' · ' + session.title
          : suggested && !current
            ? '草稿未发送。核对窗口和范围后，返回对话发送。'
            : '只授权一个可见窗口。每次读取和操作都由你在本机核对。'
      }
      close={dismiss}
      wide
      extra="ly-window-panel"
      foot={
        <>
          {busy && <Spinner />}
          {current ? (
            <>
              <button type="button" className="btn negative ly-window-stop" onClick={stop}>
                <Square size={14} />
                撤销授权
              </button>
              {!paused && (
                <button type="button" className="btn" onClick={() => pauseComputer()}>
                  <Pause size={14} />
                  暂停
                </button>
              )}
              {own && paused && !reveal ? (
                <button
                  key={recovery?.key || 'resume'}
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  data-ly-window-action="resume"
                  data-ly-window-review-key={recovery?.key}
                  onClick={() => checkPaused(false)}
                >
                  {recovery?.stage === 'manual' ? <RefreshCw size={14} /> : <Play size={14} />}
                  {recovery?.stage === 'manual' ? '重新核对' : '继续授权'}
                </button>
              ) : (
                <button type="button" className={reveal ? 'btn' : 'btn primary'} onClick={dismiss}>
                  返回对话
                  <ArrowRight size={15} />
                </button>
              )}
            </>
          ) : (
            <>
              {withoutWindow && (
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={() => {
                    stop()
                    withoutWindow()
                  }}
                >
                  本条不用窗口
                </button>
              )}
              <button type="button" className="btn" onClick={dismiss}>
                取消
              </button>
              {session.available && minimized ? (
                <button
                  type="button"
                  className="btn primary"
                  data-ly-window-action="restore"
                  data-ly-window-choice={selected}
                  disabled={busy || !name?.minimized}
                  onClick={restore}
                >
                  <AppWindow size={16} />
                  还原并核对
                </button>
              ) : (
                session.available && (
                  <button
                    type="button"
                    className="btn primary"
                    data-ly-window-action="grant"
                    data-ly-window-level={level}
                    data-ly-window-choice={selected}
                    disabled={busy || !name || !consent}
                    onClick={grant}
                  >
                    <ShieldCheck size={16} />
                    授权 5 分钟
                  </button>
                )
              )}
            </>
          )}
        </>
      }
    >
      <div className="ly-window-body">
        {current ? (
          <>
            <section
              className="ly-window-current"
              ref={target}
              data-ly-window-review={recovery?.key}
              data-ly-window-stage={recovery?.stage}
            >
              <div>
                <AppWindow size={21} />
                <span>
                  <b data-ly-window-name="">{session.title}</b>
                  <small data-ly-window-app="">
                    {session.app} · {paused ? '已暂停 · ' + levels[session.level ?? 'full'] : '授权中'}
                  </small>
                </span>
                <time>
                  <Timer size={15} />
                  {clock}
                </time>
              </div>
              <p role="status">
                {!own
                  ? '此窗口已绑定其他对话。请回到原对话或撤销后再选择。'
                  : paused
                    ? session.reason || '本机授权已暂停，需手动继续。'
                    : threadId
                      ? '只有当前对话能够申请操作。'
                      : '授权将在本机发送新对话后绑定，未发送前不会交给模型。'}
              </p>
              {recovery && (
                <div className="ly-window-recovery" key={recovery.key}>
                  {reveal ? (
                    <>
                      <span>
                        <b>还原后授权仍暂停</b>
                        <small>还原可能露出窗口内容。已手动还原时，只核对原窗口。</small>
                      </span>
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={busy}
                        data-ly-window-action="restorePaused"
                        data-ly-window-review-key={recovery.key}
                        onClick={() => checkPaused(true)}
                      >
                        <AppWindow size={15} />
                        还原并核对
                      </button>
                    </>
                  ) : recovery.stage === 'review' ? (
                    <span>
                      <b data-ly-window-placement="">{recovery.placement}</b>
                      <small>确认是原窗口后再继续。旧操作不会重复执行。</small>
                    </span>
                  ) : (
                    <small>仍无法核对时，请撤销授权后重新选择窗口。</small>
                  )}
                </div>
              )}
              {recovery && errorCaption(error)}
            </section>
            {own && !paused && (
              <Restrict
                busy={busy}
                level={session.level ?? 'full'}
                change={(next) => {
                  void attempt(async () => {
                    await restrictWindow(next)
                    preview(undefined)
                    page(0)
                  })
                }}
              />
            )}
            {own && <Results rows={session.recent} />}
            {own && !paused && (
              <div className="ly-window-instructions">
                <span>
                  <b>先在本机查看窗口结构</b>
                  <small>模型申请观察时，会另行列出要发送的文字。</small>
                </span>
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy}
                  data-ly-window-action="inspect"
                  onClick={() => localView(0)}
                >
                  <Eye size={16} />
                  {surface ? '刷新控件' : '本机预览'}
                </button>
              </div>
            )}
            {surface && own && !paused && <ControlPreview view={surface} />}
            {surface && own && !paused && (offset > 0 || surface.next != null) && (
              <div className="row wrap">
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy || !offset}
                  data-ly-window-action="inspect"
                  onClick={() => localView(Math.max(0, offset - 90))}
                >
                  上一批
                </button>
                <small>
                  第 {offset + 1} 至 {offset + surface.controls.length} 项
                </small>
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy || surface.next == null}
                  data-ly-window-action="inspect"
                  onClick={() => localView(surface.next ?? 0)}
                >
                  下一批
                </button>
              </div>
            )}
            {own && !paused && session.level !== 'view' && (
              <p>
                「规划」只可申请查看控件。同页普通字段可逐项核对，也可在一张核对卡里选择最多 4
                项并批准一次。
              </p>
            )}
          </>
        ) : !session.available ? (
          <p>请使用支持本机窗口操作的灵元 Windows 版。</p>
        ) : (
          <>
            {session.status === 'expired' && !windows && (
              <p role="status" className="ly-window-message">
                {session.reason || '上次窗口授权已结束。'}
              </p>
            )}
            <div className="ly-window-instructions">
              <span>
                <b>
                  {minimized
                    ? '选择要还原的窗口'
                    : restored
                      ? '已还原，请重新选择并核对'
                      : '选择要操作的窗口'}
                </b>
                <small>
                  {minimized
                    ? '只列出当前桌面可辨认的目标。同名或未列出的窗口请手动还原。'
                    : restored
                      ? '核对窗口标题与位置，再决定是否授权。'
                      : '请把灵元与目标窗口放在同一桌面。列表只在本机显示。'}
                </small>
              </span>
              <button
                type="button"
                className="btn sm"
                data-ly-window-action="windows"
                data-ly-window-minimized={minimized}
                disabled={busy}
                onClick={() => refresh(minimized)}
              >
                {windows ? <RefreshCw size={15} /> : <Monitor size={16} />}
                {restored ? '查看全部窗口' : windows ? '刷新列表' : '查看窗口'}
              </button>
            </div>
            {windows && windows.length > 5 && (
              <label className="search-box">
                <Search size={15} />
                <input
                  type="search"
                  value={filter}
                  placeholder="按应用名或窗口标题查找"
                  aria-label="查找窗口"
                  onChange={(e) => {
                    search(e.target.value)
                    pick('')
                    allow(false)
                  }}
                />
              </label>
            )}
            {visible && (
              <div
                className="ly-window-list"
                role="radiogroup"
                aria-label={minimized ? '已最小化窗口' : '可授权窗口'}
              >
                {visible.map((item) => (
                  <label key={item.id} data-selected={selected === item.id}>
                    <input
                      type="radio"
                      name="ly-window"
                      data-ly-window=""
                      data-ly-window-minimized={!!item.minimized}
                      disabled={busy}
                      checked={selected === item.id}
                      value={item.id}
                      onChange={() => {
                        pick(item.id)
                        allow(false)
                      }}
                    />
                    <span>
                      <b>{item.title}</b>
                      <small>
                        {item.app}
                        {item.minimized ? ' · 已最小化' : ''}
                        {item.placement ? ' · ' + item.placement : ''}
                      </small>
                    </span>
                    {selected === item.id && <Check size={16} />}
                  </label>
                ))}
                {!visible.length && (
                  <p>
                    {filter
                      ? '没有匹配的窗口，请换个关键词。'
                      : minimized
                        ? '当前桌面未找到可还原的普通窗口，请先手动还原再查看可见窗口。'
                        : '未找到可操作的普通窗口。请检查窗口是否已打开、最小化或移到了其他桌面。'}
                  </p>
                )}
              </div>
            )}
            {!restored && (
              <div className="ly-window-switch">
                <button
                  type="button"
                  className="text-btn"
                  data-ly-window-action="windows"
                  data-ly-window-minimized={!minimized}
                  disabled={busy}
                  onClick={() => refresh(!minimized)}
                >
                  {minimized ? '返回可见窗口' : '查看已最小化窗口'}
                </button>
              </div>
            )}
            {name?.minimized && (
              <p role="status">将请求系统在本机显示「{name.title}」。还原后仍需单独授权。</p>
            )}
            {name && !name.minimized && (
              <>
                <ScopePicker
                  level={level}
                  busy={busy}
                  pick={(key) => {
                    allow(false)
                    setLevel(key)
                  }}
                />
                <label className="ly-window-consent" key={name.id + level}>
                  <input
                    type="checkbox"
                    data-ly-window-consent=""
                    checked={consent}
                    onChange={(e) => allow(e.target.checked)}
                  />
                  <span>
                    允许{threadId ? '当前对话' : '下一条新对话'}按「{levels[level]}」申请操作「{name.title}
                    」。此对话会停止设备同步。
                  </span>
                </label>
              </>
            )}
          </>
        )}
        {!recovery && errorCaption(error)}
        <div className="ly-window-limits">
          <b>操作前请核对</b>
          <p>仅支持应用公开的可见控件。请避开登录、支付和含隐私信息的窗口。</p>
          <p>
            发送给模型的控件预览和动作会逐次核对，不抓屏或读取输入框原文。操作时会短暂切换窗口，已完成的动作请在原应用撤销。
          </p>
        </div>
      </div>
    </Modal>
  )
}

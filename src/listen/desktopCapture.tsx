import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { AudioLines, Check, CircleStop, Mic, MicOff, Pause, Play, ShieldCheck } from 'lucide-react'
import { scope, useStoreStatus, useUI } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import {
  recordingLimit,
  recordingRate,
  VoiceClip,
  type RecordingEvent,
  type RecordingStop,
} from '../platform/recording'
import './desktopCapture.css'

type Props = { close: () => void; ready: (file: File) => void }
type Phase = 'idle' | 'starting' | 'live' | 'stopping' | 'paused' | 'limit'
const states: Record<Phase, string> = {
  idle: '尚未录音',
  starting: '正在开启麦克风',
  live: '正在录音',
  stopping: '正在结束本段',
  paused: '已暂停',
  limit: '已录满 45 分钟',
}
const notices: Record<RecordingStop, string> = {
  pause: '麦克风已释放，可继续录音或使用已录内容。',
  background: '窗口离开前台，已自动暂停并释放麦克风。回到前台后可手动继续。',
  limit: '已达到单次录音上限，麦克风已释放。',
  denied: '没有获得本次录音权限。请检查 Windows 麦克风设置，在前台窗口重试。',
  device: '麦克风不可用或已断开。请检查设备连接和占用情况。',
  unsupported: '当前环境不支持本机录音。可关闭后导入已有音频。',
  timeout: '录音启动超时或声音输入中断，已停止采集。',
  error: '本次录音已中断。请检查麦克风后重试。',
  discard: '',
}
const pad = (n: number) => String(n).padStart(2, '0')
const bars = 36
const silent = () => Array<number>(bars).fill(0)

export default function DesktopCapture({ close, ready }: Props) {
  const api = window.lingyuan?.recording
  const [clip] = useState(() => new VoiceClip())
  const [consent, agree] = useState(false)
  const [phase, set] = useState<Phase>('idle')
  const [samples, count] = useState(0)
  const [levels, meter] = useState(silent)
  const [notice, note] = useState('')
  const [error, warn] = useState('')
  const [quiet, flag] = useState(false)
  const latest = useRef({ close, ready })
  latest.current = { close, ready }
  const session = useRef({
    generation: 0,
    active: false,
    closed: false,
    finish: false,
    owner: scope(),
    lastSound: 0,
  })
  const allowed = () => String(useUI.getState().page) === 'listen' && scope() === session.current.owner

  function discard(exit = true) {
    const state = session.current
    if (state.closed) return
    state.closed = true
    state.generation++
    const running = state.active
    state.active = false
    try {
      if (running) api?.stop(true)
    } finally {
      clip.clear()
      if (exit) latest.current.close()
    }
  }

  useLayoutEffect(() => {
    const state = session.current
    state.closed = false
    const leave = () => discard()
    const check = () => {
      if (!allowed()) leave()
    }
    const offPage = useUI.subscribe(check)
    const offOwner = useStoreStatus.subscribe(check)
    const actions = ['pagehide', 'lingyuan:scope-leave', 'lingyuan:sign-out']
    for (const action of actions) window.addEventListener(action, leave, true)
    check()
    return () => {
      offPage()
      offOwner()
      for (const action of actions) window.removeEventListener(action, leave, true)
      discard(false)
    }
  }, [clip])

  function submit() {
    const state = session.current
    if (state.active || state.closed || !clip.samples) return
    if (!allowed()) {
      discard()
      return
    }
    try {
      const file = clip.file()
      latest.current.ready(file)
      state.closed = true
      state.generation++
      clip.clear()
    } catch {
      warn('无法交接录音，已保留录音内容，请重试。')
      set(clip.samples >= recordingLimit ? 'limit' : 'paused')
    }
  }

  function receive(id: number, message: RecordingEvent) {
    const state = session.current
    if (state.closed || state.generation !== id || !state.active) return
    if (!allowed()) {
      discard()
      return
    }
    if (message.kind === 'started') {
      state.lastSound = clip.samples
      set('live')
      return
    }
    if (message.kind === 'chunk') {
      try {
        clip.append(message.pcm)
      } catch {
        state.active = false
        state.generation++
        api?.stop(true)
        set(clip.samples ? 'paused' : 'idle')
        warn('录音数据异常，已停止录音。')
        return
      }
      count(clip.samples)
      if (message.peak > 0.004) state.lastSound = clip.samples
      flag(clip.samples - state.lastSound >= recordingRate * 5)
      meter((old) => [...old.slice(1), message.peak])
      return
    }
    state.active = false
    const reason = message.reason
    if (reason === 'discard') {
      discard()
      return
    }
    const capped = reason === 'limit' || clip.samples >= recordingLimit
    set(capped ? 'limit' : clip.samples ? 'paused' : 'idle')
    flag(false)
    if (reason === 'pause' && !clip.samples) note('录音过短，尚未采集到有效片段。')
    else if (reason === 'pause' || reason === 'background' || reason === 'limit') note(notices[reason])
    else warn(notices[reason] + (clip.samples ? ' 已录部分仍可使用。' : ''))
    if (state.finish && reason === 'pause' && clip.samples) submit()
    state.finish = false
  }

  function start(event: MouseEvent<HTMLButtonElement>) {
    const state = session.current
    if (!event.nativeEvent.isTrusted || !consent || !api || state.active || state.closed || !allowed())
      return
    const generation = ++state.generation
    state.active = true
    state.finish = false
    warn('')
    note('')
    meter(silent())
    flag(false)
    set('starting')
    let accepted = false
    try {
      // Must be synchronous with this trusted activation. The isolated
      // preload independently checks the click, consent and visible dialog.
      accepted = api.begin(recordingLimit - clip.samples, (message) => receive(generation, message))
    } catch {
      api.stop(true)
    }
    if (!accepted) {
      state.active = false
      set(clip.samples ? 'paused' : 'idle')
      agree(false)
      warn('请在前台的录音窗口确认同意，再点录音按钮。')
    }
  }
  function stop(finish: boolean) {
    if (!session.current.active) return
    session.current.finish = finish
    set('stopping')
    api?.stop(false)
  }
  const seconds = Math.floor(samples / recordingRate)
  const status = states[phase]
  const live = phase === 'live'
  const busy = phase === 'starting' || phase === 'stopping'
  const mayStart = !live && !busy && phase !== 'limit'
  return (
    <Modal
      title="本机录音"
      hint="录制麦克风声音，最长 45 分钟。"
      extra="ly-listen-capture"
      close={() => discard()}
      foot={
        <>
          <button type="button" data-ly-mic-cancel="" className="btn" onClick={() => discard()}>
            {samples ? '取消并丢弃' : '取消'}
          </button>
          {live && (
            <button type="button" className="btn" onClick={() => stop(false)}>
              <Pause size={16} />
              暂停
            </button>
          )}
          {mayStart && (
            <button
              type="button"
              data-ly-mic-start=""
              className={'btn ' + (samples ? '' : 'primary')}
              disabled={!consent || !api}
              onClick={start}
            >
              {samples ? <Play size={16} /> : <Mic size={16} />}
              {samples ? '继续录音' : '开始录音'}
            </button>
          )}
          {live || busy ? (
            <button
              type="button"
              className="btn primary"
              data-ly-mic-stop=""
              disabled={busy}
              onClick={() => stop(true)}
            >
              {busy ? <Spinner /> : <CircleStop size={16} />}
              {busy ? (phase === 'starting' ? '正在开启' : '正在停止') : '停止并使用'}
            </button>
          ) : (
            samples > 0 && (
              <button type="button" className="btn primary" onClick={submit} disabled={!consent}>
                <Check size={16} />
                使用录音
              </button>
            )
          )}
        </>
      }
    >
      <section data-phase={phase} className="ly-mic-panel">
        <div className="ly-mic-top">
          <strong role="status">
            {live ? <i aria-hidden="true" /> : busy ? <AudioLines size={15} /> : <MicOff size={15} />}
            {status}
          </strong>
          <small>16 kHz · 单声道 WAV</small>
        </div>
        <div className="ly-mic-time" aria-label="已录时长">
          {pad(Math.floor(seconds / 60))}:{pad(seconds % 60)}
          <span>.{Math.floor(samples / (recordingRate / 10)) % 10}</span>
        </div>
        <div
          className="ly-mic-level"
          role="meter"
          aria-label="麦克风音量"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={live ? Math.round(levels.at(-1)! * 100) : 0}
        >
          {levels.map((v, i) => (
            <i key={i} style={{ height: Math.max(6, Math.sqrt(v) * 100) + '%' }} />
          ))}
        </div>
        <div className="ly-mic-track">
          <span style={{ width: (samples / recordingLimit) * 100 + '%' }} />
        </div>
        <small>
          {samples
            ? '已录部分仅在本窗口暂存。关闭将丢弃录音。'
            : '勾选并点击开始后，才会申请本次麦克风权限。'}
        </small>
      </section>
      <label className="ly-mic-confirm">
        <input
          type="checkbox"
          data-ly-mic-consent=""
          checked={consent}
          disabled={!api || busy || live}
          onChange={(event) => {
            if (event.nativeEvent.isTrusted) agree(event.target.checked)
          }}
        />
        <span>我已告知所有参与者，并取得录音同意。</span>
      </label>
      <div className="ly-mic-info">
        <ShieldCheck size={17} />
        <span>离开窗口、最小化或锁屏会自动暂停，需手动继续。切换页面或账号会停止并丢弃录音。</span>
      </div>
      {quiet && live && (
        <p role="status" className="ly-mic-warning">
          连续 5 秒音量很低，请检查麦克风。
        </p>
      )}
      {notice && (
        <p role="status" className="ly-mic-note">
          {notice}
        </p>
      )}
      {(!api || error) && (
        <p role="alert" className="ly-mic-fault">
          {!api ? notices.unsupported : error}
        </p>
      )}
    </Modal>
  )
}

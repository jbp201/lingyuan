import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AudioLines, Mic } from 'lucide-react'
import { useStoreStatus } from '../../core/app'
import { isAndroid, platform } from '../../platform'
import { IconButton, Modal } from '../../ui/primitives'
import { dictate, type InputArea, type Step, type VoiceMethod } from './run'
import './voice.css'

function saved(key: string): VoiceMethod {
  try {
    if (localStorage.getItem(key) === 'offline') return 'offline'
  } catch {
    /* input remains usable without persistent preferences */
  }
  return 'system'
}

export function useDictation(area: InputArea, disabled: boolean, close: () => void) {
  const owner = useStoreStatus((s) => s.scope)
  const key = 'ly.offline-voice.' + owner
  const initial = useMemo(() => (isAndroid ? saved(key) : 'system'), [key])
  const [last, remember] = useState<{ owner: string; method: VoiceMethod }>()
  const [step, display] = useState<Step>()
  const [busy, block] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  useLayoutEffect(
    () => () => {
      const old = active.current
      active.current = undefined
      old?.abort()
    },
    [],
  )
  if (!isAndroid || !platform.dictate) return {}

  const method = last?.owner === owner ? last.method : initial
  const local = method === 'offline'
  const start = async (choice: VoiceMethod) => {
    if (disabled || active.current || useStoreStatus.getState().scope !== owner) return
    close()
    const ctrl = new AbortController()
    active.current = ctrl
    block(true)
    const finish = () => {
      if (active.current !== ctrl) return
      active.current = undefined
      display(undefined)
      block(false)
    }
    ctrl.signal.addEventListener('abort', finish, { once: true })
    try {
      const inserted = await dictate(area, choice, ctrl, (s) => {
        if (active.current === ctrl) display(s)
      })
      if (
        !inserted ||
        ctrl.signal.aborted ||
        active.current !== ctrl ||
        useStoreStatus.getState().scope !== owner
      )
        return
      remember({ owner, method: choice })
      try {
        if (choice === 'offline') localStorage.setItem(key, 'offline')
        else localStorage.removeItem(key)
      } catch {
        /* session only */
      }
    } finally {
      ctrl.signal.removeEventListener('abort', finish)
      finish()
    }
  }
  const cancel = () => active.current?.abort()
  return {
    button: (
      <>
        <IconButton
          icon={Mic}
          label={local ? '离线口述' : '语音输入'}
          size={16}
          disabled={disabled || busy}
          extra={local ? 'ly-offline-mic' : ''}
          onClick={() => void start(method)}
        />
        {step &&
          createPortal(
            <Modal
              title="离线口述"
              close={cancel}
              small
              extra="ly-voice-progress"
              foot={
                <button type="button" className="btn" onClick={cancel}>
                  取消转写
                </button>
              }
            >
              <div className="ly-voice-state">
                <strong role="status">{step.label}</strong>
                <span aria-hidden="true">{step.percent}%</span>
              </div>
              <progress max={100} value={step.percent} aria-label="离线转写进度" />
              <p>只在本机转写。取消会丢弃本次口述，原草稿不变。</p>
            </Modal>,
            document.body,
          )}
      </>
    ),
    alternative: (
      <button
        type="button"
        className="ly-voice-choice"
        disabled={disabled || busy}
        onClick={() => void start(local ? 'system' : 'offline')}
      >
        <AudioLines size={17} />
        <span>
          {local ? '系统语音输入' : '离线口述'}
          <small>{local ? '系统服务可能联网' : '本机识别普通话'} · 下次点麦克风直接用</small>
        </span>
      </button>
    ),
  }
}

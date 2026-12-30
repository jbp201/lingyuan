import { useLayoutEffect, useRef } from 'react'
import { Pause, Play, Square, Volume2 } from 'lucide-react'
import { isAndroid } from '../../platform'
import { Row } from '../../ui/primitives'
import { replyBody } from './text'
import { beginReading, changeRate, stopReading, toggleReading, useReading } from './player'
import './reader.css'

export function ReadAloudAction({
  thread,
  entry,
  close,
}: {
  thread: string
  entry: string
  close: () => void
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const thisAnswer = useReading((s) => s.value?.entry === entry && s.value?.thread === thread)
  if (!isAndroid) return null
  return (
    <div ref={anchor}>
      <Row
        icon={thisAnswer ? Square : Volume2}
        accent="green"
        title={thisAnswer ? '停止朗读' : '朗读'}
        note={thisAnswer ? undefined : '系统离线中文语音 · 仅读正文'}
        onClick={() => {
          const node = anchor.current
          if (thisAnswer) stopReading(thread)
          else if (node) beginReading(thread, entry, replyBody(node, entry))
          close()
        }}
      />
    </div>
  )
}

export function ReadAloudBar({ thread }: { thread: string }) {
  const state = useReading((s) => s.value)
  useLayoutEffect(() => () => stopReading(thread), [thread])
  if (!isAndroid || !state || state.thread !== thread) return null
  const paused = state.phase === 'paused',
    moving = state.phase === 'pausing'
  const Icon = paused ? Play : Pause
  return (
    <div role="group" aria-label="回复朗读" className="ly-read-aloud">
      <button
        type="button"
        className="ly-read-toggle"
        aria-label={paused ? '继续朗读' : '暂停朗读'}
        disabled={moving}
        onClick={toggleReading}
      >
        <Icon size={17} fill="currentColor" />
      </button>
      <span className="ly-read-caption">{paused ? '已暂停' : '朗读'}</span>
      <small aria-label={'第 ' + (state.index + 1) + ' 段，共 ' + state.count + ' 段'}>
        {state.index + 1} / {state.count}
      </small>
      <button
        type="button"
        className="ly-read-rate"
        aria-label={'切换语速，当前 ' + state.speed + ' 倍'}
        disabled={moving}
        onClick={changeRate}
      >
        {state.speed}×
      </button>
      <button type="button" aria-label="停止朗读" onClick={() => stopReading(thread)}>
        <Square size={15} fill="currentColor" />
      </button>
    </div>
  )
}

import { useEffect, useRef, useState, type RefObject } from 'react'
import { AudioLines, FastForward, Headphones, Pause, Play, Repeat, Rewind, Save } from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import { duration } from './edit'
import { keepAudio, report, useSession } from './session'
import type { Cue } from './exports/model'

// pause(), seek() and releasing the current file can interrupt the pending
// playback promise. A genuine decoder error still reaches the audio error event.
export function playRecording(node: HTMLAudioElement) {
  const source = node.src
  void node.play().catch((error: unknown) => {
    if (node.src !== source || !node.isConnected) return
    if (error instanceof DOMException && error.name === 'AbortError') return
    report('当前设备无法播放这份录音。请检查文件或换用 WAV 音轨。')
  })
}

type Props = {
  audio: RefObject<HTMLAudioElement | null>
  position: number
  move: (at: number) => void
  loaded: (n: number) => void
  choose: () => void
  focus?: Cue
  clip?: Cue
  clearClip: () => void
  loop: boolean
  repeat: () => void
  total: number
}
export default function Transport({
  audio,
  position,
  move,
  loaded,
  choose,
  focus,
  clip,
  clearClip,
  loop,
  repeat,
  total,
}: Props) {
  const file = useSession((s) => s.audio),
    record = useSession((s) => s.record)
  const captured = useSession((s) => s.unsavedAudio)
  const [playing, set] = useState(false)
  const [speed, pace] = useState(1)
  const [error, fault] = useState(false)
  const [saving, save] = useState(false)
  const markers = useRef<HTMLCanvasElement>(null)
  const known = record?.duration || total
  const end = total || known
  const { start: from, end: until } = (loop && focus ? focus : clip) ?? {}
  const limited = from !== undefined && until !== undefined && from < until
  useEffect(() => {
    const node = audio.current
    if (!node || !playing || !limited || !total) return
    const finish = Math.min(until, total)
    let timer: ReturnType<typeof setTimeout>
    const enforce = () => {
      if (node.paused) return
      const left = finish - node.currentTime * 1000
      if (left <= 5) {
        if (loop && finish - from >= 300) {
          node.currentTime = from / 1000
          move(from)
        } else {
          node.pause()
          node.currentTime = finish / 1000
          move(finish)
          clearClip()
          return
        }
      }
      timer = setTimeout(enforce, Math.max(16, Math.min(160, left / node.playbackRate - 6)))
    }
    timer = setTimeout(enforce, 10)
    return () => clearTimeout(timer)
  }, [until, from, playing, speed, total, loop, limited, audio])
  useEffect(() => {
    const node = audio.current
    if (!node) return
    set(false)
    fault(false)
    move(0)
    loaded(0)
    if (!file) return
    const url = URL.createObjectURL(file)
    node.src = url
    node.load()
    return () => {
      node.pause()
      node.removeAttribute('src')
      node.load()
      URL.revokeObjectURL(url)
    }
  }, [file, audio])
  useEffect(() => {
    const canvas = markers.current
    if (!canvas || !end) return
    const draw = () => {
      const scale = Math.min(devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, canvas.clientWidth * scale)
      canvas.height = Math.max(1, canvas.clientHeight * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const accent = getComputedStyle(canvas).color
      const y = Math.floor(canvas.height / 2)
      const time = (t: number) => Math.round((canvas.width * t) / end)
      ctx.fillStyle = accent
      ctx.globalAlpha = 0.23
      ctx.fillRect(0, y - 1, canvas.width, 2)
      for (let i = 0; i < canvas.width; i += Math.max(2, Math.floor(canvas.width / 50))) {
        const tall = i % 5 === 0 ? 4 : 2
        ctx.fillRect(i, y - tall, 1, tall * 2)
      }
      for (const cue of record?.cues || []) {
        ctx.globalAlpha = cue.id === focus?.id ? 1 : cue.pinned ? 0.88 : 0.43
        const h = Math.floor(canvas.height * (cue.id === focus?.id ? 0.9 : cue.pinned ? 0.7 : 0.4))
        ctx.fillRect(time(cue.start), y - h / 2, Math.max(1, time(cue.end) - time(cue.start) - 1), h)
      }
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [record, focus?.id, end])
  const jump = (ms: number) => {
    const node = audio.current
    if (!node || !total) return
    clearClip()
    node.currentTime = Math.max(0, Math.min(total, ms)) / 1000
    move(Math.round(node.currentTime * 1000))
  }
  const play = () => {
    const node = audio.current
    if (!node) return
    if (!node.paused) {
      node.pause()
      return
    }
    if (focus && loop && (position < focus.start || position >= focus.end)) jump(focus.start)
    node.playbackRate = speed
    playRecording(node)
  }
  const persist = async () => {
    save(true)
    try {
      await keepAudio()
    } catch (reason) {
      report(reason)
    } finally {
      save(false)
    }
  }
  return (
    <div className="lya-transport">
      <audio
        preload="metadata"
        ref={audio}
        onLoadedMetadata={(e) => {
          const node = e.currentTarget
          node.playbackRate = speed
          if (Number.isFinite(node.duration)) loaded(Math.round(node.duration * 1000))
        }}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) loaded(Math.round(e.currentTarget.duration * 1000))
        }}
        onPlay={() => set(true)}
        onPause={() => set(false)}
        onError={(e) => {
          if (e.currentTarget.hasAttribute('src')) fault(true)
        }}
        onTimeUpdate={(e) => move(Math.round(e.currentTarget.currentTime * 1000))}
        onEnded={(e) => {
          if (loop && focus && focus.end - focus.start >= 300 && total - focus.start >= 300) {
            e.currentTarget.currentTime = focus.start / 1000
            playRecording(e.currentTarget)
          } else clearClip()
        }}
      />
      {file ? (
        <div className="lya-deck">
          <div className="lya-clock">
            <IconButton
              label="后退 5 秒"
              disabled={!total}
              icon={Rewind}
              size={16}
              onClick={() => jump(position - 5000)}
            />
            <button
              className="lya-play"
              disabled={error || !total}
              aria-label={playing ? '暂停回听' : '播放录音'}
              onClick={play}
            >
              {playing ? <Pause size={17} /> : <Play size={17} fill="currentColor" />}
            </button>
            <IconButton
              label="前进 5 秒"
              disabled={!total}
              icon={FastForward}
              size={16}
              onClick={() => jump(position + 5000)}
            />
          </div>
          <time>
            {duration(position)} <span>/ {duration(end)}</span>
          </time>
          <div className="lya-track">
            <canvas aria-hidden ref={markers} />
            <input
              type="range"
              min={0}
              step={10}
              max={Math.max(end, 1)}
              value={Math.min(end, position)}
              disabled={!total}
              onChange={(e) => jump(Number(e.target.value))}
              aria-label="回听位置"
              aria-valuetext={duration(position)}
            />
          </div>
          <div className="lya-speed">
            <select
              aria-label="播放速度"
              value={speed}
              onChange={(e) => {
                const rate = Number(e.target.value)
                if (audio.current) audio.current.playbackRate = rate
                pace(rate)
              }}
            >
              {[0.65, 0.8, 1, 1.25, 1.5, 1.75, 2].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
            {focus && (
              <IconButton
                label={loop ? '停止循环' : '循环当前段'}
                icon={Repeat}
                size={16}
                active={loop}
                onClick={repeat}
                disabled={focus.end - focus.start < 300 || !total}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="lya-relink">
          <Headphones size={19} />
          <span>仅文字稿{record?.mediaName ? ' · ' + record.mediaName : ''}</span>
          <button className="text-btn" onClick={choose}>
            关联录音
          </button>
        </div>
      )}
      {error && <p className="lya-notice">此文件暂时无法回听。可以尝试从兼容的音轨转写或换用 WAV。</p>}
      {file && !!total && !!record?.duration && Math.abs(record.duration - total) > 1500 && (
        <p className="lya-notice">录音与文字稿的时长有差异，请确认原文件和时间位置。</p>
      )}
      {captured && (
        <div className="lya-unsaved">
          <AudioLines size={17} />
          <span>新录音仅在当前会话中。退出或切换账号前建议先保存原音频。</span>
          <button className="btn sm" disabled={saving} onClick={() => void persist()}>
            {saving ? <Spinner /> : <Save size={15} />}保存录音
          </button>
        </div>
      )}
    </div>
  )
}

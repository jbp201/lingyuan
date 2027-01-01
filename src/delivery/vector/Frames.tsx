import { useLayoutEffect, useRef, useState } from 'react'
import { blank, createPlayer, setPlayback, type Motion } from './player'
import { trace, variation, type Trace } from './trace'
import { points, stamp, type Range } from './time'

export type Measurement = { key: string; changed?: number }
export function Frames({
  root,
  range,
  select,
  report,
  token,
}: {
  root: SVGSVGElement
  range: Range
  select: (n: number) => void
  report: (result: Measurement) => void
  token: string
}) {
  const times = points(range)
  const readings = useRef(new Map<number, Trace | undefined>())
  const live = useRef(true)
  const [issues, fail] = useState<number[]>([])
  useLayoutEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  function ready(index: number, frame: HTMLIFrameElement) {
    function finish(result?: Trace) {
      if (!live.current || !frame.isConnected) return
      readings.current.set(index, result)
      if (readings.current.size === times.length)
        report({ key: token, changed: variation(times.map((_, i) => readings.current.get(i))) })
    }
    function unavailable() {
      if (live.current) fail((before) => (before.includes(index) ? before : [...before, index]))
      finish()
    }
    try {
      const motion = createPlayer(frame, root)
      if (!motion) return unavailable()
      setPlayback(motion, false, times[index])
      requestAnimationFrame(() => {
        if (!live.current || !frame.isConnected) return
        try {
          setPlayback(motion, false, times[index])
          finish(trace(motion))
        } catch {
          unavailable()
        }
      })
    } catch {
      unavailable()
    }
  }
  return (
    <div className="ly-vfx-points" aria-label="隔离取样画面">
      {times.map((time, i) => (
        <div key={i}>
          <iframe
            title={'取样画面 ' + (i + 1)}
            sandbox="allow-same-origin"
            referrerPolicy="no-referrer"
            tabIndex={-1}
            aria-hidden="true"
            srcDoc={blank}
            onLoad={(event) => ready(i, event.currentTarget)}
          />

          <button type="button" onClick={() => select(time)} aria-label={'暂停到 ' + stamp(time) + ' 秒'}>
            <span>{issues.includes(i) ? '无法取样' : stamp(time) + ' 秒'}</span>
          </button>
        </div>
      ))}
    </div>
  )
}

// Inspect normal playback separately. Seeking a valid timeline is not
// evidence that the screen changes during ordinary play.
export function Live({ motion, playing, token }: { motion: Motion; playing: boolean; token: string }) {
  const [measured, set] = useState<Measurement>()
  useLayoutEffect(() => {
    if (!playing) return
    let times: number[] = []
    const stop = () => {
      times.forEach((time) => clearTimeout(time))
      times = []
    }
    // A background WebView may suspend its timers. Never combine samples
    // from two visibility periods or leave a resumed player waiting forever.
    function measure() {
      stop()
      if (document.hidden) return
      set(undefined)
      const readings: Array<Trace | undefined> = []
      times = [50, 287, 763].map((delay, i) =>
        window.setTimeout(() => {
          if (document.hidden || !motion.root.isConnected) return
          readings.push(trace(motion))
          if (i === 2) set({ key: token, changed: variation(readings) })
        }, delay),
      )
    }
    measure()
    document.addEventListener('visibilitychange', measure)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', measure)
    }
  }, [motion, playing, token])
  if (!playing) return <small>当前已暂停，点播放可核对实际运行时的变化。</small>
  return (
    <small role="status" className="ly-vfx-live">
      {!measured || measured.key !== token
        ? '正在对照播放中的画面…'
        : measured.changed === undefined
          ? '没有足够的图形数据来核对播放状态。'
          : measured.changed
            ? '播放中已测到图形变化。'
            : '短时播放未测到变化，可检查开始时间或换一段。'}
    </small>
  )
}

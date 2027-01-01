import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
  type CSSProperties,
} from 'react'
import { Pause, Play, RotateCcw, ZoomIn, ZoomOut, ChevronLeft, ChevronRight, ScanLine } from 'lucide-react'
import type { Source } from './files'
import { titleOf } from './files'
import { scope, toast, warn } from '../core/app'
import { checkVector } from './vector-check'
import './vector-preview.css'

import { blank, controllable, createPlayer, pictureRatio, setPlayback, type Motion } from './vector/player'
import { interval, limit, type Range } from './vector/time'
import type { Spot } from './vector/audit'
const Panel = lazy(() => import('./vector/Panel'))
export type VectorState = {
  time?: number
  open?: boolean
  range?: Range
  running?: boolean
  loop?: boolean
  revision?: Source
}
type Props = {
  file: Source
  source: (spot?: Spot) => void
  revise?: (message: string) => void
  memory?: VectorState
}

export default function VectorPreview(props: Props) {
  const { path, text } = props.file
  // A revision can replace a drawing under the same name. Do not use the XML as a React key.
  const key = useMemo(() => crypto.randomUUID(), [path, text, props.memory])
  return <Player key={key} {...props} />
}

function Player({ file, source, revise, memory: target }: Props) {
  const [memory] = useState(() => {
    const previous = target?.revision
    if (previous && (previous.path !== file.path || previous.text !== file.text)) return
    // Snapshot before the outgoing player writes to the shared holder during unmount.
    return target && { ...target }
  })
  const check = useMemo(() => checkVector(file.text), [file.text])
  const supports = useMemo(() => check.animated && controllable(check.root), [check])
  const [url, setUrl] = useState('')
  const [broken, fail] = useState(false)
  const [wide, enlarge] = useState(false)
  const [ready, loaded] = useState(false)
  const [save, saving] = useState(false)
  const [running, run] = useState(
    () => memory?.running ?? !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [at, position] = useState(memory?.time ?? 0)
  const [end, duration] = useState(10)
  const view = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = view.current
    if (!panel) return
    panel.scrollLeft = wide ? (panel.scrollWidth - panel.clientWidth) / 2 : 0
    panel.scrollTop = wide ? (panel.scrollHeight - panel.clientHeight) / 2 : 0
  }, [wide])
  const player = useRef<Motion | null>(null)
  useEffect(() => {
    const href = URL.createObjectURL(new Blob([check.text], { type: 'image/svg+xml' }))
    setUrl(href)
    return () => URL.revokeObjectURL(href)
  }, [check.text])
  const [opened, toggle] = useState(!!memory?.open)
  const [range, select] = useState<Range>(memory?.range ?? { start: 0, end: 4 })
  const [loop, repeat] = useState(!!memory?.loop)
  const [problem, trouble] = useState('')
  const snapshot = useRef({ opened, running, range, loop, at })
  snapshot.current = { opened, running, range, loop, at }
  useLayoutEffect(
    () => () => {
      if (!target || !player.current) return
      const state = snapshot.current
      target.revision = { path: file.path, text: file.text }
      target.time = state.at
      if (state.running && player.current.root.isConnected) {
        try {
          const live = player.current.root.getCurrentTime()
          if (live > 0) target.time = live
        } catch {
          /* removed frame */
        }
      }
      target.open = state.opened
      target.running = state.running
      target.range = state.range
      target.loop = state.loop
    },
    [target, file.path, file.text],
  )
  function load(frame: HTMLIFrameElement) {
    if (!check.root || !supports) return
    try {
      const active = createPlayer(frame, check.root)
      if (!active) return
      player.current = active
      // In a fresh SVG document getCurrentTime() can still be zero until
      // the first paint. Keep the requested position, especially while paused.
      setPlayback(active, running, at)
      const hint = interval(active.root)
      if (!memory?.range) select({ ...hint, end: Math.min(hint.end, hint.start + 4) })
      duration(Math.max(0.01, hint.end, at, memory?.range?.end ?? 0))
      loaded(true)
    } catch {
      player.current = null
      frame.contentDocument?.body?.replaceChildren()
      loaded(false)
    }
  }
  function move(play: boolean, seek?: number) {
    if (!player.current) return
    try {
      const value = setPlayback(player.current, play, seek === undefined ? undefined : Math.max(0, seek))
      position(value)
      duration((previous) => Math.max(previous, value))
      run(play)
    } catch {
      trouble('此文件暂时无法控制时间，请重新预览。')
      run(false)
    }
  }
  useEffect(() => {
    if (!ready || !running || (!loop && !opened) || !player.current) return
    const active = player.current
    let id = 0,
      last = 0
    function tick(now: number) {
      if (!document.hidden && active.root.isConnected) {
        let n = active.root.getCurrentTime()
        if (loop && (n >= range.end || n < range.start - 0.001)) {
          n = setPlayback(active, true, range.start)
        }
        if (now - last > 110) {
          position(n)
          duration((previous) => (n > previous ? Math.ceil(n + 1) : previous))
          last = now
        }
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [opened, loop, range, running, ready])
  function change(next: Range, play: boolean) {
    select(next)
    repeat(play)
    duration((previous) => Math.max(previous, next.end))
    if (play) move(true, next.start)
  }
  function jump(time: number) {
    repeat(false)
    move(false, Math.min(time, Math.max(end, limit)))
  }
  async function saveRepair() {
    if (save) return
    const owner = scope()
    saving(true)
    try {
      const { saveToFolder } = await import('../folders/delivery')
      if (owner !== scope()) return
      const name = titleOf(file.path).replace(/\.svg$/iu, '-修复.svg')
      const entry = await saveToFolder(
        undefined,
        name,
        'image/svg+xml',
        new TextEncoder().encode(check.text),
      )
      if (entry && scope() === owner) toast('已保存 ' + entry.name)
    } catch (e) {
      if (scope() === owner) warn(e)
    } finally {
      saving(false)
    }
  }
  if ((broken || check.error) && !ready)
    return (
      <div className="ly-vector-error" role="status">
        <strong>暂时无法显示 SVG</strong>
        <p>{check.error || '请检查文件是否完整，以及画布尺寸是否正确。'}</p>
        <button type="button" className="text-btn" onClick={() => source()}>
          检查源码
        </button>
      </div>
    )
  return (
    <div
      className="ly-vector"
      data-zoom={wide}
      data-inspect={opened}
      style={{ '--ly-ratio': pictureRatio(check.root) } as CSSProperties}
    >
      <div className="ly-vector-view" ref={view}>
        <div>
          {url && !ready && <img src={url} alt="SVG 效果预览" onError={() => fail(true)} />}
          {supports && (
            <iframe
              title="SVG 动画预览"
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              tabIndex={-1}
              aria-hidden={!ready}
              data-ready={ready}
              srcDoc={blank}
              onLoad={(e) => load(e.currentTarget)}
            />
          )}
        </div>
      </div>
      <div className="ly-vector-bar" role="group" aria-label="SVG 预览控制">
        {ready && (
          <>
            <button type="button" onClick={() => move(!running)}>
              {running ? <Pause size={15} /> : <Play size={15} />} {running ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              aria-label="从头播放"
              title="从头播放"
              onClick={() => {
                repeat(false)
                move(true, 0)
              }}
            >
              <RotateCcw size={16} />
            </button>
          </>
        )}
        {check.root && (
          <button
            type="button"
            className="ly-vector-check"
            aria-expanded={opened}
            onClick={() => {
              if (opened) repeat(false)
              toggle(!opened)
            }}
          >
            <ScanLine size={15} />
            检查
          </button>
        )}
        <button type="button" className="ly-vector-zoom" onClick={() => enlarge(!wide)}>
          {wide ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
          {wide ? '适应窗口' : '放大两倍'}
        </button>
      </div>
      {ready && (!running || opened) && (
        <div className="ly-vector-seek">
          <button
            type="button"
            aria-label="后退 1/30 秒"
            title="后退 1/30 秒"
            onClick={() => jump(Math.max(0, at - 1 / 30))}
            disabled={at <= 0}
          >
            <ChevronLeft size={15} />
          </button>
          <input
            aria-label="画面时间，秒"
            type="range"
            min="0"
            max={end}
            step="0.001"
            value={at}
            onChange={(e) => jump(e.currentTarget.valueAsNumber)}
          />
          <button
            type="button"
            aria-label="前进 1/30 秒"
            title="前进 1/30 秒"
            onClick={() => jump(at + 1 / 30)}
          >
            <ChevronRight size={15} />
          </button>
          <output>{at.toFixed(3)} 秒</output>
        </div>
      )}
      {opened && check.root && (
        <Suspense fallback={<span className="ly-vector-note">准备核对…</span>}>
          <Panel
            root={check.root}
            text={file.text}
            motion={(ready && player.current) || undefined}
            animated={check.animated}
            playing={running}
            loop={loop}
            range={range}
            change={change}
            jump={jump}
            source={source}
            revise={revise}
          />
        </Suspense>
      )}
      {problem && (
        <div role="alert" className="ly-vector-note">
          {problem}
        </div>
      )}
      {!!check.fixes.length && (
        <div className="ly-vector-note">
          <span>预览已{check.fixes.join('、')}，原文件不变。</span>
          <button type="button" disabled={save} className="text-btn" onClick={saveRepair}>
            另存修复版
          </button>
        </div>
      )}
    </div>
  )
}

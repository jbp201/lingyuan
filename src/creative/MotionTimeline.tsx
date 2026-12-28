import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from 'react'
import {
  Clapperboard,
  Diamond,
  DiamondMinus,
  DiamondPlus,
  Download,
  Folder,
  Pause,
  Play,
  Plus,
  Repeat2,
  Settings2,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { SceneEditor } from './editor'
import type { Stage } from './stage'
import { branchFlag, type Part } from './scene'
import { FPS, keyCount, secondText, type MotionTrack } from './motion'
import type { MotionSession } from './motion-session'
import { ClipSettings } from './MotionProperties'

type Props = {
  editor: SceneEditor
  session: MotionSession
  stage: RefObject<Stage | null>
  close: () => void
  exportClip: () => void
  addPart: () => void
  pose: () => void
}
type TrackProps = Pick<Props, 'editor' | 'session' | 'pose'>
const percent = (n: number, total: number) => (100 * n) / total + '%'

/** Only the playhead and the existing render graph update on a tick, never the project or inspector. */
function useClock(s: MotionSession, stage: Props['stage']) {
  const { playing, clip, frame, speed, live } = s
  const [time, display] = useState(frame)
  useEffect(() => {
    if (!playing || !clip) return
    const start = performance.now()
    let raf = 0
    let lastPaint = 0
    display(frame)
    live.current = frame
    const tick = (now: number) => {
      if (document.hidden) {
        s.pause()
        return
      }
      const next = frame + Math.floor((Math.max(0, now - start) * FPS * speed) / 1000)
      if (!clip.loop && next >= clip.frames) {
        s.seek(clip.frames)
        return
      }
      const at = next % clip.frames
      if (at !== live.current && (!stage.current?.software || now - lastPaint >= 64)) {
        live.current = at
        lastPaint = now
        stage.current?.pose(clip, at, true)
        display(at)
      }
      raf = requestAnimationFrame(tick)
    }
    const hide = () => {
      if (document.hidden) s.pause()
    }
    document.addEventListener('visibilitychange', hide)
    raf = requestAnimationFrame(tick)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      cancelAnimationFrame(raf)
    }
  }, [clip, frame, playing, speed, stage, live])
  return playing ? time : frame
}

function FrameNumber({ at, session: s }: { at: number; session: MotionSession }) {
  const [draft, change] = useState<string>()
  const end = s.clip!.frames
  return (
    <label className="lyg-motion-time">
      <input
        aria-label="当前帧"
        title="输入帧号定位"
        inputMode="numeric"
        type="number"
        min={0}
        max={end}
        step={1}
        value={draft ?? at}
        disabled={s.playing}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => change(e.target.value)}
        onBlur={(e) => {
          const value = e.target.value
          if (value.trim() && Number.isFinite(Number(value))) s.seek(Number(value))
          change(undefined)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            change(undefined)
            s.seek(at + (event.key === 'ArrowUp' ? 1 : -1))
          }
        }}
      />
      <span>/ {end}</span>
    </label>
  )
}

type Drag = { pointer: number; source?: number; startX: number; target: number }
function Lane({ editor, session: s, pose, item, track }: TrackProps & { item: Part; track?: MotionTrack }) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [ghost, move] = useState<number>()
  const duration = s.clip!.frames
  const keys = track?.keys ?? []
  const active = editor.active === item
  const hidden = branchFlag(item, editor.scene.parts, 'hidden')
  const locked = branchFlag(item, editor.scene.parts, 'locked')
  const name = item.name || '未命名图层'
  const Icon = item.kind === 'group' ? Folder : Diamond
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  function locate(n: number) {
    editor.select(item.id)
    s.seek(n)
  }
  function target(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)))
    return { at: Math.round(t * duration), width: rect.width, x: e.clientX - rect.left }
  }
  function endMove() {
    drag.current = null
    move(undefined)
  }
  return (
    <div
      className="lyg-lane"
      data-active={active}
      data-hidden={hidden}
      ref={ref}
      data-motion-part={item.id}
    >
      <button
        className="lyg-track-name"
        title={name}
        onClick={() => {
          s.pause()
          editor.select(item.id)
          pose()
        }}
      >
        <Icon size={14} />
        <span>{name}</span>
        <small>{keys.length}</small>
      </button>
      <button
        className="lyg-mobile-pose"
        onClick={() => {
          s.pause()
          pose()
        }}
      >
        <SlidersHorizontal size={14} />
        编辑姿态
      </button>
      <div
        className="lyg-track-bed"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return
          const { at, width, x } = target(e)
          let hit: number | undefined
          let nearest = e.pointerType === 'touch' ? 11 : 8
          for (const key of keys) {
            const distance = Math.abs((key.frame * width) / duration - x)
            if (distance <= nearest) {
              hit = key.frame
              nearest = distance
            }
          }
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = {
            pointer: e.pointerId,
            source: hidden || locked ? undefined : hit,
            startX: e.clientX,
            target: hit ?? at,
          }
          locate(hit ?? at)
        }}
        onPointerMove={(e) => {
          const data = drag.current
          if (!data || data.pointer !== e.pointerId) return
          if (Math.abs(e.clientX - data.startX) < 4 && ghost === undefined && data.source != null) return
          const point = target(e)
          const at =
            data.source == null
              ? point.at
              : Math.max(
                  0,
                  Math.min(
                    duration,
                    data.source +
                      Math.round(((e.clientX - data.startX) * duration) / Math.max(1, point.width)),
                  ),
                )
          if (at === data.target) return
          data.target = at
          if (data.source != null) move(at)
          else s.seek(at)
        }}
        onPointerUp={(e) => {
          const data = drag.current
          if (!data || data.pointer !== e.pointerId) return
          if (data.source != null && data.source !== data.target)
            s.retime(item.id, data.source, data.target)
          endMove()
        }}
        onPointerCancel={endMove}
        onLostPointerCapture={endMove}
      >
        <i className="lyg-time-stick" />
        {keys.map((key) => (
          <button
            key={key.frame}
            data-motion-key={key.frame}
            className="lyg-key-point"
            aria-label={name + ' · 第 ' + key.frame + ' 帧'}
            aria-pressed={active && !s.playing && key === s.key}
            title={name + ' · 第 ' + key.frame + ' 帧 · ' + secondText(key.frame)}
            style={{ left: percent(key.frame, duration) }}
            tabIndex={active && key === s.key ? 0 : -1}
            onClick={(e) => {
              if (!e.detail) locate(key.frame)
            }}
          />
        ))}
        {ghost != null && (
          <span className="lyg-motion-ghost" style={{ left: percent(ghost, duration) }}>
            {ghost}
          </span>
        )}
      </div>
    </div>
  )
}

const Lanes = memo(function Lanes({
  editor,
  session: s,
  pose,
  compact,
}: TrackProps & { compact: boolean }) {
  const active = editor.active
  if (compact)
    return (
      <div className="lyg-motion-lanes">
        {active ? (
          <Lane key={active.id} editor={editor} pose={pose} session={s} item={active} track={s.track} />
        ) : (
          <p>先选择一个动画图层。</p>
        )}
      </div>
    )
  const parts = editor.scene.parts
  const byId = new Map(parts.map((node) => [node.id, node]))
  const tracks = s.clip!.tracks
  return (
    <div className="lyg-motion-lanes">
      {active && !s.track && <Lane key={active.id} editor={editor} pose={pose} session={s} item={active} />}
      {tracks.map((track) => {
        const item = byId.get(track.part)
        return item ? (
          <Lane key={item.id} editor={editor} pose={pose} session={s} item={item} track={track} />
        ) : null
      })}
      {!tracks.length && !active && <p>从图层中选择部件或分组。</p>}
    </div>
  )
})

const TargetPicker = memo(function TargetPicker({
  editor,
  session: s,
}: Pick<TrackProps, 'editor' | 'session'>) {
  const { parts } = editor.scene
  const rows = useMemo(() => {
    const tracked = new Set(s.clip!.tracks.map((t) => t.part))
    const groups = new Map(parts.filter((p) => p.kind === 'group').map((p) => [p.id, p.name]))
    const options = (sources: Part[]) =>
      sources.map((item) => (
        <option value={item.id} key={item.id}>
          {item.name || '未命名'}
          {item.parent ? ' · ' + groups.get(item.parent) : ''}
        </option>
      ))
    return (
      <>
        {!!tracked.size && (
          <optgroup label="已有轨道">{options(parts.filter((p) => tracked.has(p.id)))}</optgroup>
        )}
        {tracked.size < parts.length && (
          <optgroup label="其他图层">{options(parts.filter((p) => !tracked.has(p.id)))}</optgroup>
        )}
      </>
    )
  }, [parts, s.clip?.tracks])
  return (
    <select
      aria-label="动画图层"
      value={editor.active?.id ?? ''}
      onChange={(e) => {
        s.pause()
        editor.select(e.currentTarget.value || undefined)
      }}
    >
      <option value="" disabled>
        选择图层
      </option>
      {rows}
    </select>
  )
})

export function MotionTimeline({ editor, session: s, stage, close, exportClip, pose, addPart }: Props) {
  const [dialog, show] = useState<'create' | 'settings'>()
  const root = useRef<HTMLElement>(null)
  const [compact, resize] = useState(() => window.innerWidth < 820)
  useEffect(() => {
    const pane = root.current
    if (!pane) return
    const observer = new ResizeObserver(() => resize(pane.clientWidth < 820))
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  const at = useClock(s, stage)
  const { clip, playing } = s
  const duration = clip?.frames ?? 1
  const edit = (mode: 'create' | 'settings') => {
    s.pause()
    show(mode)
  }
  const seconds = (frame: number) => Number((frame / FPS).toFixed(2)) + 's'
  const keys = s.key && !s.playing
  return (
    <section
      ref={root}
      className="lyg-motion"
      aria-label="动画时间轴"
      data-motion-timeline=""
      data-playing={playing}
      style={{ '--lyg-time': percent(at, duration) } as CSSProperties}
    >
      {clip && !!editor.scene.parts.length ? (
        <>
          <div className="lyg-transport">
            <div className="lyg-actions-menu">
              <Clapperboard size={16} />
              <select
                aria-label="当前动作"
                value={clip.id}
                onChange={(e) => s.choose(s.clips.find((c) => c.id === e.target.value))}
              >
                {s.clips.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <IconButton label="新建动作" icon={Plus} size={16} onClick={() => edit('create')} />
              <IconButton label="动作设置" icon={Settings2} size={16} onClick={() => edit('settings')} />
            </div>
            <div className="lyg-playback">
              <IconButton label="上一关键帧" icon={SkipBack} size={15} onClick={() => s.jump(true)} />
              <button
                className="lyg-play"
                title={playing ? '暂停动作' : '播放动作 · 空格'}
                aria-label={playing ? '暂停动作' : '播放动作'}
                disabled={!clip.tracks.length}
                onClick={s.toggle}
              >
                {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
              </button>
              <IconButton label="下一关键帧" icon={SkipForward} size={15} onClick={() => s.jump(false)} />
              <FrameNumber at={at} session={s} />
              <span className="lyg-transport-time">{(at / FPS).toFixed(2)}s</span>
              <IconButton
                icon={Repeat2}
                size={16}
                label="循环预览"
                active={clip.loop}
                onClick={s.toggleLoop}
              />
              <select
                value={s.speed}
                aria-label="动画预览速度"
                onChange={(e) => s.setSpeed(Number(e.currentTarget.value))}
              >
                {[0.25, 0.5, 1, 1.5, 2].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </div>
            <div className="lyg-transport-end">
              <button
                className="lyg-record"
                data-keyed={!!keys}
                disabled={!s.canEdit}
                title={keys ? '删除关键帧' : '记录关键帧 · K'}
                aria-label={keys ? '删除关键帧' : '记录关键帧'}
                onClick={() => (keys ? s.deleteKey() : s.addKey())}
              >
                {keys ? <DiamondMinus size={16} /> : <DiamondPlus size={16} />}
                <span>{keys ? '删除帧' : '记帧'}</span>
              </button>
              <IconButton
                icon={Download}
                label="导出动画 GLB"
                size={16}
                disabled={!clip.tracks.length}
                onClick={exportClip}
              />
              <IconButton icon={X} label="收起动画时间轴" size={16} onClick={close} />
            </div>
          </div>
          <div className="lyg-motion-ruler">
            <div className="lyg-motion-info">
              <span>
                轨道 {clip.tracks.length} · 关键帧 {keyCount(clip)}
              </span>
              {compact && <TargetPicker editor={editor} session={s} />}
            </div>
            <div className="lyg-scrub">
              <div aria-hidden="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <small key={i}>{seconds((duration * i) / 4)}</small>
                ))}
              </div>
              <input
                type="range"
                data-motion-scrub=""
                min={0}
                max={duration}
                step={1}
                aria-label="动画时间"
                value={at}
                aria-valuetext={'第 ' + at + ' 帧，' + secondText(at)}
                onPointerDown={s.pause}
                onChange={(e) => s.seek(Number(e.target.value))}
              />
            </div>
          </div>
          <Lanes editor={editor} session={s} pose={pose} compact={compact} />
        </>
      ) : (
        <div className="lyg-new-motion">
          <Clapperboard size={18} />
          <div>
            <b>制作部件动画</b>
            <p>
              {editor.scene.parts.length
                ? '在不同帧调整位置、旋转和缩放。'
                : '先添加一个部件或从作品模板开始。'}
            </p>
          </div>
          {editor.scene.parts.length ? (
            <button className="lyg-record" onClick={() => edit('create')}>
              <Plus size={15} />
              新建动作
            </button>
          ) : (
            <button className="lyg-record" onClick={addPart}>
              <Plus size={15} />
              添加部件
            </button>
          )}
          <IconButton label="收起动画时间轴" size={16} icon={X} onClick={close} />
        </div>
      )}
      {dialog && (
        <ClipSettings
          editor={editor}
          session={s}
          clip={dialog === 'settings' ? clip : undefined}
          close={() => show(undefined)}
        />
      )}
    </section>
  )
}

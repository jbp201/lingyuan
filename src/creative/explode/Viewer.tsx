import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  Crosshair,
  Expand,
  Focus,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
} from 'lucide-react'
import type { Camera } from 'three'
import { IconButton } from '../../ui/primitives'
import type { Imports } from '../geometry'
import { canvasBytes } from '../drawing'
import { FPS } from '../motion'
import type { Lens, ViewSide } from '../scene'
import { PREVIEW_FACES } from '../software'
import { Stage } from '../stage'
import { drawLabels, type Hit, type LabelMode, type Overlay } from './labels'
import { fitMotion, zoomedOrPanned } from './framing'
import { at, fitPose, fraction, formatTime, poseBox, type Plan } from './plan'
import type { Notes } from './recipe'
import type { Travel } from './layout'

export interface View {
  seek: (position: number, until?: number) => void
  pause: () => void
  camera: () => Lens
  diagram: (frame: number, rows: Travel[], reverse: boolean) => Promise<Uint8Array>
  focus: (id: string) => void
  preview: () => string | undefined
  photo: () => Promise<Uint8Array>
}
interface Props {
  api: RefObject<View | null>
  imports: Imports
  plan: Plan
  notes: Notes
  selected?: string
  piece?: string
  picks?: Set<string>
  pick: (id: string, piece?: string) => void
  large: boolean
  expand: () => void
}
type Run = { from: number; until: number; begin: number }

function position(overlay: Overlay) {
  const { plan, frame } = overlay
  return at(plan, frame)
}
async function jpeg(canvas: HTMLCanvasElement) {
  try {
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('图解编码失败。'))),
        'image/jpeg',
        0.94,
      ),
    )
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    canvas.width = canvas.height = 0
  }
}
async function capture(stage: Stage, overlay: Overlay) {
  const shot = stage.capture(false, false, (canvas, camera) => {
    drawLabels(
      canvas,
      camera,
      overlay,
      Math.max(1.12, Math.min(canvas.width / 920, canvas.height / 580)),
      true,
    )
  })
  const sheet = document.createElement('canvas')
  try {
    sheet.width = shot.width
    const scale = Math.max(1.25, shot.width / 940)
    sheet.height = shot.height + Math.ceil(53 * scale)
    const ctx = sheet.getContext('2d')
    if (!ctx) throw new Error('设备暂时无法绘制标注图。')
    ctx.drawImage(shot, 0, 0)
    ctx.translate(0, shot.height)
    ctx.scale(scale, scale)
    const width = shot.width / scale
    ctx.fillStyle = '#143345'
    ctx.fillRect(0, 0, width + 1, 55)
    ctx.fillStyle = '#fff'
    ctx.font = '600 15px system-ui, sans-serif'
    const { title } = position(overlay)
    const text = overlay.plan.inventory.title
    const head = text.length > 32 ? Array.from(text).slice(0, 31).join('') + '…' : text
    ctx.fillText(head, 18, 23, width - 200)
    ctx.font = '12px system-ui, sans-serif'
    ctx.fillStyle = '#b6d5df'
    ctx.fillText(
      'A 组件 ' +
        overlay.plan.all.length +
        '   /   P 料项 ' +
        overlay.plan.inventory.items.length +
        '   /   可见网格 ' +
        overlay.plan.inventory.pieces.length,
      18,
      42,
    )
    ctx.textAlign = 'right'
    ctx.fillStyle = '#e7ae69'
    ctx.font = '650 14px system-ui, sans-serif'
    ctx.fillText(title, width - 18, 23)
    ctx.fillStyle = '#d8edf2'
    ctx.font = '12px monospace'
    ctx.fillText('F ' + overlay.frame + '   /   ' + formatTime(overlay.frame), width - 18, 42)
    return await canvasBytes(sheet)
  } finally {
    shot.width = shot.height = sheet.width = sheet.height = 0
  }
}

export function Viewer({ api, imports, plan, notes, selected, piece, pick, picks, large, expand }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLCanvasElement>(null)
  const hits = useRef<Hit[]>([])
  const runtime = useRef<Stage | null>(null)
  const [retry, recover] = useState(false)
  const [issue, fail] = useState('')
  const [largeMesh, mark] = useState(false)
  const [software, slow] = useState(false)
  const [mode, setMode] = useState<LabelMode>('all')
  const [frame, display] = useState(plan.clip ? plan.spread : 0)
  const live = useRef(frame)
  const [run, start] = useState<Run>()
  const [fresh, ready] = useState(true)
  const [ortho, setOrtho] = useState(plan.lens.orthographic)
  const lastPlan = useRef<Plan | undefined>(undefined)
  const fitAll = useRef(true)
  const previousCamera = useRef<Lens | undefined>(undefined)
  const current = useRef({ plan, selected, piece, pick, mode, imports })
  const state = useRef<Overlay>({ plan, frame, mode, trail: true })
  const moving = !!run
  const end = plan.clip ? plan.total : 0
  const phase = at(plan, frame)
  function seek(value: number, until?: number) {
    const at = Math.max(0, Math.min(end, Math.round(value)))
    display((live.current = at))
    ready(false)
    start(
      until && until > at
        ? { from: at, begin: performance.now(), until: Math.min(end, Math.round(until)) }
        : undefined,
    )
  }
  function pause() {
    if (moving) seek(live.current)
  }
  function toggle() {
    if (moving) pause()
    else seek(fresh || live.current >= end ? 0 : live.current, end)
  }
  function jump(back: boolean) {
    const markers = back ? [...plan.markers].reverse() : plan.markers
    seek(markers.find((f) => (back ? f < live.current : f > live.current)) ?? (back ? 0 : end))
  }
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        !end ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing ||
        canvas.current?.closest('[inert]') ||
        !canvas.current?.closest('dialog[open]')
      )
        return
      if (
        event.target instanceof Element &&
        event.target.closest('input,textarea,select,[contenteditable]')
      )
        return
      if (event.key === 'PageUp' || event.key === 'ArrowLeft') jump(true)
      else if (event.key === 'PageDown' || event.key === 'ArrowRight') jump(false)
      else if (event.key === 'Home') seek(0)
      else if (event.key === 'End') seek(end)
      else if (event.key === ' ' && event.target === canvas.current) {
        if (!event.repeat) toggle()
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [plan, moving, fresh, end])
  function updateCamera(lens: Lens) {
    const { plan, imports } = current.current
    previousCamera.current = lens
    runtime.current?.setScene({ ...plan.inventory.scene, camera: lens }, imports, plan.bounds)
    setOrtho(lens.orthographic)
  }
  function fullView(lens: Lens) {
    const el = canvas.current
    return fitMotion(
      current.current.plan,
      lens,
      el?.clientWidth ?? 0,
      el?.clientHeight ?? 0,
      current.current.mode !== 'off',
    )
  }
  function cameraGesture(lens: Lens) {
    if (zoomedOrPanned(previousCamera.current, lens)) fitAll.current = false
    updateCamera(fitAll.current ? fullView(lens) : lens)
  }
  function fit(full: boolean) {
    const lens = runtime.current?.camera ?? plan.lens
    fitAll.current = full
    updateCamera(
      full
        ? fullView(lens)
        : fitPose(plan.problem ? plan.inventory.box : poseBox(plan, live.current), lens),
    )
  }
  useImperativeHandle(api, () => ({
    seek,
    pause,
    camera: () => fitPose(plan.bounds, runtime.current?.camera ?? plan.lens),
    async diagram(frame, rows, reverse) {
      const stage = runtime.current
      if (!stage || issue) throw new Error(issue || '请等待预览就绪。')
      const prior = stage.camera
      try {
        updateCamera(fitMotion(plan, prior, 1470, 1215))
        stage.pose(plan.clip, frame, false)
        const canvas = stage.capture(
          false,
          false,
          (canvas, camera) => {
            drawLabels(
              canvas,
              camera,
              { plan, frame, mode: 'current', trail: true, highlight: rows, reverse },
              2.35,
              true,
            )
          },
          { width: 1470, height: 1215 },
        )
        return jpeg(canvas)
      } finally {
        // Restore the interactive pose before yielding to the image encoder.
        updateCamera(prior)
        stage.pose(plan.clip, live.current, false)
      }
    },
    focus(id) {
      pause()
      fitAll.current = false
      const owner = plan.inventory.owner.get(id) ?? plan.inventory.byActor.get(id)
      const row = plan.byUnit.get(owner?.id ?? id)
      if (!row) return
      const box =
        owner?.actors.find((a) => a.part.id === id)?.box ??
        owner?.pieces.find((p) => p.part.id === id)?.box ??
        row.unit.box
      const delta = row.delta.clone().multiplyScalar(fraction(row, plan.total, live.current))
      updateCamera(fitPose(box.clone().translate(delta), runtime.current?.camera ?? plan.lens))
    },
    preview() {
      if (!runtime.current || issue) return
      const canvas = runtime.current.capture(false, true)
      try {
        return canvas.toDataURL('image/webp', 0.84)
      } finally {
        canvas.width = canvas.height = 0
      }
    },
    async photo() {
      if (!runtime.current || issue) throw new Error(issue || '请等待预览就绪。')
      return capture(runtime.current, state.current)
    },
  }))
  useLayoutEffect(() => {
    current.current = { plan, selected, piece, pick, mode, imports }
    state.current = { plan, selected, piece, mode, frame, trail: !picks, picks }
  })
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    function render(camera: Camera) {
      const layer = labels.current
      if (!layer || !layer.clientWidth || !layer.clientHeight) return
      const scale = Math.min(
        2,
        window.devicePixelRatio || 1,
        Math.sqrt(2_800_000 / (layer.clientWidth * layer.clientHeight)),
      )
      const w = Math.round(layer.clientWidth * scale),
        h = Math.round(layer.clientHeight * scale)
      if (layer.width !== w || layer.height !== h) {
        layer.width = w
        layer.height = h
      }
      hits.current = drawLabels(layer, camera, state.current, scale)
    }
    const lost = (e: Event) => {
      e.preventDefault()
      recover(true)
    }
    try {
      const scene = new Stage(
        el,
        {
          select(id) {
            if (!id) return
            const { plan, pick } = current.current
            const owner = plan.inventory.owner.get(id)
            if (owner) pick(owner.id, id)
          },
          move() {},
          camera: cameraGesture,
          stats(info) {
            mark(info.triangles > PREVIEW_FACES)
          },
          rendered: render,
        },
        retry,
      )
      runtime.current = scene
      const resize = new ResizeObserver(() => {
        if (fitAll.current && runtime.current && lastPlan.current && el.clientWidth && el.clientHeight)
          updateCamera(fullView(scene.camera))
      })
      resize.observe(el)
      slow(scene.software)
      if (!scene.software) el.addEventListener('webglcontextlost', lost)
      return () => {
        resize.disconnect()
        el.removeEventListener('webglcontextlost', lost)
        scene.dispose()
        runtime.current = null
        lastPlan.current = undefined
      }
    } catch {
      if (!retry) recover(true)
      else fail('设备无法创建预览。仍可核对清单、保存编排。')
    }
  }, [retry])
  useEffect(() => {
    const stage = runtime.current
    if (!stage) return
    const last = lastPlan.current
    const changed =
      !last ||
      last.inventory !== plan.inventory ||
      !last.bounds.equals(plan.bounds) ||
      !!last.problem !== !!plan.problem
    const valid = plan.clip ? plan.spread : 0
    const old = last ? stage.camera : undefined
    try {
      if (changed) fitAll.current = true
      const lens = fitAll.current ? fullView(old ?? plan.inventory.scene.camera) : old!
      updateCamera(lens)
      start(undefined)
      ready(true)
      live.current = valid
      display(valid)
      state.current.frame = valid
      stage.pose(plan.clip, valid, false)
      lastPlan.current = plan
      fail('')
    } catch (error) {
      fail(error instanceof Error ? error.message : '此模型暂时无法预览。')
    }
  }, [plan, imports, retry])
  useEffect(() => {
    const stage = runtime.current
    if (!stage) return
    stage.options({ mode: 'orbit', local: false, wire: false, snap: false, spin: false, selected: piece })
    stage.draw()
  }, [mode, selected, piece, retry, plan, picks])
  useEffect(() => {
    if (fitAll.current && runtime.current) updateCamera(fullView(runtime.current.camera))
  }, [mode])
  useEffect(() => {
    const stage = runtime.current
    if (!stage || issue || frame !== live.current) return
    stage.pose(plan.clip, frame, moving)
  }, [frame, moving, plan, issue, retry])
  useEffect(() => {
    if (!run) return
    let frame = 0
    const halt = () => {
      if (document.hidden) start(undefined)
    }
    const draw = (time: number) => {
      const f = Math.min(run.until, run.from + Math.max(0, Math.floor(((time - run.begin) * FPS) / 1000)))
      if (f !== live.current) display((live.current = f))
      if (f >= run.until) start(undefined)
      else frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    document.addEventListener('visibilitychange', halt)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', halt)
    }
  }, [run])

  const action =
    phase.rows
      .slice(0, 3)
      .map((r) => r.unit.code)
      .join('、') + (phase.rows.length > 3 ? ' 等 ' + phase.rows.length + ' 项' : '')
  const active = phase.rows.find((r) => notes.guides.get(r.unit.id))
  const detail =
    frame > plan.total - plan.spread && phase.rows.length
      ? '原路复位'
      : active
        ? notes.guides.get(active.unit.id)
        : phase.rows.length === 1
          ? phase.rows[0].unit.part.name
          : ''
  const info = picks ? '联动已选 ' + picks.size + ' 项' : [action, detail].filter(Boolean).join(' · ')
  const helper = software && largeMesh ? '复杂网格在预览中显示外框' : software ? '简化光照' : ''
  return (
    <section
      className="lyex-view"
      aria-label="交互拆解预览"
      data-renderer={software ? 'software' : 'webgl'}
    >
      <header className="lyex-tools">
        <select
          aria-label="观察视角"
          value=""
          onChange={(e) => {
            if (e.target.value === 'project') {
              const lens = runtime.current?.camera
              if (lens) cameraGesture({ ...lens, orthographic: !lens.orthographic })
            } else if (e.target.value === 'fit') fit(false)
            else if (e.target.value === 'focus' && selected) api.current?.focus(piece ?? selected)
            else runtime.current?.viewSide(e.target.value as ViewSide)
          }}
        >
          <option disabled value="">
            {ortho ? '正交' : '透视'}
          </option>
          <option value="project">{ortho ? '切换透视' : '切换正交'}</option>
          <option value="iso">轴测</option>
          <option value="front">正面</option>
          <option value="top">顶面</option>
          <option value="right">右侧</option>
          <option value="fit">适应当前帧</option>
          <option disabled={!selected} value="focus">
            聚焦所选
          </option>
        </select>
        <select aria-label="画布编号" value={mode} onChange={(e) => setMode(e.target.value as LabelMode)}>
          <option value="all">自动编号</option>
          <option value="current">所选与当前步</option>
          <option value="off">关闭编号</option>
        </select>
        <span />
        <IconButton icon={Focus} label="适应全程" onClick={() => fit(true)} size={17} />
        <IconButton
          icon={Crosshair}
          label="聚焦所选"
          disabled={!selected}
          onClick={() => selected && api.current?.focus(piece ?? selected)}
          size={17}
        />
        <IconButton
          icon={large ? Minimize2 : Maximize2}
          label={large ? '返回编排' : '放大演示'}
          onClick={expand}
          size={17}
        />
      </header>
      <div
        className="lyex-model"
        style={{ background: plan.inventory.scene.lighting.background }}
        onPointerDownCapture={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          const bounds = event.currentTarget.getBoundingClientRect()
          const x = event.clientX - bounds.left,
            y = event.clientY - bounds.top
          const target = hits.current.find((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)
          if (target) {
            event.stopPropagation()
            event.preventDefault()
            pick(target.id)
          }
        }}
      >
        <canvas
          aria-label="拖动旋转模型，滚轮或双指缩放，点选网格核对组件，空格播放或暂停"
          aria-keyshortcuts="Space ArrowLeft ArrowRight"
          tabIndex={0}
          key={retry ? 'cpu' : 'auto'}
          ref={canvas}
        />
        <canvas ref={labels} aria-hidden="true" />
        {issue && <p role="alert">{issue}</p>}
      </div>
      <footer className="lyex-transport">
        <div className="lyex-time">
          <b>{phase.title}</b>
          <span title={info || helper}>{info || helper}</span>
          <output aria-label="播放时间">
            {formatTime(frame)} / {formatTime(end)}
          </output>
        </div>
        <div className="lyex-progress">
          <input
            aria-label="拆解与复装进度"
            aria-valuetext={phase.title + '，第 ' + frame + ' 帧'}
            type="range"
            min="0"
            max={end}
            step="1"
            value={Math.min(frame, end)}
            disabled={!end}
            onChange={(e) => seek(Number(e.target.value))}
          />
          {end > 0 && plan.steps <= 19 && (
            <span aria-hidden="true">
              {plan.markers.map((marker) => (
                <i key={marker} style={{ left: (100 * marker) / end + '%' }} />
              ))}
            </span>
          )}
        </div>
        <div className="lyex-play">
          <button disabled={!end} onClick={() => seek(0)}>
            合拢
          </button>
          <button disabled={!end} onClick={() => seek(0, plan.spread)}>
            <Expand size={14} />
            拆解
          </button>
          <IconButton
            label="上一步"
            icon={StepBack}
            disabled={!end || frame <= 0}
            onClick={() => jump(true)}
          />
          <IconButton
            label={moving ? '暂停' : fresh || frame >= end ? '播放全程' : '继续播放'}
            extra="lyex-start"
            icon={moving ? Pause : Play}
            disabled={!end}
            onClick={toggle}
          />
          <IconButton
            label="下一步"
            icon={StepForward}
            disabled={!end || frame >= end}
            onClick={() => jump(false)}
          />
          <button disabled={!end} onClick={() => seek(plan.spread)}>
            全拆
          </button>
          <button disabled={!end} onClick={() => seek(plan.total - plan.spread, plan.total)}>
            <RotateCcw size={14} />
            复装
          </button>
        </div>
      </footer>
    </section>
  )
}

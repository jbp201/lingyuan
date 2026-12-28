import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointer,
  type Ref,
} from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { Art } from './Art'
import { Navigator } from './Navigator'
import type { BoardData, Bounds, Choice, Point } from './contracts'
import { chooseGroup, move, multi, none, single } from './actions'
import { center, chart, drawing, inside, overlaps, rectangle } from './geometry'
import { shiftTask } from './layout'
import { clamp } from './model'
import { palettes } from './palette'
import { Selection } from './Selection'
import { distance, fit, frame, half, local, middle, project, zoomAt, type Camera } from './viewport'

export type Mode = 'select' | 'pan' | 'marquee' | 'link' | 'add'
export interface StageHandle {
  fit: () => void
  center: () => Point
  zoom: (factor: number) => void
  reveal: (id: string) => void
  art: () => SVGGElement | null
}
interface Props {
  data: BoardData
  choice: Choice
  select: (next: Choice) => void
  mode: Mode
  setMode: (mode: Mode) => void
  from?: string
  link: (from: string, to?: string) => void
  edit: (choice: Choice) => void
  create: (at: Point) => void
  commit: (data: BoardData) => void
  flush: () => Promise<void>
  stage: Ref<StageHandle>
  snap: boolean
  grid: boolean
}
interface Gesture {
  kind: 'move' | 'duration' | 'link' | 'pan' | 'box' | 'tap' | 'add'
  at: Point
  start: Point
  choice: Choice
  camera: Camera
  base: BoardData
  from?: string
  moved?: boolean
  clear?: boolean
}
interface Pinch {
  length: number
  camera: Camera
  world: Point
}

export function Stage({
  data,
  choice,
  select,
  mode,
  setMode,
  from,
  link,
  edit,
  create,
  commit,
  flush: save,
  stage,
  snap,
  grid,
}: Props) {
  const area = useRef<HTMLDivElement>(null)
  const rendered = useRef<SVGGElement>(null)
  const dimensions = useRef({ width: 0, height: 0 })
  const active = useRef<Gesture | null>(null)
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<Pinch | null>(null)
  const previous = useRef<{ at: Point; time: number; key: string } | null>(null)
  const [camera, paint] = useState<Camera>({ x: 0, y: 0, scale: 1 })
  const current = useRef(camera)
  const [temporary, preview] = useState<BoardData>()
  const transient = useRef<BoardData | undefined>(undefined)
  const [dragging, setDragging] = useState(false)
  const [marquee, setBox] = useState<Bounds>()
  const [thread, setThread] = useState<{ from: string; to: Point; over?: string }>()
  const visible = temporary || data
  const scene = useMemo(() => drawing(visible), [visible])
  const palette = palettes[visible.theme]
  const bounds = useRef(scene.bounds)
  const committed = useRef(commit)
  useLayoutEffect(() => {
    bounds.current = scene.bounds
    committed.current = commit
  }, [scene, commit])

  function update(next: Camera) {
    current.current = next
    paint(next)
  }
  function fitAll() {
    update(fit(bounds.current, dimensions.current))
  }
  function zoom(factor: number) {
    update(zoomAt(current.current, factor, half(dimensions.current)))
  }
  useImperativeHandle(stage, () => ({
    fit: fitAll,
    zoom,
    center: () => project(current.current, half(dimensions.current)),
    art: () => rendered.current,
    reveal(id: string) {
      const box = scene.byId.get(id)
      if (!box) return
      const { width, height } = dimensions.current
      const { scale, x, y } = current.current
      if (
        box.x * scale + x > 25 &&
        (box.x + box.w) * scale + x < width - 25 &&
        box.y * scale + y > 20 &&
        (box.y + box.h) * scale + y < height - 60
      )
        return
      update(frame(scale, center(box), { x: width / 2, y: height / 2 - 16 }))
    },
  }))
  useLayoutEffect(() => {
    const element = area.current!
    const resize = () => {
      const next = { width: element.clientWidth, height: element.clientHeight },
        last = dimensions.current
      if (!next.width || !next.height) return
      dimensions.current = next
      if (!last.width || !last.height) {
        const all = fit(bounds.current, next)
        if (next.width < 570 && all.scale < 0.68 && data.nodes.length) {
          const b = bounds.current
          const scale = 0.8
          const anchor = center(b)
          if (
            data.layout === 'gantt' ||
            data.layout === 'timeline' ||
            data.nodes.some((n) => n.shape === 'diamond' && !n.group)
          )
            anchor.x = b.x + next.width / (2 * scale)
          if (data.layout === 'gantt' && b.h * scale > next.height - 100)
            anchor.y = b.y + (next.height - 95) / (2 * scale)
          update(frame(scale, anchor, { x: next.width / 2, y: next.height / 2 + 10 }))
        } else update(all)
        return
      }
      update(frame(current.current.scale, project(current.current, half(last)), half(next)))
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const cam = current.current
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        update({ ...cam, x: cam.x - (e.deltaX || e.deltaY) })
      } else {
        const amount = e.deltaMode ? e.deltaY * 18 : e.deltaY
        update(zoomAt(cam, Math.exp(-clamp(amount, -120, 120) * 0.0025), local(element, e)))
      }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()
    element.addEventListener('wheel', wheel, { passive: false })
    const flush = (event?: Event) => {
      const partial = transient.current
      if (partial) {
        committed.current(partial)
        transient.current = undefined
        if (event)
          (event as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail.waitUntil(save())
      }
    }
    window.addEventListener('lingyuan:flush', flush, true)
    return () => {
      flush()
      observer.disconnect()
      element.removeEventListener('wheel', wheel)
      window.removeEventListener('lingyuan:flush', flush, true)
    }
  }, [])

  const reset = () => {
    active.current = null
    transient.current = undefined
    preview(undefined)
    setDragging(false)
    setBox(undefined)
    setThread(undefined)
  }
  useEffect(() => {
    const abort = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        reset()
        pinch.current = null
        touches.current.clear()
      }
    }
    window.addEventListener('keydown', abort)
    return () => window.removeEventListener('keydown', abort)
  }, [])

  function down(e: ReactPointer<HTMLDivElement>) {
    if (e.button !== 0 && e.button !== 1) return
    const el = e.currentTarget
    const at = local(el, e),
      cam = current.current,
      start = project(cam, at)
    const target = e.target as Element
    const value = (key: string) =>
      target.closest('[data-' + key + ']')?.getAttribute('data-' + key) || undefined
    const n = value('node'),
      line = value('edge'),
      group = value('group'),
      handle = value('handle')
    el.setPointerCapture(e.pointerId)
    touches.current.set(e.pointerId, at)
    if (touches.current.size > 1) {
      reset()
      const [a, b] = [...touches.current.values()]
      pinch.current = {
        length: Math.max(distance(a, b), 1),
        camera: cam,
        world: project(cam, middle(a, b)),
      }
      return
    }
    let selected = n
      ? single(n)
      : line
        ? { nodes: [], edge: line }
        : group
          ? chooseGroup(scene, group)
          : none
    const g: Gesture = { kind: 'tap', at, start, camera: cam, base: data, choice: selected }
    active.current = g
    if (mode === 'pan' || e.button === 1) {
      g.kind = 'pan'
      return
    }
    if (mode === 'add') {
      g.kind = 'add'
      return
    }
    if (handle === 'duration') {
      g.kind = 'duration'
      return
    }
    if (mode === 'link' || handle === 'link') {
      const source = handle === 'link' ? n : from || n
      if (source) {
        g.kind = 'link'
        g.from = source
        setThread({ from: source, to: start })
      } else {
        g.kind = 'pan'
      }
      return
    }
    if (n && (e.shiftKey || e.metaKey || e.ctrlKey || mode === 'marquee')) {
      g.choice = multi(choice, n)
      select(g.choice)
      return
    }
    if ((mode === 'marquee' || e.shiftKey) && !n && !line) {
      g.kind = 'box'
      return
    }
    if (n || group) {
      if (n && choice.nodes.includes(n) && choice.nodes.length > 1) selected = choice
      g.choice = selected
      g.kind = 'move'
      select(selected)
    } else if (line) select(selected)
    else {
      g.kind = 'pan'
      g.clear = true
    }
  }
  const hitAt = (p: Point, except: string) =>
    scene.nodes.find((n) => n.item.id !== except && inside(n, p))?.item.id

  function motion(e: ReactPointer<HTMLDivElement>) {
    if (!touches.current.has(e.pointerId)) return
    const at = local(e.currentTarget, e)
    touches.current.set(e.pointerId, at)
    if (pinch.current) {
      if (touches.current.size < 2) return
      const { length, camera, world } = pinch.current
      const [a, b] = [...touches.current.values()]
      update(frame(clamp((camera.scale * distance(a, b)) / length, 0.015, 4), world, middle(a, b)))
      return
    }
    const g = active.current
    if (!g) return
    if (!g.moved && distance(g.at, at) < (e.pointerType === 'touch' ? 6 : 3)) return
    g.moved = true
    const end = project(g.camera, at)
    let dx = end.x - g.start.x,
      dy = end.y - g.start.y
    switch (g.kind) {
      case 'pan':
        setDragging(true)
        update({ ...g.camera, x: g.camera.x + at.x - g.at.x, y: g.camera.y + at.y - g.at.y })
        break
      case 'move':
      case 'duration': {
        const initial = g.base.nodes.find((n) => n.id === g.choice.nodes[0])
        if (!initial) return
        if (snap && !e.altKey && g.base.layout !== 'gantt') {
          dx = Math.round((initial.x + dx) / 12) * 12 - initial.x
          dy = Math.round((initial.y + dy) / 12) * 12 - initial.y
        }
        const next =
          g.base.layout === 'gantt'
            ? shiftTask(
                g.base,
                initial.id,
                Math.round(dx / chart.step),
                Math.round(dy / chart.row),
                g.kind === 'duration',
              )
            : move(g.base, g.choice, dx, dy)
        transient.current = next
        preview(next)
        setDragging(true)
        break
      }
      case 'link':
        if (g.from) setThread({ from: g.from, to: end, over: hitAt(end, g.from) })
        break
      case 'box':
        setBox(rectangle(g.start, end))
        break
    }
  }

  function finish(e: ReactPointer<HTMLDivElement>) {
    touches.current.delete(e.pointerId)
    if (pinch.current) {
      if (!touches.current.size) pinch.current = null
      return
    }
    const g = active.current
    if (e.type === 'pointercancel' || !g) {
      reset()
      return
    }
    const at = local(e.currentTarget, e),
      end = project(g.camera, at)
    const next = transient.current
    reset()
    if (g.kind === 'link' && g.from) {
      const target = g.choice.nodes[0] !== g.from && !g.moved ? g.choice.nodes[0] : hitAt(end, g.from)
      link(g.from, target)
      return
    }
    if (g.kind === 'box') {
      const area = rectangle(g.start, end)
      select({ nodes: scene.nodes.filter((n) => overlaps(n, area)).map((n) => n.item.id) })
      if (g.moved) setMode('select')
      return
    }
    if (next) {
      commit(next)
      return
    }
    if (g.moved || mode === 'pan' || mode === 'marquee') return
    if (g.kind === 'add') {
      create(end)
      return
    }
    if (g.clear) select(none)
    if (g.choice.nodes.length === 1 && g.camera.scale < 0.57 && !g.choice.group) {
      update(zoomAt(g.camera, 0.87 / g.camera.scale, at))
    }
    const key = g.choice.group || g.choice.edge || g.choice.nodes[0] || 'canvas'
    const old = previous.current
    const time = Date.now()
    if (old && time - old.time < 380 && distance(old.at, at) < 19 && key === old.key) {
      previous.current = null
      if (key === 'canvas') create(end)
      else edit(g.choice)
    } else previous.current = { at, time, key }
  }

  const size = 24 * camera.scale * (camera.scale < 0.72 ? 2 : 1)
  const style = {
    backgroundColor: palette.paper,
    '--lyb-dot': palette.grid,
    backgroundSize: `${size}px ${size}px`,
    backgroundPosition: `${camera.x}px ${camera.y}px`,
  } as CSSProperties
  const percent = Math.round(camera.scale * 100)
  return (
    <div className="lyb-canvas">
      <div
        className="lyb-surface"
        ref={area}
        role="application"
        tabIndex={0}
        aria-label="白板画布"
        data-grid={grid && camera.scale > 0.45 && data.layout !== 'gantt'}
        data-mode={mode}
        data-drag={dragging}
        style={style}
        onPointerDown={down}
        onPointerMove={motion}
        onPointerUp={finish}
        onPointerCancel={finish}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg width="100%" height="100%" aria-label={data.title}>
          <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.scale})`}>
            <Art data={visible} scene={scene} editable artRef={rendered} />
            <Selection
              data={visible}
              scene={scene}
              choice={choice}
              marquee={marquee}
              scale={camera.scale}
              thread={thread}
              from={from}
              handles={mode === 'select' && !dragging}
            />
          </g>
        </svg>
        {!data.nodes.length && (
          <div className="lyb-empty-stage" style={{ color: palette.muted }}>
            双击空白处添加第一个节点
          </div>
        )}
      </div>
      <Navigator scene={scene} camera={camera} size={dimensions.current} onPan={update} p={palette} />
      <div className="lyb-zoom">
        <button className="icon-btn" aria-label="缩小" onClick={() => zoom(1 / 1.2)}>
          <Minus size={15} />
        </button>
        <button className="lyb-percent" title="恢复 100%" onClick={() => zoom(1 / camera.scale)}>
          {percent}%
        </button>
        <button className="icon-btn" aria-label="放大" onClick={() => zoom(1.2)}>
          <Plus size={15} />
        </button>
        <button className="icon-btn" title="适应画布 (F)" aria-label="适应画布" onClick={fitAll}>
          <Maximize size={15} />
        </button>
      </div>
    </div>
  )
}

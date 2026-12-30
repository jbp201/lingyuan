import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type TouchEvent,
} from 'react'
import { Brush, Crop, Hand, Minus, Plus, Redo2, Square, Undo2, ZoomIn } from 'lucide-react'
import { safeError } from '../core/app'
import { Confirm, Modal, Spinner } from '../ui/primitives'
import type { Ink, Mask, Point } from '../scan/contract'
import { clamp } from '../scan/geometry'
import { paintMarks, rectangle } from '../scan/marks'
import { useImageGesture } from '../scan/use-image-gesture'
import { useImageURL, Zoom } from './PhotoPreview'
import { bakeRegion, type Region } from './region-image'
import type { Picture } from './photo-images'
import './region.css'

const tools = [
  ['crop', Crop, '裁切'],
  ['block', Square, '框遮挡'],
  ['brush', Brush, '涂黑'],
  ['move', Hand, '移动'],
] as const
type Tool = (typeof tools)[number][0]
const empty: Region = { marks: [] }
type Drag = { anchor: Point; w: number; h: number; pan?: Mask; ink?: Ink; next?: Region }
const help: Record<Tool, string> = {
  crop: '拖出要保留的范围，拖动四角调整。双指缩放。',
  block: '拖出黑框盖住整行。请多盖一点边缘。',
  brush: '划过敏感文字，放大后可涂得更细。',
  move: '单指移动，双指缩放。预览成品核对细节。',
}

// A WebView can suppress the click directly after a drawing gesture. Handle
// reversible tool changes on touch release, leaving keyboard clicks intact.
function toolPress(change: () => void) {
  return {
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      if (event.pointerType !== 'touch' || !event.isPrimary || event.currentTarget.disabled) return
      const r = event.currentTarget.getBoundingClientRect()
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        return
      event.currentTarget.dataset.lastTouch = String(event.timeStamp)
      change()
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      const touch = Number(event.currentTarget.dataset.lastTouch)
      if (!event.detail || !touch || Math.abs(event.timeStamp - touch) > 500) change()
    },
  }
}

function startCrop(p: Point, w: number, h: number, crop?: Mask): Drag {
  if (crop) {
    const { from, to } = crop
    const x = Math.abs((p.x - from.x) * w) < Math.abs((p.x - to.x) * w) ? from.x : to.x
    const y = Math.abs((p.y - from.y) * h) < Math.abs((p.y - to.y) * h) ? from.y : to.y
    if (Math.abs((p.x - x) * w) < 20 && Math.abs((p.y - y) * h) < 20) {
      return { anchor: { x: x === from.x ? to.x : from.x, y: y === from.y ? to.y : from.y }, w, h }
    }
    if (p.x > from.x && p.x < to.x && p.y > from.y && p.y < to.y) return { anchor: p, w, h, pan: crop }
  }
  return { anchor: p, w, h }
}

function Drawing({
  photo,
  tool,
  brush,
  value,
  change,
  track,
}: {
  photo: Picture
  tool: Tool
  brush: number
  value: Region
  change: (v: Region) => void
  track: (on: boolean) => void
}) {
  const url = useImageURL(photo)
  const canvas = useRef<HTMLCanvasElement>(null)
  const current = useRef<Drag | null>(null)
  const [work, draft] = useState<Region>()
  const active = work ?? value
  const crop = active.crop
  const begin = (at: Point, w: number, h: number) => {
    const drag: Drag = tool === 'crop' ? startCrop(at, w, h, value.crop) : { anchor: at, w, h }
    if (tool === 'brush') {
      drag.ink = { kind: 'ink', color: '#000', width: brush / Math.min(w, h), points: [at] }
      drag.next = { ...value, marks: [...value.marks, drag.ink] }
      draft(drag.next)
    }
    track(true)
    current.current = drag
  }
  const move = (at: Point) => {
    const drag = current.current
    if (!drag) return
    const { anchor, w, h, pan, ink } = drag
    if (pan) {
      const x = clamp(at.x - anchor.x, -pan.from.x, 1 - pan.to.x)
      const y = clamp(at.y - anchor.y, -pan.from.y, 1 - pan.to.y)
      const shift = (p: Point) => ({ x: clamp(p.x + x, 0, 1), y: clamp(p.y + y, 0, 1) })
      drag.next = x || y ? { ...value, crop: rectangle(shift(pan.from), shift(pan.to)) } : undefined
    } else if (ink) {
      const last = ink.points.at(-1)!
      if (Math.hypot((at.x - last.x) * w, (at.y - last.y) * h) < 0.7) return
      ink.points.push(at)
      drag.next = { ...value, marks: [...value.marks, ink] }
    } else {
      const valid =
        Math.abs(at.x - anchor.x) * w >= (tool === 'crop' ? 8 : 2) &&
        Math.abs(at.y - anchor.y) * h >= (tool === 'crop' ? 8 : 2)
      const box = rectangle(anchor, at)
      drag.next = !valid
        ? undefined
        : tool === 'crop'
          ? { ...value, crop: box }
          : { ...value, marks: [...value.marks, box] }
    }
    draft(drag.next)
  }
  const end = (done: boolean) => {
    const next = current.current?.next
    track(false)
    current.current = null
    draft(undefined)
    if (done && next) change(next)
  }
  const { host, handlers, rect, zoom, scale, reset } = useImageGesture(photo, {
    draw: tool === 'move' ? undefined : { begin, move, end },
  })
  useLayoutEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    ctx.clearRect(0, 0, el.width, el.height)
    paintMarks(ctx, active.marks)
  }, [active])
  const box = crop && {
    left: crop.from.x * 100 + '%',
    top: crop.from.y * 100 + '%',
    width: (crop.to.x - crop.from.x) * 100 + '%',
    height: (crop.to.y - crop.from.y) * 100 + '%',
  }
  return (
    <>
      <div
        ref={host}
        className="ly-region-surface"
        role="group"
        aria-label="照片编辑区"
        data-tool={tool}
        {...handlers}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div style={rect} className="ly-region-target">
          {url && <img draggable={false} src={url} alt="当前照片" />}
          <canvas ref={canvas} width={photo.width} height={photo.height} aria-hidden />
          {box && (
            <div className="ly-region-box" style={box} aria-hidden>
              {tool === 'crop' && (
                <>
                  <i />
                  <i />
                  <i />
                  <i />
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="ly-region-scale">
        <button
          type="button"
          aria-label="缩小编辑区"
          disabled={scale <= 1}
          {...toolPress(() => zoom(scale / 1.55))}
        >
          <Minus />
        </button>
        <button type="button" aria-label="还原视图" {...toolPress(reset)}>
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          aria-label="放大编辑区"
          disabled={scale >= 6}
          {...toolPress(() => zoom(scale * 1.55))}
        >
          <Plus />
        </button>
      </div>
    </>
  )
}

export default function PhotoRegion({
  photo,
  multi,
  inDraft,
  apply,
  close,
}: {
  photo: Picture
  multi: boolean
  inDraft?: boolean
  apply: (result: Picture, only: boolean) => void
  close: () => void
}) {
  const [tool, choose] = useState<Tool>('crop')
  const [brush, resize] = useState(24)
  const [states, save] = useState<Region[]>([empty])
  const [at, seek] = useState(0)
  const [only, pick] = useState(multi)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [drawing, track] = useState(false)
  const [confirm, ask] = useState<'discard' | 'clear'>()
  const [view, open] = useState<Picture>()
  const job = useRef<AbortController | null>(null)
  const cached = useRef<{ value: Region; photo: Picture } | undefined>(undefined)
  const value = states[at]
  const changed = !!value.crop || !!value.marks.length
  useEffect(
    () => () => {
      job.current?.abort()
      cached.current = undefined
    },
    [],
  )
  const change = (next: Region) => {
    const stack = [...states.slice(0, at + 1), next].slice(-64)
    save(stack)
    seek(stack.length - 1)
    fail('')
    cached.current = undefined
  }
  const visit = (step: number) => {
    seek(step)
    fail('')
    cached.current = undefined
  }
  const leave = () => {
    if (job.current) {
      job.current.abort()
      job.current = null
      wait(false)
    } else if (changed) ask('discard')
    else close()
  }
  const finish = async (preview: boolean) => {
    if (job.current || drawing || !changed) return
    const op = (job.current = new AbortController())
    wait(true)
    fail('')
    try {
      const result =
        cached.current?.value === value ? cached.current.photo : await bakeRegion(photo, value, op.signal)
      op.signal.throwIfAborted()
      if (preview) {
        cached.current = { value, photo: result }
        open(result)
      } else {
        apply(result, only)
        close()
      }
    } catch (e) {
      if (!op.signal.aborted) fail(safeError(e))
    } finally {
      if (job.current === op) {
        job.current = null
        wait(false)
      }
    }
  }
  // After a drawing gesture a WebView can omit click. Finish a draft tap
  // on touchend, consuming its synthetic click before a cached preview can
  // close this dialog and expose the real replacement button underneath.
  const stage = (run: () => void) => ({
    onClick: run,
    onTouchEnd: inDraft
      ? (e: TouchEvent<HTMLButtonElement>) => {
          if (!e.cancelable || e.currentTarget.disabled) return
          e.preventDefault()
          if (e.touches.length || e.changedTouches.length !== 1) return
          const { clientX, clientY } = e.changedTouches[0]
          if (e.currentTarget.contains(document.elementFromPoint(clientX, clientY))) run()
        }
      : undefined,
  })
  const accept = () => {
    if (photo.words !== undefined || photo.edited) ask('clear')
    else void finish(false)
  }
  return (
    <>
      <Modal
        title="裁切与遮挡"
        wide
        extra="ly-region"
        close={leave}
        foot={
          <>
            <button
              className="btn"
              type="button"
              disabled={!changed || busy || drawing}
              {...stage(() => void finish(true))}
            >
              <ZoomIn size={17} />
              预览成品
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={!changed || busy || drawing}
              {...stage(accept)}
            >
              {busy ? <Spinner /> : null}
              {inDraft ? '应用并核对' : '应用修改'}
            </button>
          </>
        }
      >
        <div className="ly-region-controls" inert={busy}>
          <div role="group" className="ly-region-modes" aria-label="编辑工具">
            {tools.map(([key, Icon, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={tool === key}
                disabled={drawing}
                {...toolPress(() => choose(key))}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
          <Drawing photo={photo} tool={tool} brush={brush} value={value} change={change} track={track} />
          <div className="ly-region-history">
            <button
              type="button"
              aria-label="撤销"
              title="撤销"
              disabled={drawing || !at}
              {...toolPress(() => visit(at - 1))}
            >
              <Undo2 />
            </button>
            <button
              type="button"
              aria-label="重做"
              title="重做"
              disabled={drawing || at === states.length - 1}
              {...toolPress(() => visit(at + 1))}
            >
              <Redo2 />
            </button>
          </div>
          <div className="ly-region-guide">
            {tool === 'brush' ? (
              <label>
                笔宽
                <input
                  type="range"
                  aria-label="涂黑笔宽"
                  min={8}
                  max={56}
                  step={4}
                  value={brush}
                  onChange={(e) => resize(Number(e.target.value))}
                />
                <output>{brush}</output>
              </label>
            ) : (
              <p aria-live="polite">
                {tool === 'crop' && value.crop ? '拖动四角调整，框内可平移。' : help[tool]}
              </p>
            )}
            {tool === 'crop' && value.crop && (
              <button type="button" onClick={() => change({ ...value, crop: undefined })}>
                取消裁切
              </button>
            )}
          </div>
          {multi && (
            <label className="ly-region-only">
              <input type="checkbox" checked={only} onChange={(e) => pick(e.target.checked)} />
              只选这张提问，其余照片保留在列表
            </label>
          )}
          <p className="ly-region-note">
            {inDraft
              ? '先核对处理后的图片，再决定替换或识字。'
              : '相册原图不变。应用后只用成品提问、识字和扫描。'}
            {photo.words !== undefined ? '本张已有文字会清空。' : ''}
          </p>
          {error && (
            <p role="alert" className="alert-panel">
              {error}
            </p>
          )}
        </div>
      </Modal>
      {view && <Zoom photo={view} title="处理后的照片" close={() => open(undefined)} />}
      {confirm && (
        <Confirm
          title={confirm === 'clear' ? '清空本张旧文字并应用？' : '放弃本次修改？'}
          action={confirm === 'clear' ? '清空并应用' : '放弃修改'}
          close={() => ask(undefined)}
          confirm={() => {
            if (confirm === 'clear') void finish(false)
            else close()
          }}
        >
          {confirm === 'clear'
            ? '这张照片已有识别或校对文字。应用成功后会清空旧文字，请根据处理后的图片重新识别。'
            : inDraft
              ? '将返回编辑前的图片，草稿不变。'
              : '本次裁切与遮挡不会保留，相册原图不变。'}
        </Confirm>
      )}
    </>
  )
}

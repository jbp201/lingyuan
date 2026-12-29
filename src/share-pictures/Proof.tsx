import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Maximize2,
  RectangleHorizontal,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import { palettes } from './art'
import { width, type Cover } from './model'
import type { usePicture } from './usePicture'

type Point = { x: number; y: number }
function point(e: PointerEvent<HTMLDivElement>, height: number): Point {
  const rect = e.currentTarget.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(width, ((e.clientX - rect.left) * width) / rect.width)),
    y: Math.max(0, Math.min(height, ((e.clientY - rect.top) * height) / rect.height)),
  }
}
export function coverArea(a: Point, b: Point, height: number, page: number): Cover {
  const x = Math.max(0, Math.floor(Math.min(a.x, b.x)) - 4)
  const y = Math.max(0, Math.floor(Math.min(a.y, b.y)) - 4)
  return {
    page,
    x,
    y,
    w: Math.min(width, Math.ceil(Math.max(a.x, b.x)) + 4) - x,
    h: Math.min(height, Math.ceil(Math.max(a.y, b.y)) + 4) - y,
  }
}

export function Proof({
  proof,
  change,
  draw,
  setDraw,
  covers,
  setCovers,
  edit,
}: {
  proof: ReturnType<typeof usePicture>
  change: (index: number) => void
  draw: boolean
  setDraw: (value: boolean) => void
  covers: Cover[]
  setCovers: (value: Cover[]) => void
  edit: () => void
}) {
  const { gallery, image, index, error } = proof
  const total = gallery?.layout.pages.length ?? 0
  const height = gallery?.layout.pages[index].height ?? 1
  const holder = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(0)
  const [ghost, mark] = useState<Cover>()
  const active = useRef<{ id: number; origin: Point } | undefined>(undefined)
  const ink = palettes[gallery?.layout.style.paper ?? 'jade'].text
  const pageMarks = covers.filter((item) => item.page === index)
  useEffect(() => {
    if (holder.current) holder.current.scrollTo({ left: 0, top: 0 })
    active.current = undefined
    mark(undefined)
  }, [gallery, index])
  function scale(next: number) {
    const node = holder.current
    if (!node) return
    const currentWidth = node.querySelector('.lypic-bitmap')?.getBoundingClientRect().width || 1
    const ratio = (node.scrollTop + node.clientHeight / 2) / ((currentWidth * height) / width)
    const atTop = node.scrollTop < 15
    setZoom(next)
    requestAnimationFrame(() => {
      if (!holder.current) return
      const revised = node.querySelector('.lypic-bitmap')?.getBoundingClientRect().width || 1
      node.scrollTop = atTop ? 0 : (ratio * revised * height) / width - node.clientHeight / 2
      node.scrollLeft = 0
    })
  }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!draw || !image || active.current || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    active.current = { id: e.pointerId, origin: point(e, height) }
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (active.current?.id !== e.pointerId) return
    mark(coverArea(active.current.origin, point(e, height), height, index))
  }
  function end(e: PointerEvent<HTMLDivElement>, cancel = false) {
    if (active.current?.id !== e.pointerId) return
    const { origin } = active.current
    active.current = undefined
    mark(undefined)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (!cancel && draw && image) {
      const to = point(e, height)
      if (Math.abs(origin.x - to.x) < 4 || Math.abs(origin.y - to.y) < 4) return
      setDraw(false)
      setCovers([...covers, coverArea(origin, to, height, index)])
    }
  }
  function undo() {
    const last = pageMarks.at(-1)
    if (last) setCovers(covers.filter((item) => item !== last))
    setDraw(false)
  }
  return (
    <section className="lypic-proof" aria-label="实际成图">
      <div className="lypic-bar">
        {total > 1 ? (
          <div className="lypic-nav">
            <IconButton
              label="上一张"
              icon={ArrowLeft}
              size={16}
              onClick={() => change(index - 1)}
              disabled={!index || draw}
            />
            <select
              aria-label="查看第几张"
              disabled={draw}
              value={index}
              onChange={(e) => change(Number(e.target.value))}
            >
              {gallery?.layout.pages.map((_, i) => (
                <option value={i} key={i}>
                  {i + 1} / {total}
                </option>
              ))}
            </select>
            <IconButton
              label="下一张"
              icon={ArrowRight}
              size={16}
              onClick={() => change(index + 1)}
              disabled={index + 1 >= total || draw}
            />
          </div>
        ) : (
          <b>成图预览</b>
        )}
        {gallery && (
          <small>
            {width} × {height} px
          </small>
        )}
      </div>
      <div className="lypic-viewport" ref={holder} tabIndex={0} aria-label="可滚动的 PNG 图片">
        {error ? (
          <div className="lypic-notice">
            <b role="alert">{error}</b>
            <button className="btn sm" onClick={edit}>
              检查摘录
            </button>
            <button className="text-btn" onClick={proof.retry}>
              重新生成
            </button>
          </div>
        ) : gallery ? (
          <div
            className="lypic-bitmap"
            data-painting={draw}
            style={{ width: zoom ? Math.round(width * zoom) : '100%', aspectRatio: width + '/' + height }}
            onPointerDown={begin}
            onPointerMove={drag}
            onPointerUp={(e) => end(e)}
            onPointerCancel={(e) => end(e, true)}
            onContextMenu={(e) => e.preventDefault()}
          >
            {image ? (
              <img src={image.url} alt={'灵元摘录 PNG，第 ' + (index + 1) + ' 张'} draggable={false} />
            ) : (
              <span role="status" className="lypic-progress-image">
                <Spinner />
                更新成图
              </span>
            )}
            {ghost && (
              <i
                aria-hidden
                style={{
                  left: (ghost.x / width) * 100 + '%',
                  top: (ghost.y / height) * 100 + '%',
                  width: (ghost.w / width) * 100 + '%',
                  height: (ghost.h / height) * 100 + '%',
                  background: ink,
                }}
              />
            )}
          </div>
        ) : (
          <div className="lypic-notice" role="status">
            <Spinner />
            正在本机排版
          </div>
        )}
      </div>
      {draw && <p className="lypic-brush-hint">按住并拖出遮盖框。松开后可继续滚动。</p>}
      <div className="lypic-tools">
        <div className="lypic-nav">
          <button
            type="button"
            title={zoom ? '适合宽度' : '以 100% 像素查看'}
            aria-label={zoom ? '适合宽度' : '查看原尺寸'}
            onClick={() => scale(zoom ? 0 : 1)}
            disabled={!image || draw}
          >
            {zoom ? <Maximize2 size={15} /> : <ZoomIn size={15} />}
            {zoom ? '适宽' : '100%'}
          </button>
          {zoom > 0 && (
            <IconButton
              label={zoom > 0.66 ? '缩小图片' : '放大图片'}
              icon={zoom > 0.66 ? ZoomOut : ZoomIn}
              size={15}
              onClick={() => scale(zoom > 0.66 ? 0.6 : 1)}
              disabled={!image || draw}
            />
          )}
        </div>
        <div className="lypic-nav">
          <button type="button" aria-pressed={draw} onClick={() => setDraw(!draw)} disabled={!image}>
            {draw ? <Check size={15} /> : <RectangleHorizontal size={15} />}
            {draw ? '结束画框' : '画框遮盖'}
          </button>
          <IconButton
            label="撤销本页最后一个遮盖框"
            icon={Undo2}
            size={16}
            disabled={!pageMarks.length || !image}
            onClick={undo}
          />
        </div>
      </div>
    </section>
  )
}

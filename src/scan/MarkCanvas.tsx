import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Minus, Plus, TriangleAlert } from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import type { Point, ScanMark, ScanPage } from './contract'
import { renderScan } from './images'
import { hitMark, paintMarks, rectangle } from './marks'
import { useImageGesture } from './use-image-gesture'

export type Mode = 'mask' | 'ink' | 'erase' | 'inspect'
export type Pen = { color: string; width: number }
type Props = {
  scope: string
  page: ScanPage
  marks: ScanMark[]
  mode: Mode
  pen: Pen
  change: (marks: ScanMark[]) => void
}
type Gesture = {
  anchor: Point
  width: number
  height: number
  mark?: ScanMark
  erase?: number
}
function rounded(p: Point) {
  return { x: Math.round(p.x * 1e5) / 1e5, y: Math.round(p.y * 1e5) / 1e5 }
}

function DrawingSurface({
  bitmap,
  mode,
  pen,
  marks,
  change,
}: Omit<Props, 'scope' | 'page'> & { bitmap: ImageBitmap }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const current = useRef<Gesture | null>(null)
  const frame = useRef<number | null>(null)
  function paint() {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.drawImage(bitmap, 0, 0)
    if (mode === 'inspect') return
    const draft = current.current?.mark
    paintMarks(ctx, draft ? [...marks, draft] : marks)
  }
  function refresh() {
    if (frame.current === null)
      frame.current = requestAnimationFrame(() => {
        frame.current = null
        paint()
      })
  }
  useLayoutEffect(() => {
    paint()
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }, [marks, bitmap, mode])
  function begin(at: Point, width: number, height: number) {
    const anchor = rounded(at)
    const drag: Gesture = { anchor, width, height }
    if (mode === 'ink') drag.mark = { kind: 'ink', ...pen, points: [anchor] }
    if (mode === 'erase') drag.erase = hitMark(marks, anchor, width, height)
    current.current = drag
    refresh()
  }
  function move(at: Point) {
    const gesture = current.current
    if (!gesture) return
    const { anchor, width, height, mark } = gesture
    const p = rounded(at)
    if (mode === 'mask') {
      const valid = Math.abs(p.x - anchor.x) * width >= 2 && Math.abs(p.y - anchor.y) * height >= 2
      gesture.mark = valid ? rectangle(anchor, p) : undefined
    } else if (mark?.kind === 'ink') {
      const prev = mark.points[mark.points.length - 1]
      if (Math.hypot((prev.x - p.x) * width, (prev.y - p.y) * height) < 0.35) return
      mark.points.push(p)
    } else if (mode === 'erase' && Math.hypot((anchor.x - p.x) * width, (anchor.y - p.y) * height) > 12) {
      gesture.erase = undefined
    }
    refresh()
  }
  function end(commit: boolean) {
    const gesture = current.current
    current.current = null
    if (commit && gesture?.mark) change([...marks, gesture.mark])
    else if (commit && gesture?.erase !== undefined && gesture.erase >= 0) {
      change(marks.filter((_, i) => i !== gesture.erase))
    }
    refresh()
  }
  const { host, rect, zoom, scale, handlers } = useImageGesture(bitmap, {
    draw: mode === 'inspect' ? undefined : { begin, move, end },
  })
  return (
    <>
      <div
        className="lys-viewport"
        data-scan-draw={mode}
        data-zoomed={scale > 1}
        ref={host}
        {...handlers}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="lys-paper" style={rect}>
          <canvas
            width={bitmap.width}
            height={bitmap.height}
            ref={canvas}
            aria-label={mode === 'inspect' ? '标记效果预览' : '页面标记画布'}
          />
        </div>
      </div>
      <div className="lys-zoom">
        <IconButton
          icon={Minus}
          label="缩小页面"
          size={16}
          onClick={() => zoom(scale / 1.4)}
          disabled={scale <= 1}
        />
        <button type="button" title="恢复整页" onClick={() => zoom(1)}>
          {Math.round(scale * 100)}%
        </button>
        <IconButton
          icon={Plus}
          label="放大页面"
          size={16}
          onClick={() => zoom(scale * 1.4)}
          disabled={scale >= 6}
        />
      </div>
    </>
  )
}

export function MarkCanvas({ scope, page, marks, ...props }: Props) {
  const [bitmap, show] = useState<ImageBitmap>()
  const [error, fail] = useState('')
  // The editable bitmap lives in this modal only. Never attach it as an <img> or create a public URL.
  // Inspect uses the same fully rendered pixels as the normal viewer.
  const applied = props.mode === 'inspect' ? marks : undefined
  useEffect(() => {
    const controller = new AbortController()
    let source: ImageBitmap | undefined
    void renderScan(scope, { ...page, marks: applied }, 'preview', controller.signal)
      .then((image) => createImageBitmap(image.blob))
      .then((data) => {
        if (controller.signal.aborted) return data.close()
        source = data
        show(data)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) fail(e instanceof Error ? e.message : '无法显示本页。')
      })
    return () => {
      controller.abort()
      source?.close()
    }
  }, [scope, page, applied])
  return (
    <div className="lys-canvas lys-mark-canvas">
      {bitmap ? (
        <DrawingSurface {...props} bitmap={bitmap} marks={marks} />
      ) : (
        <div className="lys-center">
          {error ? (
            <>
              <TriangleAlert size={17} />
              {error}
            </>
          ) : (
            <>
              <Spinner />
              正在准备页面
            </>
          )}
        </div>
      )}
    </div>
  )
}

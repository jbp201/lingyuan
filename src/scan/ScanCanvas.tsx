import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import { Maximize, Minus, Plus, TriangleAlert } from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import { clamp, imageVersion, moveCorner } from './geometry'
import { renderScan } from './images'
import { masked } from './marks'
import { useImageGesture } from './use-image-gesture'
import type { Quad, ScanPage } from './contract'

type Preview = { key: string; width: number; height: number; url: string }
export type CanvasActions = { reset: () => boolean }
type Props = {
  scope: string
  page: ScanPage
  crop: boolean
  change: (points: Quad) => void
  ref?: Ref<CanvasActions>
}

function usePreview(scope: string, page: ScanPage, crop: boolean) {
  const key = scope + '/' + page.id + '/' + (crop ? 'crop' + page.rotation : imageVersion(page))
  const [photo, show] = useState<Preview>()
  const [error, fail] = useState<{ key: string; message: string }>()
  useEffect(() => {
    const control = new AbortController()
    let url = ''
    void renderScan(scope, page, crop ? 'crop' : 'preview', control.signal)
      .then((result) => {
        if (control.signal.aborted) return
        url = URL.createObjectURL(result.blob)
        show({ key, width: result.width, height: result.height, url })
        fail(undefined)
      })
      .catch((problem: unknown) => {
        if (!control.signal.aborted)
          fail({ key, message: problem instanceof Error ? problem.message : '暂时无法显示扫描页。' })
      })
    return () => {
      control.abort()
      if (url) URL.revokeObjectURL(url)
    }
    // Only raster changes, not OCR text edits, need a new render.
  }, [key])
  return { photo: photo?.key === key ? photo : undefined, error: error?.key === key ? error.message : '' }
}

function CropOverlay({
  corners,
  active,
  change,
}: {
  corners: Quad
  active?: number
  change: (next: Quad) => void
}) {
  const points = corners.map((p) => `${p.x * 100},${p.y * 100}`)
  const handles = ['左上角', '右上角', '右下角', '左下角']
  return (
    <>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="lys-crop-outline" aria-hidden>
        <path fillRule="evenodd" d={`M0,0H100V100H0Z M${points.join('L')}Z`} />
        <polygon points={points.join(' ')} vectorEffect="non-scaling-stroke" />
      </svg>
      {corners.map((point, index) => (
        <button
          type="button"
          className="lys-corner"
          key={handles[index]}
          aria-label={handles[index]}
          title={`${handles[index]} · 可用方向键微调`}
          data-scan-corner={index}
          data-active={active === index}
          style={{ left: point.x * 100 + '%', top: point.y * 100 + '%' }}
          onKeyDown={(event) => {
            if (!event.key.startsWith('Arrow')) return
            event.preventDefault()
            const delta = event.shiftKey ? 0.001 : 0.005
            change(
              moveCorner(corners, index, {
                x:
                  point.x +
                  delta * (Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')),
                y: point.y + delta * (Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')),
              }),
            )
          }}
        >
          <i />
        </button>
      ))}
    </>
  )
}

function Viewport({ photo, page, crop, change, ref }: Omit<Props, 'scope'> & { photo: Preview }) {
  const { host, rect, scale, bounds, drag, zoom, reset, handlers } = useImageGesture(photo, {
    crop: crop ? { corners: page.corners, apply: change } : undefined,
  })
  useImperativeHandle(ref, () => ({ reset }))
  const point = drag?.corners[drag.index]
  const lensX = point ? rect.left + point.x * rect.width : 0
  const lensY = point ? rect.top + point.y * rect.height : 0
  return (
    <>
      <div
        ref={host}
        className="lys-viewport"
        data-zoomed={scale > 1}
        {...handlers}
        onDoubleClick={(event) => {
          if (!(event.target instanceof Element && event.target.closest('button'))) zoom(scale > 1 ? 1 : 2)
        }}
      >
        <div className="lys-paper" style={rect}>
          <img src={photo.url} alt={masked(page) ? '已遮挡扫描页' : page.name} draggable={false} />
          {crop && (
            <CropOverlay corners={drag?.corners ?? page.corners} active={drag?.index} change={change} />
          )}
        </div>
        {point && bounds.width > 140 && bounds.height > 150 && (
          <div
            className="lys-lens"
            aria-hidden
            style={{
              left: clamp(lensX - 50, 5, bounds.width - 105),
              top: clamp(lensY > 140 ? lensY - 134 : lensY + 36, 5, bounds.height - 105),
            }}
          >
            <img
              src={photo.url}
              alt=""
              draggable={false}
              style={{
                width: rect.width * 2.4,
                height: rect.height * 2.4,
                left: 50 - point.x * rect.width * 2.4,
                top: 50 - point.y * rect.height * 2.4,
              }}
            />
          </div>
        )}
      </div>
      <div className="lys-zoom">
        <IconButton
          icon={Minus}
          size={16}
          label="缩小"
          disabled={scale <= 1.001}
          onClick={() => zoom(scale / 1.3)}
        />
        <button type="button" title="恢复整页" onClick={() => zoom(1)}>
          {Math.round(scale * 100)}%
        </button>
        <IconButton
          icon={Plus}
          size={16}
          label="放大"
          disabled={scale >= 5.999}
          onClick={() => zoom(scale * 1.3)}
        />
        <i />
        <IconButton icon={Maximize} size={15} label="适合画布" onClick={() => zoom(1)} />
      </div>
    </>
  )
}

export function ScanCanvas({ scope, page, crop, change, ref }: Props) {
  const { photo, error } = usePreview(scope, page, crop)
  return (
    <div className="lys-canvas" data-scan-view={crop ? 'crop' : 'preview'}>
      {photo ? (
        <Viewport key={photo.key} ref={ref} photo={photo} page={page} crop={crop} change={change} />
      ) : (
        <div className="lys-center" role="status">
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

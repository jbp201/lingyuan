import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  Circle,
  Expand,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { useImageGesture } from '../scan/use-image-gesture'
import { Modal } from '../ui/primitives'
import type { Picture } from './photo-images'
import type { Batch } from './use-photo-batch'

export function useImageURL(photo: Picture | undefined) {
  const [url, set] = useState('')
  useLayoutEffect(() => {
    if (!photo) return
    const src = URL.createObjectURL(photo.preview)
    set(src)
    return () => URL.revokeObjectURL(src)
  }, [photo?.preview])
  return url
}

export function Zoom({
  photo,
  close,
  title = '照片预览',
}: {
  photo: Picture
  close: () => void
  title?: string
}) {
  const url = useImageURL(photo)
  const { host, rect, scale, zoom, reset, handlers } = useImageGesture(photo, {})
  return (
    <Modal
      title={title}
      close={close}
      extra="ly-photo-zoom"
      wide
      foot={
        <>
          <button type="button" aria-label="缩小" disabled={scale <= 1} onClick={() => zoom(scale / 1.6)}>
            <Minus />
          </button>
          <button type="button" onClick={() => reset()}>
            <RotateCcw size={17} />
            还原
          </button>
          <button type="button" aria-label="放大" disabled={scale >= 6} onClick={() => zoom(scale * 1.6)}>
            <Plus />
          </button>
        </>
      }
    >
      <div className="ly-photo-pan" ref={host} {...handlers} onDoubleClick={() => zoom(scale > 1 ? 1 : 2)}>
        {url && <img src={url} draggable={false} alt="照片细节" style={rect} />}
      </div>
    </Modal>
  )
}

export function PhotoPreview({ batch, expand }: { batch: Batch; expand: () => void }) {
  const { photo, review, busy, toggle, photos, list, index, select } = batch
  const url = useImageURL(photo)
  const rail = useRef<HTMLDivElement>(null)
  const pageWidth = useRef(0)
  const order = list.map((item) => item.id).join('/')
  // Use native horizontal snapping for continuous touch, momentum and reversal.
  // When the strip, OCR or resize changes the active photo, line up the same
  // picture. Do not snap back when a finger is still moving between pages.
  useLayoutEffect(() => {
    const box = rail.current
    if (!box || index < 0) return
    const align = () => {
      const width = (pageWidth.current = box.clientWidth)
      if (!width) return
      box.scrollLeft = index * width
    }
    if (
      busy ||
      box.clientWidth !== pageWidth.current ||
      Math.round(box.scrollLeft / box.clientWidth) !== index
    )
      align()
    const watcher = new ResizeObserver(() => {
      if (box.clientWidth !== pageWidth.current) align()
    })
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [index, order, !!busy, !!url])
  if (!photo || !url) return null
  return (
    <div className="ly-photo-stage" data-many={list.length > 1}>
      <div
        ref={rail}
        className="ly-photo-pages"
        data-locked={!!busy || list.length === 1}
        onScroll={(e) => {
          const box = e.currentTarget
          // Rotation can emit a scroll with the old offset before ResizeObserver.
          if (busy || !box.clientWidth || box.clientWidth !== pageWidth.current) return
          const at = Math.round(box.scrollLeft / box.clientWidth)
          if (at !== index && list[at]) select(list[at].id)
        }}
      >
        {list.map((item, i) => (
          <button
            key={item.id}
            className="ly-photo-frame"
            type="button"
            aria-label="放大查看照片"
            aria-hidden={i !== index}
            inert={i !== index}
            disabled={!!busy}
            onClick={() => {
              if (i === index) expand()
            }}
          >
            <img src={i === index ? url : item.thumb} draggable={false} alt="准备使用的照片" />
            {list.length === 1 && (
              <span className="ly-photo-floating">
                <Expand size={18} />
              </span>
            )}
          </button>
        ))}
      </div>
      {list.length > 1 && (
        <span
          className="ly-photo-index"
          role="status"
          aria-atomic="true"
          aria-label={`第 ${index + 1} 张，共 ${list.length} 张`}
        >
          {index + 1} / {list.length}
        </span>
      )}
      {list.length > 1 && (
        <button type="button" className="ly-photo-enlarge" disabled={!!busy} onClick={expand}>
          <Expand size={16} />
          放大
        </button>
      )}
      {!review && !busy && (photos.length > 1 || !photo.selected) && (
        <button
          className="ly-photo-select ly-photo-floating"
          aria-pressed={photo.selected}
          aria-label={photo.selected ? '已选用' : '选用这张'}
          type="button"
          onClick={toggle}
        >
          {photo.selected ? <Check size={17} /> : <Circle size={16} />}
          <span>{photo.selected ? '已选用' : '选用这张'}</span>
        </button>
      )}
    </div>
  )
}

export function Filmstrip({ batch }: { batch: Batch }) {
  const { photo, list, index, select, busy, review } = batch
  const rail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = rail.current
    const focus = el?.children[index] as HTMLElement | undefined
    if (el && focus) el.scrollLeft = focus.offsetLeft - (el.clientWidth - focus.offsetWidth) / 2
  }, [index, list.length])
  if (list.length < 2) return null
  const all = batch.chosen.length === list.length
  return (
    <div className="ly-photo-rail">
      {!review && (
        <button
          type="button"
          className="ly-strip-move"
          aria-label="前移"
          title="前移"
          disabled={!!busy || !index}
          onClick={() => batch.move(-1)}
        >
          <ArrowLeft size={18} />
        </button>
      )}
      <div
        className="ly-photo-strip"
        aria-label={review ? '逐张核对' : '照片顺序'}
        role="group"
        ref={rail}
        onKeyDown={(e) => {
          const to =
            e.key === 'ArrowLeft'
              ? index - 1
              : e.key === 'ArrowRight'
                ? index + 1
                : e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? list.length - 1
                    : -1
          if (!list[to] || busy) return
          e.preventDefault()
          select(list[to].id)
          ;(rail.current?.children[to] as HTMLElement)?.focus({ preventScroll: true })
        }}
      >
        {list.map((item, i) => {
          const state = review
            ? item.checked
              ? '已核对'
              : item.issue
                ? '需重试'
                : item.words?.trim()
                  ? '待核对'
                  : '待填写'
            : item.selected
              ? '已选用'
              : '未选用'
          return (
            <button
              key={item.id}
              type="button"
              disabled={!!busy}
              tabIndex={i === index ? 0 : -1}
              aria-current={item === photo}
              aria-label={'第 ' + (i + 1) + ' 张，' + state}
              data-skip={!item.selected}
              onClick={() => select(item.id)}
            >
              <img src={item.thumb} alt="" draggable={false} />
              <span>{i + 1}</span>
              {(review ? item.checked : item.selected) ? (
                <i>
                  <Check size={13} strokeWidth={2.8} />
                </i>
              ) : review && item.issue ? (
                <i className="ly-photo-notice">!</i>
              ) : null}
            </button>
          )
        })}
      </div>
      {!review && (
        <button
          type="button"
          className="ly-strip-move"
          aria-label="后移"
          title="后移"
          disabled={!!busy || index === list.length - 1}
          onClick={() => batch.move(1)}
        >
          <ArrowRight size={18} />
        </button>
      )}
      {!review && list.length > 4 && (
        <button type="button" className="ly-photo-all" disabled={!!busy} onClick={batch.toggleAll}>
          <CheckCheck size={18} />
          {all ? '全不选' : '全选'}
        </button>
      )}
    </div>
  )
}

import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Crop, Expand, RotateCcw } from 'lucide-react'
import { safeError } from '../core/app'
import { formatBytes } from '../shared/lan'
import type { Picture } from '../mobile/photo-images'
import PhotoRegion from '../mobile/PhotoRegion'
import { useImageURL, Zoom } from '../mobile/PhotoPreview'
import { Spinner } from '../ui/primitives'
import { processRegion, type Loaded } from './copy'
import '../mobile/camera.css'
import './images.css'

type Action = (image: Picture, signal: AbortSignal) => Promise<void>
type Props = {
  data: Loaded
  accept: Action
  button: string
  copy?: Action
  blocked?: boolean
}

export default function Review({ data, accept, copy, button, blocked }: Props) {
  const [photo, select] = useState(data.original)
  const [shown, seen] = useState('')
  const [mode, open] = useState<'crop' | 'zoom' | 'original'>()
  const [error, fail] = useState('')
  const [busy, wait] = useState('')
  const active = useRef<AbortController | null>(null)
  const url = useImageURL(photo)
  const changed = photo !== data.original
  const full = photo.width === data.width && photo.height === data.height
  const tiny = Math.min(photo.width, photo.height) < 16
  const waiting = !!busy || !!blocked || shown !== photo.id
  useLayoutEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  function stop() {
    active.current?.abort()
    active.current = null
    wait('')
  }
  function display(next: Picture) {
    seen('')
    fail('')
    select(next)
  }
  async function run(label: string, task: Action) {
    if (active.current || blocked) return
    const op = (active.current = new AbortController())
    fail('')
    wait(label)
    try {
      await task(photo, op.signal)
    } catch (e) {
      if (!op.signal.aborted) fail(safeError(e))
    } finally {
      if (active.current === op) {
        active.current = null
        wait('')
      }
    }
  }
  function useRegion(region: Picture) {
    void run('正在生成选区副本', async (_, signal) => {
      const next = await processRegion(region, signal)
      signal.throwIfAborted()
      display(next)
    })
  }
  const subject = (photo.cropped ? '选区' : '整图') + (photo.masked ? ' · 已遮挡' : '')
  const showOriginal = mode === 'original'
  return (
    <div className="ly-image-review">
      <button
        type="button"
        className="ly-image-surface"
        aria-label="放大核对副本"
        disabled={waiting}
        onClick={() => open('zoom')}
      >
        {url && (
          <img
            key={photo.id}
            src={url}
            alt={subject + '副本'}
            draggable={false}
            data-tiny={Math.max(photo.width, photo.height) < 128}
            onLoad={() => seen(photo.id)}
            onError={() => fail('无法显示副本，请重新选择。')}
          />
        )}
        <span>
          <Expand size={17} />
        </span>
      </button>
      <div className="ly-image-description">
        <b>{subject}</b>
        <span>
          {photo.width} × {photo.height} · {photo.preview.type === 'image/png' ? 'PNG' : 'JPEG'} ·{' '}
          {formatBytes(photo.preview.size)}
        </span>
      </div>
      <div className="ly-image-options">
        {!tiny && (
          <button className="btn sm" type="button" disabled={waiting} onClick={() => open('crop')}>
            <Crop size={15} />
            裁切与遮挡
          </button>
        )}
        {changed ? (
          <button
            className="text-btn"
            type="button"
            disabled={waiting}
            onClick={() => display(data.original)}
          >
            <RotateCcw size={15} />
            还原
          </button>
        ) : (
          !full && (
            <button className="text-btn" type="button" disabled={waiting} onClick={() => open('original')}>
              查看原图
            </button>
          )
        )}
      </div>
      <small>
        {tiny ? '短边不足 16 像素，暂不裁切。' : null}
        {photo.masked
          ? '已将遮挡合入副本，请放大检查边缘。'
          : !full && !changed
            ? '已缩小整图。需要看清小字时可从原图裁切。'
            : null}
        透明处用白色填充。副本不含原文件名、路径与拍摄信息。
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="ly-image-actions">
        {busy ? (
          <>
            <span role="status">
              <Spinner />
              {busy}
            </span>
            <button type="button" className="text-btn" onClick={stop}>
              停止
            </button>
          </>
        ) : (
          <>
            {copy && (
              <button
                type="button"
                className="btn"
                disabled={waiting}
                onClick={() => void run('核对图片', copy)}
              >
                <Copy size={16} />
                复制图片
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={waiting}
              onClick={() => void run('核对图片', accept)}
            >
              {button}
            </button>
          </>
        )}
      </div>
      {mode &&
        createPortal(
          mode === 'crop' ? (
            <PhotoRegion
              inDraft
              multi={false}
              photo={photo}
              apply={useRegion}
              close={() => open(undefined)}
            />
          ) : (
            <Zoom
              title={showOriginal ? '原图 · 本机查看' : '核对' + subject + '副本'}
              close={() => open(undefined)}
              photo={
                showOriginal
                  ? {
                      ...data.original,
                      preview: data.original.source,
                      width: data.width,
                      height: data.height,
                    }
                  : photo
              }
            />
          ),
          document.body,
        )}
    </div>
  )
}

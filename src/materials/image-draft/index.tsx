import { useLayoutEffect, useRef, useState } from 'react'
import { Crop, Expand, RotateCw, ScanText, Undo2 } from 'lucide-react'
import { safeError, toast } from '../../core/app'
import type { Attachment } from '../../core/types'
import { base64Decode, formatBytes } from '../../shared/lan'
import { platform } from '../../platform'
import { Modal, Spinner } from '../../ui/primitives'
import MaterialPreview from '../../ui/MaterialPreview'
import PhotoRegion from '../../mobile/PhotoRegion'
import { useImageURL, Zoom } from '../../mobile/PhotoPreview'
import { picture, pictureMaterials, readPicture, type Picture } from '../../mobile/photo-images'
import { current, replaceImage, type Target } from './target'
import '../../mobile/camera.css'
import './image.css'

function source(file: Attachment) {
  const data = file.image ?? ''
  const prefix = /^data:(image\/(?:png|jpeg|gif|webp));base64,/i.exec(data)
  if (!prefix || data.length > 12 * 1024 * 1024) throw Error('暂时无法处理这张图片。')
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = base64Decode(data.slice(prefix[0].length))
  } catch {
    throw Error('图片数据不完整，请重新添加。')
  }
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw Error('请选择 8 MB 以内的图片。')
  return new File([bytes], '草稿图片', { type: prefix[1] })
}

export default function DraftImage({ target, close }: { target: Target; close: () => void }) {
  const { file, attachments, index } = target
  const [photo, setPhoto] = useState<Picture>()
  const [review, setReview] = useState<Attachment>()
  const [mode, open] = useState<'region' | 'zoom'>()
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const operation = useRef<AbortController | null>(null)
  const changed = !!(photo?.cropped || photo?.masked || photo?.rotation)
  const url = useImageURL(changed ? photo : undefined)
  useLayoutEffect(() => () => operation.current?.abort(), [])

  function stop() {
    operation.current?.abort()
    operation.current = null
    wait('')
  }

  function commit(value: Attachment) {
    if (replaceImage(target, value)) {
      toast(value.image ? '已替换草稿图片。' : '已换成文字附件，这张图片不会随问题提交。')
      close()
    }
  }

  async function run(action: 'region' | 'zoom' | 'rotate' | 'ocr' | 'apply') {
    if (operation.current || !current(target)) return
    const task = (operation.current = new AbortController())
    const signal = task.signal
    wait(action === 'ocr' ? '正在本机识字' : '正在处理图片')
    fail('')
    try {
      if (action === 'rotate') {
        const next = await picture(photo?.source ?? source(file), signal, ((photo?.rotation ?? 0) + 1) % 4)
        if (current(target) && !signal.aborted)
          setPhoto({ ...next, cropped: photo?.cropped, masked: photo?.masked })
        return
      }
      const input = photo ?? (await picture(source(file), signal))
      signal.throwIfAborted()
      if (!current(target)) return
      if (!photo) setPhoto(input)
      if (action === 'region' || action === 'zoom') return open(action)
      if (action === 'ocr') {
        const text = await readPicture(input, signal)
        if (current(target) && !signal.aborted)
          setReview({
            id: file.id,
            kind: 'file',
            name: '图片文字.txt',
            text,
            size: new Blob([text]).size,
            reuse: false,
          })
      } else if (changed) {
        const others = attachments.filter((_, i) => i !== index)
        const [result] = await pictureMaterials([input], others, signal, () => {})
        if (!signal.aborted) commit(result)
      }
    } catch (e) {
      if (!signal.aborted && current(target)) fail(safeError(e))
    } finally {
      if (operation.current === task) {
        operation.current = null
        wait('')
      }
    }
  }

  if (!current(target)) return null
  return (
    <>
      {review ? (
        <MaterialPreview
          file={review}
          snapshot
          imageReview={() => open('zoom')}
          change={commit}
          close={() => setReview(undefined)}
        />
      ) : (
        <Modal
          extra="ly-material-view ly-draft-image"
          title="检查草稿图片"
          close={() => (busy ? stop() : close())}
          foot={
            busy ? (
              <>
                <span role="status">
                  <Spinner />
                  {busy}
                </span>
                <button type="button" className="btn" onClick={stop}>
                  停止
                </button>
              </>
            ) : changed ? (
              <>
                <button type="button" className="btn" onClick={close}>
                  取消
                </button>
                <button type="button" className="btn primary" onClick={() => void run('apply')}>
                  替换草稿图片
                </button>
              </>
            ) : undefined
          }
        >
          <div className="ly-material-head">
            <strong>{changed ? '待替换的图片' : file.name}</strong>
            <small>
              {attachments.length > 1
                ? '附件 ' + (index + 1) + ' / ' + attachments.length
                : !changed && formatBytes(file.size)}
            </small>
            {changed && (
              <button
                type="button"
                className="text-btn"
                disabled={!!busy}
                onClick={() => {
                  setPhoto(undefined)
                  fail('')
                }}
              >
                <Undo2 size={16} />
                还原
              </button>
            )}
          </div>
          <button
            type="button"
            className="ly-draft-picture"
            aria-label="放大查看图片"
            title="放大查看图片"
            onClick={() => void run('zoom')}
            disabled={!!busy}
          >
            <img
              src={changed ? url || undefined : file.image}
              alt={changed ? '将用于提问的图片' : file.name}
              draggable={false}
            />
            <span>
              <Expand size={17} />
            </span>
          </button>
          <div className="ly-draft-image-tools" role="group" aria-label="图片处理">
            <button type="button" disabled={!!busy} onClick={() => void run('region')}>
              <Crop />
              裁切与遮挡
            </button>
            {platform.recognizeText && (
              <button type="button" disabled={!!busy} onClick={() => void run('ocr')}>
                <ScanText />
                本机识字
              </button>
            )}
            <button
              type="button"
              title="向右旋转 90°"
              aria-label="向右旋转 90 度"
              disabled={!!busy}
              onClick={() => void run('rotate')}
            >
              <RotateCw />
            </button>
          </div>
          {error && (
            <p role="alert" className="alert-panel">
              {error}
            </p>
          )}
          <p className="footnote">
            {changed
              ? '确认后只替换这一份，原文件不变。'
              : platform.recognizeText
                ? '可以先裁切，再识别需要的文字。'
                : '此设备暂不支持本机识字，仍可编辑图片。'}
            替换图片会生成白底 JPG，动图只取首帧。
          </p>
        </Modal>
      )}
      {mode === 'region' && photo && (
        <PhotoRegion
          key={photo.id}
          photo={photo}
          multi={false}
          inDraft
          apply={setPhoto}
          close={() => open(undefined)}
        />
      )}
      {mode === 'zoom' && photo && (
        <Zoom photo={photo} title={review ? '识别用图' : '草稿图片预览'} close={() => open(undefined)} />
      )}
    </>
  )
}

import { useLayoutEffect, useRef, useState } from 'react'
import {
  Crop,
  Camera,
  Check,
  Copy,
  FileScan,
  ImagePlus,
  ImageUp,
  MessageSquare,
  RotateCw,
  ScanText,
  Trash2,
  Undo2,
} from 'lucide-react'
import { platform } from '../platform'
import { Confirm, Modal, Spinner } from '../ui/primitives'
import { usePhoto, type Frame } from './photo'
import { maxPhotos } from './photo-images'
import { Filmstrip, PhotoPreview, Zoom } from './PhotoPreview'
import { usePhotoBatch, type Batch } from './use-photo-batch'
import PhotoRegion from './PhotoRegion'
import './camera.css'

function Album({ batch, replace = false }: { batch: Batch; replace?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { photo, photos, ask, add } = batch
  const open = () => input.current?.click()
  const pick = () => {
    if (replace && photo?.words)
      ask({
        title: '更换这张照片？',
        detail: '选定新照片后，这一张和它的识别文字会被替换。',
        action: '选新照片',
        proceed: open,
      })
    else open()
  }
  return (
    <>
      <button type="button" onClick={pick} disabled={!replace && photos.length >= maxPhotos}>
        {replace ? <ImageUp /> : <ImagePlus />}
        {replace ? '换图' : photo ? '继续选图' : '从相册选择'}
      </button>
      <input
        type="file"
        ref={input}
        hidden
        multiple={!replace}
        accept="image/*"
        aria-label={replace ? '替换照片' : '从相册添加照片'}
        onClick={(e) => {
          e.currentTarget.value = ''
        }}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          add(files, replace)
        }}
      />
    </>
  )
}

function Tools({ batch, openRegion }: { batch: Batch; openRegion: () => void }) {
  const { photos, remove, rotate, shoot } = batch
  const group = photos.length > 1
  return (
    <div className="ly-photo-edit" role="group" aria-label="编辑当前照片" data-group={group}>
      <button type="button" aria-label="裁切与遮挡" onClick={openRegion}>
        <Crop />
        裁切遮挡
      </button>
      <button type="button" onClick={rotate} title="顺时针旋转 90°">
        <RotateCw />
        旋转
      </button>
      {platform.capturePage && (
        <button type="button" onClick={() => shoot(true)}>
          <Camera />
          重拍
        </button>
      )}
      <Album batch={batch} replace />
      {group && (
        <button type="button" onClick={remove}>
          <Trash2 />
          移除
        </button>
      )}
    </div>
  )
}

function Actions({ batch }: { batch: Batch }) {
  const { photos, chosen, finishImages, recognize, fresh } = batch
  const many = photos.length > 1
  const count = chosen.length
  const region = count === 1 && chosen[0].cropped
  const protectedPixels = chosen.some((item) => item.masked || item.cropped)
  const reason = batch.limit(count)
  if (!count)
    return (
      <p className="ly-photo-note" role="status">
        点照片左上角的圆圈选用，或先添加照片。
      </p>
    )
  return (
    <div className="ly-photo-actions">
      <button type="button" disabled={!!reason} onClick={() => finishImages(false)}>
        <MessageSquare />
        <span>
          {region ? '问这个局部' : many ? '加入 ' + count + ' 张图到草稿' : '问这张图'}
          <small className={reason || protectedPixels ? 'ly-photo-limit' : undefined}>
            {reason ||
              (protectedPixels
                ? batch.existing.length
                  ? '草稿原有 ' + batch.existing.length + ' 份材料会保留，发送前请核对。'
                  : count === 1
                    ? '只把处理后的图片加入草稿，发送前可核对。'
                    : '按当前勾选加入草稿，请核对每张图片。'
                : fresh
                  ? '放入新对话，保留原来的草稿'
                  : '放入当前草稿，发送后模型才能看到')}
          </small>
        </span>
      </button>
      {platform.recognizeText && (
        <button type="button" onClick={() => recognize()}>
          <ScanText />
          <span>
            {chosen.some((item) => item.words !== undefined) ? '继续核对文字' : '提取文字'}
            <small>{many ? '按选图顺序本机识别，逐张校对' : '本机识别，核对后只加入文字'}</small>
          </span>
        </button>
      )}
      <button type="button" onClick={() => finishImages(true)}>
        <FileScan />
        <span>
          扫描成文档<small>存为新扫描件，可裁剪、遮挡隐私或识表</small>
        </span>
      </button>
      <p className="ly-photo-note ly-photo-compact">
        {fresh ? '图片或文字放入新草稿，扫描在本机另存。' : '草稿需手动发送，扫描在本机另存。'}
      </p>
    </div>
  )
}

function Review({ batch }: { batch: Batch }) {
  const { photo, pending, edit, copy, recognize, existing, toggle, chosen } = batch
  if (!photo) return null
  const multi = chosen.length > 1
  const hasText = !!photo.words?.trim()
  return (
    <div className="ly-photo-copy">
      <div className="ly-photo-recheck">
        <button type="button" onClick={() => recognize(true)}>
          <ScanText size={17} />
          {hasText ? '重新识别' : '识别本张'}
        </button>
        {multi && (
          <button type="button" onClick={toggle}>
            略过这张
          </button>
        )}
        <button type="button" aria-live="polite" disabled={!hasText} onClick={() => void copy()}>
          {batch.copied ? <Check size={16} /> : <Copy size={16} />}
          {batch.copied ? '已复制' : batch.copyAll ? '复制全部' : multi ? '复制本张' : '复制'}
        </button>
      </div>
      {photo.issue && (
        <p className="alert-panel" role="alert">
          {photo.issue}
        </p>
      )}
      <textarea
        key={photo.id}
        aria-label="识别文字"
        value={photo.words ?? ''}
        placeholder={batch.busy ? '本机识字中…' : '可手动输入这张照片的文字'}
        onChange={(e) => edit(e.target.value)}
      />
      <p className="ly-photo-note">
        {batch.limit(1) ||
          (existing.length
            ? '这次只加文字。原草稿中的 ' + existing.length + ' 份材料会保留。'
            : '请核对姓名和数字。只加文字，不附图。')}
      </p>
      {multi && pending.some((item) => item.id !== photo.id) && !batch.busy && (
        <button className="text-btn" type="button" onClick={() => recognize()}>
          继续识别剩余 {pending.length} 张
        </button>
      )}
    </div>
  )
}

function Footer({ batch }: { batch: Batch }) {
  const { busy, photo, review, stop, back, shoot, chosen, next, finishReview } = batch
  if (busy)
    return (
      <div className="ly-photo-progress">
        <span role="status">
          <Spinner />
          {busy.label} {busy.total > 1 ? busy.at + ' / ' + busy.total : ''}
        </span>
        <button type="button" className="btn" onClick={stop}>
          停止
        </button>
      </div>
    )
  if (review)
    return (
      <>
        <button type="button" className="btn" onClick={back}>
          返回照片
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!photo?.words?.trim() || (!next && !!batch.limit(1))}
          onClick={finishReview}
        >
          {next ? '核对下一张' : chosen.length === 1 ? '只用文字提问' : '只加文字到草稿'}
        </button>
      </>
    )
  return (
    <>
      {platform.capturePage && (
        <button type="button" disabled={batch.photos.length >= maxPhotos} onClick={() => shoot()}>
          <Camera />
          {photo ? '再拍一张' : '再次拍照'}
        </button>
      )}
      <Album batch={batch} />
    </>
  )
}

function Sheet({ frame }: { frame: Frame }) {
  const batch = usePhotoBatch(frame)
  const {
    photo,
    list,
    index,
    busy,
    review,
    chosen,
    photos,
    back,
    problem,
    removed,
    restore,
    question,
    ask,
  } = batch
  const [zoom, expand] = useState(false)
  const [region, openRegion] = useState(false)
  const alert = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (problem) alert.current?.scrollIntoView({ block: 'nearest' })
  }, [problem])
  const count = photos.length
  const title = review
    ? '核对文字' + (list.length > 1 ? ' · ' + (index + 1) + ' / ' + list.length : '')
    : count > 1
      ? '整理照片 · 已选 ' + chosen.length + ' / ' + count + ' 张'
      : photo
        ? '这张照片怎么用？'
        : '选择图片'
  return (
    <>
      <Modal
        title={title}
        close={back}
        extra={'ly-photo-sheet' + (review ? ' ly-photo-review' : '') + (count > 1 ? ' ly-photo-many' : '')}
        foot={<Footer batch={batch} />}
      >
        {problem && (
          <p className="alert-panel" role="alert" ref={alert}>
            {problem}
          </p>
        )}
        {photo && (
          <>
            <PhotoPreview batch={batch} expand={() => expand(true)} />
            <Filmstrip batch={batch} />
            <div className="ly-photo-content" inert={!!busy}>
              {review ? (
                <Review batch={batch} />
              ) : (
                <>
                  <Tools batch={batch} openRegion={() => openRegion(true)} />
                  {removed && (
                    <button type="button" className="ly-photo-undo" onClick={restore}>
                      <Undo2 size={16} />
                      撤销移除第 {removed.at + 1} 张
                    </button>
                  )}

                  <Actions batch={batch} />
                </>
              )}
            </div>
          </>
        )}
      </Modal>
      {region && photo && (
        <PhotoRegion
          key={photo.id}
          photo={photo}
          multi={count > 1}
          close={() => openRegion(false)}
          apply={(result, only) => batch.applyRegion(photo, result, only)}
        />
      )}
      {zoom && photo && <Zoom photo={photo} close={() => expand(false)} />}
      {question && (
        <Confirm
          title={question.title}
          action={question.action}
          confirm={question.proceed}
          close={() => ask(undefined)}
        >
          {question.detail}
        </Confirm>
      )}
    </>
  )
}

export default function PhotoSheet() {
  const frame = usePhoto((s) => s.frame)
  return frame ? <Sheet key={frame.key} frame={frame} /> : null
}

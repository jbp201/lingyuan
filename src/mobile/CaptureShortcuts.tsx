import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  AudioLines,
  Camera,
  Image as PhotoIcon,
  Paperclip,
  ArrowUpRight,
  MonitorSmartphone,
  FileText,
  Presentation,
} from 'lucide-react'
import { go, newChat, warn } from '../core/app'
import { attachmentTypes, loadAttachments } from '../core/material'
import { platform } from '../platform'
import { photoTarget, presentPhotos, takePhoto, usePhoto, type PhotoTarget } from './photo'

export function AlbumInput({
  inputRef,
  camera,
  label,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  camera?: boolean
  label: string
}) {
  const pending = useRef<PhotoTarget | undefined>(undefined)
  useEffect(() => {
    const input = inputRef.current
    const clear = () => {
      pending.current = undefined
    }
    input?.addEventListener('cancel', clear)
    const release = usePhoto.subscribe(({ frame }, previous) => {
      if (input && previous.frame && !frame) input.value = ''
    })
    window.addEventListener('lingyuan:scope-leave', clear)
    return () => {
      clear()
      release()
      input?.removeEventListener('cancel', clear)
      window.removeEventListener('lingyuan:scope-leave', clear)
    }
  }, [inputRef])
  return (
    <input
      hidden
      type="file"
      ref={inputRef}
      accept="image/*"
      multiple={!camera}
      capture={camera ? 'environment' : undefined}
      aria-label={label}
      onClick={(e) => {
        e.currentTarget.value = ''
        pending.current = photoTarget()
        if (!pending.current) e.preventDefault()
      }}
      onChange={(e) => {
        const target = pending.current
        pending.current = undefined
        const files = Array.from(e.currentTarget.files ?? [])
        if (target && files.length) presentPhotos(target, files)
        if (!usePhoto.getState().frame) e.currentTarget.value = ''
      }}
    />
  )
}

export function CameraAction({ compact = false }: { compact?: boolean }) {
  const active = usePhoto((s) => s.capturing)
  const fallback = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        disabled={active}
        aria-label={compact ? '拍照提问' : '拍照'}
        title="拍照提问"
        className={compact ? 'icon-btn ly-mobile-camera' : ''}
        onClick={() => {
          if (platform.capturePage) void takePhoto()
          else fallback.current?.click()
        }}
      >
        <Camera size={compact ? 21 : 24} strokeWidth={1.75} />
        {!compact && <span>拍照</span>}
      </button>
      {!platform.capturePage && <AlbumInput inputRef={fallback} camera label="拍摄照片" />}
    </>
  )
}

export function CaptureShortcuts() {
  const gallery = useRef<HTMLInputElement>(null)
  const papers = useRef<HTMLInputElement>(null)
  const [busy, wait] = useState(false)
  return (
    <section className="ly-phone-quick" aria-label="手机快捷入口">
      <CameraAction />
      <button type="button" onClick={() => gallery.current?.click()}>
        <PhotoIcon size={23} />
        <span>相册</span>
      </button>
      <button type="button" disabled={busy} onClick={() => papers.current?.click()}>
        <Paperclip size={23} />
        <span>{busy ? '读取中' : '文件'}</span>
      </button>
      <button type="button" onClick={() => go('listen')}>
        <AudioLines size={24} />
        <span>录音</span>
      </button>
      <AlbumInput inputRef={gallery} label="选择相册里的图片" />
      <input
        hidden
        type="file"
        ref={papers}
        accept={attachmentTypes}
        multiple
        aria-label="手机添加文件"
        onChange={(e) => {
          const picked = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          if (picked.length) {
            wait(true)
            void loadAttachments(picked)
              .catch(warn)
              .finally(() => wait(false))
          }
        }}
      />
    </section>
  )
}

export function PhoneStarters() {
  return (
    <section className="ly-phone-starts" aria-label="试着开始">
      <button
        type="button"
        onClick={() =>
          newChat(
            '制作一份 4 页演示文稿，主题是「」，面向初次接触这个话题的同事。请包含封面、一个例子、三个步骤和行动小结。',
            { mode: 'auto' },
          )
        }
      >
        <Presentation />
        <span>做一份演示文稿</span>
        <ArrowUpRight />
      </button>
      <button
        type="button"
        onClick={() =>
          newChat('把下面的内容整理成一份 Word 文档，分清结论和下一步。\n\n', { mode: 'auto' })
        }
      >
        <FileText />
        <span>整理成 Word 文档</span>
        <ArrowUpRight />
      </button>
      <button type="button" onClick={() => go('link')}>
        <MonitorSmartphone />
        <span>接着做电脑上的任务</span>
        <ArrowUpRight />
      </button>
    </section>
  )
}

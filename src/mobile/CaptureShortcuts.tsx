import { useRef, useState } from 'react'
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
import { presentPhoto, takePhoto, usePhoto } from './photo'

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
      {!platform.capturePage && (
        <input
          type="file"
          ref={fallback}
          hidden
          capture="environment"
          accept="image/*"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) presentPhoto(file)
          }}
        />
      )}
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
      <input
        hidden
        type="file"
        ref={gallery}
        accept="image/*"
        aria-label="选择相册里的图片"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) presentPhoto(file)
        }}
      />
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

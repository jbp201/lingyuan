import { useLayoutEffect, useState } from 'react'
import { ArrowLeft, ChevronLeft, FolderOpen, PanelLeft, RefreshCw, X } from 'lucide-react'
import { safeError, toast, ui, useUI } from '../core/app'
import { selected } from '../core/material'
import { fileAccessName } from '../core/file-access'
import type { ProjectFile } from '../code/contracts'
import type { Picture } from '../mobile/photo-images'
import { canCopy, png } from '../share-pictures/delivery'
import { formatBytes } from '../shared/lan'
import { IconButton, Spinner } from '../ui/primitives'
import { bindImage, type ImageContext, type BoundImage } from './access'
import { imageType } from './paths'
import { clipboardPNG, imageCopy, loadImage, type Loaded } from './copy'
import Review from './Review'

type Props = {
  ctx: ImageContext
  file: ProjectFile
  split: boolean
  browsing: boolean
  blocked: boolean
  back: () => void
  close: () => void
  locate: () => void
  refresh: () => void
  toChat: () => void
}

export default function Pane({
  ctx,
  file,
  split,
  browsing,
  back,
  close,
  locate,
  refresh,
  blocked,
  toChat,
}: Props) {
  const [loaded, set] = useState<{ data: Loaded; ticket: BoundImage }>()
  const [error, fail] = useState('')
  const path = file.path
  const leaf = path.slice(path.lastIndexOf('/') + 1)
  useLayoutEffect(() => {
    const op = new AbortController()
    let unwatch: (() => void) | undefined
    function revoke() {
      op.abort()
      set(undefined)
      fail('对话、目录授权或文件状态已变化，请重新选择。')
    }
    const timer = setTimeout(async () => {
      try {
        const ticket = bindImage(ctx, file)
        unwatch = ticket.watch(revoke)
        const data = await loadImage(ticket, op.signal)
        op.signal.throwIfAborted()
        set({ ticket, data })
      } catch (e) {
        if (!op.signal.aborted) fail(safeError(e))
      }
    }, 0)
    return () => {
      clearTimeout(timer)
      unwatch?.()
      op.abort()
    }
  }, [ctx, file])
  async function verify(signal: AbortSignal) {
    if (!loaded) throw Error('请先重新选择项目图片。')
    try {
      await loaded.ticket.read(signal, loaded.data.version)
      signal.throwIfAborted()
      loaded.ticket.guard()
    } catch (e) {
      if (!signal.aborted) {
        set(undefined)
        fail(safeError(e))
      }
      throw e
    }
  }
  async function attach(view: Picture, signal: AbortSignal) {
    const draft = ui()
    let changed = false
    const unwatch = useUI.subscribe((s) => {
      if (
        s.draft !== draft.draft ||
        s.attachments !== draft.attachments ||
        s.activeDialog !== draft.activeDialog ||
        s.page !== draft.page ||
        s.thread !== draft.thread ||
        s.project !== draft.project
      )
        changed = true
    })
    try {
      const copy = await imageCopy(view, draft.attachments, signal)
      await verify(signal)
      signal.throwIfAborted()
      if (changed) throw Error('草稿已变化，请核对后再加入。')
      loaded!.ticket.guard()
      selected(copy)
    } finally {
      unwatch()
    }
    toast('图片副本已加入草稿，尚未发送。')
    close()
    toChat()
  }
  async function copy(view: Picture, signal: AbortSignal) {
    const data = await clipboardPNG(view, signal)
    await verify(signal)
    signal.throwIfAborted()
    loaded!.ticket.guard()
    await navigator.clipboard.write([new ClipboardItem({ [png]: data })])
    if (!signal.aborted) {
      loaded!.ticket.guard()
      toast('已复制预览中的图片。')
    }
  }
  return (
    <div className="lypf-document ly-image-pane">
      <header className="lypf-path">
        <IconButton
          label={!split ? '返回文件列表' : browsing ? '收起目录' : '显示目录'}
          icon={split ? PanelLeft : ChevronLeft}
          active={split && browsing}
          onClick={back}
        />
        <button
          type="button"
          className="lypf-path-label"
          title={path}
          aria-label={'在目录中定位 ' + path}
          onClick={locate}
        >
          <b dir="ltr">{leaf}</b>
          <small dir="ltr">
            {path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ctx.project.name}
          </small>
        </button>
        <IconButton label="关闭图片预览" icon={X} onClick={close} />
      </header>
      <section className="ly-image-body" aria-label="本机图片预览">
        {error ? (
          <div className="lypf-empty">
            <p role="alert">{error}</p>
            <button type="button" className="btn sm" disabled={blocked} onClick={refresh}>
              <RefreshCw size={15} />
              刷新目录
            </button>
            <button type="button" className="text-btn" onClick={close}>
              <ArrowLeft size={15} />
              返回文件列表
            </button>
          </div>
        ) : loaded ? (
          <>
            <div className="ly-image-local">
              <span>
                <FolderOpen size={15} />
                目录权限 · {fileAccessName(loaded.ticket.access)}
              </span>
              <b>图片只读</b>
            </div>
            <div className="ly-image-facts">
              原图 {loaded.data.width} × {loaded.data.height} · {imageType(path).toUpperCase()} ·{' '}
              {formatBytes(file.size)}
            </div>
            <Review
              data={loaded.data}
              button="加入草稿"
              blocked={blocked}
              accept={attach}
              copy={canCopy() ? copy : undefined}
            />
            <small>仅在本机预览。加入草稿后，你发送问题时才会把该副本交给所选模型。</small>
          </>
        ) : (
          <div className="lypf-empty" role="status">
            <Spinner />
            正在本机读取图片…
            <button type="button" className="text-btn" onClick={close}>
              停止
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

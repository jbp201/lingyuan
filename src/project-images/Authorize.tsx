import { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Eye, Image as ImageIcon } from 'lucide-react'
import type { Binding } from '../core/types'
import { fileAccessName } from '../core/file-access'
import { formatBytes } from '../shared/lan'
import type { Picture } from '../mobile/photo-images'
import { Modal, Spinner } from '../ui/primitives'
import type { BoundImage } from './access'
import { imageCopy, loadImage, type Loaded } from './copy'
import { imageType } from './paths'
import Review from './Review'
import './approval.css'

export type Approved = {
  version: string
  image: string
  width: number
  height: number
  cropped: boolean
  masked: boolean
}
type Offer = {
  ticket: BoundImage
  model: Binding
  folder: string
  reason: string
  number: number
  signal: AbortSignal
}
const clean = (name: string) => name.replace(/[\p{C}\u2028\u2029]/gu, ' ').trim()
function destination(model: Binding) {
  const route = model.route
  if (route.kind === 'station') return '当前站点'
  if (route.kind === 'deepseek') return 'DeepSeek 直连'
  try {
    return new URL(route.baseUrl).host || '自定义接口'
  } catch {
    return '自定义接口'
  }
}
function Decision({ offer, done }: { offer: Offer; done: (value?: Approved) => void }) {
  const { ticket, model, folder, reason, number, signal } = offer
  const { path, size } = ticket.file
  const label = clean(model.name)
  const id = clean(model.route.model)
  const includesModel = label.split(/\s+·\s+/u).some((part) => part.toLowerCase() === id.toLowerCase())
  const [data, loaded] = useState<Loaded>()
  const [error, fail] = useState('')
  const [reading, wait] = useState(false)
  const current = useRef(true)
  const job = useRef<AbortController | null>(null)
  useLayoutEffect(
    () => () => {
      current.current = false
      job.current?.abort()
    },
    [],
  )
  const leave = () => done()
  async function read() {
    if (reading || job.current || data || error || signal.aborted) return
    const op = (job.current = new AbortController())
    wait(true)
    try {
      ticket.guard()
      const snapshot = await loadImage(ticket, op.signal)
      if (!signal.aborted && current.current) loaded(snapshot)
    } catch {
      if (!signal.aborted && current.current)
        fail('无法确认图片的格式、尺寸或版本。本次不会提供图片，请返回项目文件核对。')
    } finally {
      if (current.current) {
        job.current = null
        wait(false)
      }
    }
  }
  async function allow(photo: Picture, step: AbortSignal) {
    if (!data || error || signal.aborted) return
    const version = data.version
    try {
      ticket.guard()
      const { image } = await imageCopy(photo, [], step)
      if (!image) throw Error()
      await ticket.read(step, version)
      if (!current.current || signal.aborted || step.aborted) return
      ticket.guard()
      done({
        version,
        image,
        width: photo.width,
        height: photo.height,
        cropped: !!photo.cropped,
        masked: !!photo.masked,
      })
    } catch {
      if (!step.aborted && !signal.aborted && current.current) {
        loaded(undefined)
        fail('图片或权限已变化，无法继续。本次未提供图片，请返回项目文件重新核对。')
      }
    }
  }
  return (
    <Modal
      title="模型申请查看项目图片"
      close={leave}
      extra="ly-look"
      wide={!!data}
      foot={
        <>
          {data && <small className="ly-look-to">接收方案 · {clean(model.name)}</small>}
          <button type="button" className="btn" onClick={leave}>
            取消
          </button>
          {!data && !error && (
            <button className="btn primary" type="button" onClick={() => void read()} disabled={reading}>
              {reading ? <Spinner /> : <Eye size={16} />}本机查看
            </button>
          )}
        </>
      }
    >
      <div className="ly-look-content">
        <div className="ly-look-destination">
          <b>{label}</b>
          <span>{includesModel ? destination(model) : id + ' · ' + destination(model)}</span>
        </div>
        <div className="ly-look-file">
          <ImageIcon size={17} />
          <div>
            <bdi dir="ltr">
              {clean(folder)} / {path}
            </bdi>
            <small>
              {imageType(path).toUpperCase()} · {formatBytes(size)}
              {data ? ' · ' + data.width + ' × ' + data.height : ''} · 目录权限{' '}
              {fileAccessName(ticket.access)}
            </small>
          </div>
        </div>
        <div className="ly-look-reason">
          <strong>模型说明</strong>
          <bdi>{reason}</bdi>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <>
            <p>
              本批第 {number} 张，最多 2 张。
              {data
                ? '仅向上方模型提供下图副本，用于下一次请求。请先检查可见内容。'
                : '先在本机核对，可裁切或遮挡。打开图片不会自动发送。'}
            </p>
            <small>请确认所选方案支持图片输入。发送后由模型服务处理，可能计费。取消不提供图片。</small>
            {data && <Review data={data} button="仅本次提供副本" accept={allow} />}
          </>
        )}
      </div>
    </Modal>
  )
}

/** A separate root keeps approval transient: no serialized screenshot in
 * chat, project activity, general approvals, sync offers or route state. */
export function ask(offer: Offer): Promise<Approved | undefined> {
  const { signal } = offer
  if (signal.aborted || document.hidden || !document.hasFocus() || document.querySelector('dialog[open]'))
    return Promise.resolve(undefined)
  offer.ticket.guard()
  return new Promise((resolve) => {
    let settled = false
    const container = document.createElement('div')
    const cancel = () => finish()
    const root = createRoot(container, { onUncaughtError: cancel })
    function finish(value?: Approved) {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', cancel)
      queueMicrotask(() => {
        try {
          root.unmount()
        } finally {
          container.remove()
          resolve(signal.aborted ? undefined : value)
        }
      })
    }
    document.body.append(container)
    signal.addEventListener('abort', cancel, { once: true })
    try {
      offer.ticket.guard()
      flushSync(() => root.render(<Decision offer={offer} done={finish} />))
    } catch {
      cancel()
    }
  })
}

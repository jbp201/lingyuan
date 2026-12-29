import { create } from 'zustand'
import { platform } from '../platform'
import { scope, ui, id, useStoreStatus } from '../core/app'

export type Frame = {
  key: string
  owner: string
  fresh: boolean
  page: string
  thread?: string
  file?: File
  issue?: string
}
export const usePhoto = create<{ frame?: Frame; capturing: boolean }>(() => ({ capturing: false }))
const set = usePhoto.setState
let revision = 0
window.addEventListener('lingyuan:scope-leave', () => {
  revision++
  set({ frame: undefined, capturing: false })
})

export function closePhoto() {
  revision++
  set({ frame: undefined, capturing: false })
}
function target(fresh = false): Frame {
  const { page, thread } = ui()
  return { key: id(), owner: scope(), fresh, page, thread }
}
function canContinue(frame: Frame, revisionAtStart: number) {
  return revisionAtStart === revision && frame.owner === scope() && useStoreStatus.getState().ready
}
export function presentPhoto(file: File, previous?: Frame) {
  if (file.size > 50 * 1024 * 1024) {
    set({ frame: { ...(previous ?? target()), issue: '图片超过 50 MB，请选择一张较小的图片。' } })
    return
  }
  set({ frame: { ...(previous ?? target()), key: id(), file, issue: undefined } })
}
async function foreground() {
  if (!document.hidden) return
  await new Promise<void>((resolve) => {
    const end = () => {
      if (!document.hidden) cancel()
    }
    const cancel = () => {
      document.removeEventListener('visibilitychange', end)
      window.removeEventListener('lingyuan:scope-leave', cancel)
      resolve()
    }
    document.addEventListener('visibilitychange', end)
    window.addEventListener('lingyuan:scope-leave', cancel)
  })
}
export async function takePhoto(fresh = false) {
  if (usePhoto.getState().capturing) return
  const frame = target(fresh)
  const pass = ++revision
  set({ capturing: true })
  try {
    if (document.hidden) await foreground()
    if (!canContinue(frame, pass) || document.hidden) return
    if (!platform.capturePage) throw Error('此设备没有相机入口，请改从相册选择。')
    const shot = await platform.capturePage()
    if (!canContinue(frame, pass)) return
    const file = new File([Uint8Array.from(shot.bytes)], shot.name || '相机照片.jpg', {
      type: 'image/jpeg',
    })
    presentPhoto(file, frame)
  } catch (e) {
    const code = (e as { code?: string })?.code
    if (
      !canContinue(frame, pass) ||
      code === 'CANCELLED' ||
      (e instanceof Error && e.message.includes('取消'))
    )
      return
    const issue =
      code === 'CAMERA_DENIED'
        ? '相机未获授权。可以从相册选图，或在系统设置里授权后再拍。'
        : code === 'NO_CAMERA' || code === 'CAMERA_UNAVAILABLE'
          ? '当前相机不可用，请从相册选择照片。'
          : '未能取得照片，请重试或从相册选择。'
    set({ frame: { ...frame, issue } })
  } finally {
    if (pass === revision) set({ capturing: false })
  }
}
export function photoShortcut() {
  return takePhoto(true)
}

export async function imageForChat(file: File): Promise<File> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('图片无法解码，请重试。')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (bytes) => (bytes ? resolve(bytes) : reject(Error('处理图片失败。'))),
        'image/jpeg',
        0.92,
      ),
    )
    return new File([blob], '对话照片.jpg', { type: blob.type })
  } finally {
    image.close()
  }
}

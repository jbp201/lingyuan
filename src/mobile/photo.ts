import { create } from 'zustand'
import { platform } from '../platform'
import { id, scope, toast, ui, useStoreStatus } from '../core/app'
import type { UiState } from '../core/types'

type Destination = Pick<UiState, 'page' | 'thread' | 'project' | 'draft' | 'attachments' | 'nextWorkspace'>
export type PhotoTarget = Destination & { owner: string; fresh: boolean; revision: number }
export type Frame = PhotoTarget & { key: string; takeFiles: () => File[]; issue?: string; camera?: boolean }
export const usePhoto = create<{ frame?: Frame; capturing: boolean }>(() => ({ capturing: false }))
const set = usePhoto.setState
let revision = 0

export function closePhoto() {
  revision++
  set({ frame: undefined, capturing: false })
}
window.addEventListener('lingyuan:scope-leave', closePhoto)

// Capture the destination *before* opening Android's picker. A new blank chat
// on the same page also gets a different attachments array.
export function photoTarget(fresh = false): PhotoTarget | undefined {
  const { frame, capturing } = usePhoto.getState()
  if (frame || capturing || !useStoreStatus.getState().ready) return
  const { page, thread, project, draft, attachments, nextWorkspace } = ui()
  return {
    owner: scope(),
    fresh,
    revision: ++revision,
    page,
    thread,
    project,
    draft,
    attachments,
    nextWorkspace,
  }
}

export function currentPhoto(target: PhotoTarget) {
  if (target.revision !== revision || target.owner !== scope() || !useStoreStatus.getState().ready)
    return false
  const state = ui()
  return (
    target.page === state.page &&
    target.thread === state.thread &&
    target.project === state.project &&
    target.draft === state.draft &&
    target.attachments === state.attachments &&
    target.nextWorkspace === state.nextWorkspace
  )
}

export function presentPhotos(target: PhotoTarget, files: File[], issue?: string, camera = false) {
  if (!currentPhoto(target)) {
    if (target.revision === revision && target.owner === scope())
      toast('对话或草稿已切换，照片没有加入。请在目标对话里重新选择。', 'alert')
    return
  }
  if (!files.length && !issue) return
  // Hand the initial files to the lazy sheet once. Removed or replaced photos
  // should not stay in the global store for the lifetime of the batch.
  const takeFiles = () => {
    const pending = files
    files = []
    return pending
  }
  set({ frame: { ...target, key: id(), takeFiles, issue, camera } })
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

export async function capturePhoto(): Promise<File | undefined> {
  if (!platform.capturePage) throw Error('此设备没有相机入口，请改从相册选择。')
  try {
    const shot = await platform.capturePage()
    return new File([Uint8Array.from(shot.bytes)], '相机照片.jpg', { type: 'image/jpeg' })
  } catch (e) {
    const code = (e as { code?: string })?.code
    if (code === 'CANCELLED' || (e instanceof Error && e.message.includes('取消'))) return
    throw Error(
      code === 'CAMERA_DENIED'
        ? '相机未获授权。可以从相册选图，或在系统设置里授权后再拍。'
        : code === 'NO_CAMERA' || code === 'CAMERA_UNAVAILABLE'
          ? '当前相机不可用，请从相册选择照片。'
          : '未能取得照片，请重试或从相册选择。',
    )
  }
}

export async function takePhoto(fresh = false) {
  const target = photoTarget(fresh)
  if (!target) return
  set({ capturing: true })
  try {
    if (document.hidden) await foreground()
    if (!currentPhoto(target) || document.hidden) return
    const file = await capturePhoto()
    if (file) presentPhotos(target, [file], undefined, true)
  } catch (e) {
    presentPhotos(target, [], e instanceof Error ? e.message : '请重试或从相册选择。')
  } finally {
    if (target.revision === revision) set({ capturing: false })
  }
}

export function photoShortcut() {
  return takePhoto(true)
}

import type { ProjectFile, WorkspaceProject } from '../code/contracts'
import type { CodeWorkspace } from '../code/workspace'
import { threadById, ui, useUI, useData, useStoreStatus } from '../core/app'
import { fileAccess } from '../core/file-access'
import { useCode } from '../core/workspace'
import { projectImage, imageLimit } from './paths'

export type ImageContext = { owner: string; thread: string; work: CodeWorkspace; project: WorkspaceProject }

export function listed(work: CodeWorkspace, project: WorkspaceProject, path: string) {
  const state = work.getState()
  if (
    !projectImage(path) ||
    project.kind !== 'desktop' ||
    state.opening ||
    work.assertCurrent(project.lease).id !== project.id
  )
    throw Error('请在已授权的本机文件夹里选择静态图片。')
  const item = state.images?.find((f) => f.path === path)
  if (!item || item.size <= 0 || item.size > imageLimit)
    throw Error('当前项目清单没有可查看的图片，请刷新目录。')
  return item
}

/** Capture the exact local identity. A round trip to another account,
 * thread, directory or permission state invalidates even a pending decode. */
export function bindImage(
  ctx: ImageContext,
  file: ProjectFile,
  active = () => ui().page === 'thread' && ui().thread === ctx.thread,
) {
  const { work, project, thread, owner } = ctx
  const session = useStoreStatus.getState()
  const source = threadById(thread)
  const access = fileAccess(source?.workspace?.access)
  let stale = false
  function guard() {
    const t = threadById(thread)
    const current = useCode.getState()
    if (
      stale ||
      !session.ready ||
      useStoreStatus.getState() !== session ||
      session.scope !== owner ||
      current.owner !== owner ||
      current.workspace !== work ||
      document.hidden ||
      !active() ||
      !source ||
      !t ||
      t.origin ||
      t.archived ||
      t.sourceUnavailable ||
      t.created !== source.created ||
      t.workspace?.id !== project.id ||
      t.project !== source.project ||
      t.private !== source.private ||
      fileAccess(t.workspace.access) !== access
    )
      throw Error('原对话、账号或目录授权已变化，请重新选择图片。')
    const found = listed(work, project, file.path)
    if (found.size !== file.size || found.modified !== file.modified)
      throw Error('文件清单已变化，请重新选择图片。')
  }
  function watch(stop: () => void) {
    function leave() {
      if (stale) return
      stale = true
      stop()
    }
    function check() {
      try {
        guard()
      } catch {
        leave()
      }
    }
    const unsub = [
      useStoreStatus.subscribe(check),
      useData.subscribe(check),
      useUI.subscribe(check),
      useCode.subscribe(check),
      work.subscribe(check),
    ]
    document.addEventListener('visibilitychange', check)
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    check()
    return () => {
      unsub.forEach((remove) => remove())
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }
  async function read(signal: AbortSignal, version?: string) {
    signal.throwIfAborted()
    guard()
    const value = await work.readImage(file.path, project.lease, version)
    signal.throwIfAborted()
    guard()
    if (
      value.size !== file.size ||
      value.modified !== file.modified ||
      !value.version ||
      (version !== undefined && value.version !== version)
    )
      throw Error('图片已更新，请刷新目录并重新选择。')
    return value
  }
  guard()
  return { guard, watch, read, file, access }
}
export type BoundImage = ReturnType<typeof bindImage>

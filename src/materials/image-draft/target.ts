import { show, threadById, ui, useData, useStoreStatus, useUI } from '../../core/app'
import type { Attachment } from '../../core/types'

// Only the composer chip can issue this exact draft slot. Never locate an
// image in a different draft by its name, bytes, or a reused attachment ID.
export function imageTarget(file: Attachment) {
  const session = useStoreStatus.getState()
  const { page, thread, project, nextWorkspace, attachments } = ui()
  const item = thread ? threadById(thread) : undefined
  const index = attachments.indexOf(file)
  if (
    !session.ready ||
    !file.image ||
    file.analysis ||
    file.work ||
    file.sourceVersion ||
    file.evidence ||
    !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(file.image) ||
    !(page === 'home' ? !thread : page === 'thread' && item && !item.origin && !item.sourceUnavailable) ||
    index < 0 ||
    attachments.some((a, i) => i !== index && a.id === file.id)
  )
    return
  return {
    session,
    page,
    thread,
    project,
    nextWorkspace,
    created: item?.created,
    attachments,
    index,
    file,
    image: file.image,
    stale: false,
  }
}

export type Target = NonNullable<ReturnType<typeof imageTarget>>

export function current(t: Target) {
  if (t.stale || useStoreStatus.getState() !== t.session || t.image !== t.file.image) return false
  const s = ui()
  if (
    s.page !== t.page ||
    s.thread !== t.thread ||
    s.project !== t.project ||
    s.nextWorkspace !== t.nextWorkspace ||
    s.attachments !== t.attachments ||
    s.attachments[t.index] !== t.file
  )
    return false
  if (!t.thread) return true
  const item = threadById(t.thread)
  return !!item && item.created === t.created && !item.origin && !item.sourceUnavailable
}

// Latch departures even during a lazy import or an uninterruptible native OCR call.
export function watchImage(t: Target, close: () => void) {
  const leave = () => {
    t.stale = true
    close()
  }
  const check = () => {
    if (!current(t)) leave()
  }
  const off = [useUI.subscribe(check), useStoreStatus.subscribe(check), useData.subscribe(check)]
  window.addEventListener('lingyuan:scope-leave', leave)
  window.addEventListener('lingyuan:sign-out', leave)
  check()
  return () => {
    off.forEach((stop) => stop())
    window.removeEventListener('lingyuan:scope-leave', leave)
    window.removeEventListener('lingyuan:sign-out', leave)
  }
}

export function replaceImage(t: Target, value: Attachment) {
  if (!current(t)) return false
  const attachments = t.attachments.slice()
  // Deliberately start from the new material. Do not inherit text, source
  // metadata or an image field from the original attachment.
  attachments[t.index] = { ...value, id: t.file.id }
  show({ attachments })
  return true
}

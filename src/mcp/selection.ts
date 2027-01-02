import { create } from 'zustand'
import { scope, ui, useUI, threadById } from '../core/app'
import { useProjectChat } from '../core/project-chat'
import { useCode } from '../core/workspace'
import type { McpDefinition } from './wire'

export type Destination = {
  owner: string
  page: 'home' | 'thread' | 'code'
  thread?: string
  folder?: string
  project?: string
  revision?: number
}

export type Picked = {
  target: Destination
  id: string
  rev: string
  label: string
  tools: McpDefinition[]
}

export function destination(): Destination | undefined {
  const { page, thread, project, nextWorkspace, draftRevision } = ui()
  if (page !== 'home' && page !== 'thread' && page !== 'code') return
  const code = page === 'code'
  const tid = code ? useProjectChat.getState().session?.active || undefined : thread
  const active = threadById(tid)
  if (tid && (!active || active.origin || active.sourceUnavailable || active.remoteSpace)) return
  const folder = code
    ? useCode.getState().workspace?.project?.id
    : (active ? active.workspace : nextWorkspace)?.id
  if (code && (!folder || (active && active.workspace?.id !== folder))) return
  return {
    owner: scope(),
    page,
    thread: tid,
    folder,
    project: active?.project ?? (code ? undefined : project),
    revision: page === 'home' ? draftRevision : undefined,
  }
}
export function sameTarget(d: Destination) {
  const now = destination()
  return (
    now &&
    now.owner === d.owner &&
    now.page === d.page &&
    now.thread === d.thread &&
    now.folder === d.folder &&
    now.project === d.project &&
    now.revision === d.revision
  )
}
export const usePicked = create<{ choice?: Picked }>(() => ({}))
export const clearPicked = () => usePicked.setState({ choice: undefined })
export function picked(code = false) {
  const choice = usePicked.getState().choice
  return choice && code === (choice.target.page === 'code') && sameTarget(choice.target)
    ? choice
    : undefined
}
export function checkPicked(choice: Picked) {
  if (usePicked.getState().choice !== choice || !sameTarget(choice.target))
    throw Error('对话或工具已更改，请重新选择。')
}
function expire() {
  const choice = usePicked.getState().choice
  if (choice && !sameTarget(choice.target)) clearPicked()
}
export function watchSelection() {
  const off = [useUI.subscribe(expire), useProjectChat.subscribe(expire), useCode.subscribe(expire)]
  window.addEventListener('lingyuan:scope-leave', clearPicked)
  window.addEventListener('lingyuan:sign-out', clearPicked)
  return () => {
    for (const fn of off) fn()
    window.removeEventListener('lingyuan:scope-leave', clearPicked)
    window.removeEventListener('lingyuan:sign-out', clearPicked)
  }
}

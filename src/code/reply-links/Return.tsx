import { CornerUpLeft } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { create } from 'zustand'
import { openThread, scope, threadById, ui, useStoreStatus, useUI } from '../../core/app'
import { useCode } from '../../core/workspace'
import type { CodeWorkspace } from '../workspace'
import { localAnswer } from './eligible'
import { returnable, type TaskReturn } from '../project-tasks/origin'
import './links.css'

type ReturnPoint = {
  owner: string
  project: string
  lease: string
  path: string
  thread: string
  entry: string
  task?: TaskReturn
}
const useReturn = create<{ point?: ReturnPoint }>(() => ({}))
let unwatch: (() => void) | undefined
function clear() {
  unwatch?.()
  unwatch = undefined
  useReturn.setState({ point: undefined })
}
// Keep only a return address for the opened tab. No message text or
// editor content is persisted or copied into conversation history.
export function remember(point: ReturnPoint) {
  clear()
  if (scope() !== point.owner || ui().page !== 'code') return
  useReturn.setState({ point })
  const off = useUI.subscribe((next) => {
    if (next.page !== 'code') clear()
  })
  window.addEventListener('lingyuan:scope-leave', clear)
  unwatch = () => {
    off()
    window.removeEventListener('lingyuan:scope-leave', clear)
  }
}

export function ReplyReturn({ workspace }: { workspace: CodeWorkspace }) {
  const point = useReturn((s) => s.point)
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const strip = button.current?.parentElement
    if (strip) strip.scrollLeft = 0
  }, [point])
  if (
    !point ||
    owner !== point.owner ||
    workspace.project?.lease !== point.lease ||
    workspace.project?.id !== point.project ||
    workspace.active?.path !== point.path
  )
    return null
  const back = () => {
    const thread = threadById(point.thread)
    const entry = thread?.entries.find((e) => e.id === point.entry)
    if (
      useReturn.getState().point !== point ||
      !useStoreStatus.getState().ready ||
      point.owner !== scope() ||
      ui().page !== 'code' ||
      workspace !== useCode.getState().workspace ||
      workspace.project?.lease !== point.lease ||
      thread?.workspace?.id !== point.project ||
      !entry ||
      !(point.task ? returnable(thread, entry, point.task, point.path) : localAnswer(thread, entry))
    )
      return clear()
    clear()
    openThread(point.thread, point.entry)
  }
  return (
    <button
      ref={button}
      type="button"
      className="ly-reply-return"
      onClick={(e) => {
        if (e.nativeEvent.isTrusted) back()
      }}
      title="回到引用此位置的原回复"
    >
      <CornerUpLeft size={14} /> 回到回复
    </button>
  )
}

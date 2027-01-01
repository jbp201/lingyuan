import { create } from 'zustand'
import {
  data,
  id,
  openThread,
  patchThread,
  replaceThread,
  saveLocal,
  threadById,
  toast,
  warn,
} from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import type { WritingResult } from './contracts'
import type { Seed } from '../side-chat/model'

export type Target = {
  thread: string
  preview?: string
  side?: { key: string; seed?: Seed }
  files?: { folder: string; path?: string; key: string }
  document?: string
  /** Local, one-shot selection. Never include comparison text in a chat record. */
  compared?: {
    document: string
    revision: number
    createdAt: number
    updatedAt: number
    from: number
    to: number
    edit?: string
  }
  result?: string
  insert?: string
  mobile: 'chat' | 'paper'
}
type Status = { target?: Target }
export const useWriter = create<Status>(() => ({}))
export const closeWriter = () => useWriter.setState({ target: undefined })
export function startFromPaper(document: string, title: string) {
  const threads = data().threads.filter(
    (t) => !t.origin && !t.archived && t.private && t.writingDesk === document,
  )
  const key = threads[0]?.id || id()
  const at = Date.now()
  if (!threads.length)
    replaceThread({
      id: key,
      title: '写作 · ' + title,
      private: true,
      mode: 'chat',
      created: at,
      updated: at,
      writingDesk: document,
      openPapers: [document],
      entries: [],
    })
  openThread(key)
  choosePaper(key, document)
  void saveLocal().catch(warn)
}
addEventListener('lingyuan:scope-leave', closeWriter)
addEventListener('lingyuan:sign-out', closeWriter)
export function chooseSide(thread: string, seed?: Seed) {
  const value = threadById(thread)
  if (!value || value.origin) return
  const current = useWriter.getState().target
  if (!seed && current?.thread === thread && current.side) {
    changeTarget({ mobile: 'paper' })
    return
  }
  useWriter.setState({ target: { thread, side: { key: id(), seed }, mobile: 'paper' } })
}
export function consumeSelection(thread: string, key: string) {
  const target = useWriter.getState().target
  if (target?.thread === thread && target.side?.key === key && target.side.seed)
    changeTarget({ side: { key } })
}
export function chooseFiles(thread: string, path?: string) {
  const t = threadById(thread)
  if (!t?.workspace || t.origin) return
  useWriter.setState({
    target: { thread, files: { folder: t.workspace.id, path, key: id() }, mobile: 'paper' },
  })
}
export function choosePreview(thread: string, preview: string) {
  const item = threadById(thread)
  if (
    !item ||
    item.origin ||
    !item.entries.some(
      (m) =>
        m.role === 'assistant' &&
        m.artifacts?.some((a) => a.id === preview && ['sheet', 'slides', 'pdf'].includes(a.kind)),
    )
  )
    return
  useWriter.setState({ target: { thread, preview, mobile: 'paper' } })
}
export function choosePaper(thread: string, document?: string, result?: string) {
  const item = threadById(thread)
  if (!item || item.origin) return
  if (document && item.openPapers?.[0] !== document) {
    patchThread(thread, (current) => ({
      openPapers: [document, ...(current.openPapers || []).filter((key) => key !== document)].slice(0, 80),
    }))
  }
  useWriter.setState({ target: { thread, document, result, mobile: 'paper' } })
}
export function changeTarget(next: Partial<Target>) {
  useWriter.setState((s) => (s.target ? { target: { ...s.target, ...next } } : {}))
}
export function recentPapers(t: Thread) {
  const seen = new Set<string>(t.openPapers)
  for (const entry of t.entries.slice().reverse()) {
    for (const artifact of entry.artifacts || []) if (artifact.kind === 'document') seen.add(artifact.id)
    if (entry.writing) seen.add(entry.writing.id)
    if (entry.writingResult?.copy) seen.add(entry.writingResult.copy)
  }
  return [...seen]
}
export function rememberChoice(tid: string, runId: string, patch: Partial<WritingResult>) {
  const current = data().threads.find((t) => t.id === tid && !t.origin)
  if (!current) return
  patchThread(tid, (t) => ({
    entries: t.entries.map((e: ChatEntry) =>
      e.id === runId && e.writingResult ? { ...e, writingResult: { ...e.writingResult, ...patch } } : e,
    ),
  }))
}
export function showResult(thread: Thread, reply: ChatEntry) {
  const key = reply.writingResult?.request
  const original = thread.entries.find((e) => e.id === key)?.writing
  if (!original) return toast('原选段已移除。', 'alert')
  if (reply.writingResult?.resolution === 'copy' && reply.writingResult.copy)
    choosePaper(thread.id, reply.writingResult.copy)
  else choosePaper(thread.id, original.id, reply.id)
}

import { create } from 'zustand'
import { data, id, scope, threadById, warn } from './app'
import { readData, writeData } from './storage'
import type { CodeSelection, WorkspaceProject } from '../code/contracts'
import type { Thinking } from '../engine'
import type { ComposerMode } from './types'

type Location = Pick<CodeSelection, 'path' | 'fromLine' | 'toLine' | 'dirty'>
type Draft = {
  text: string
  mode: ComposerMode
  location?: Location
  local?: boolean
  nextBinding?: string
  /** Undefined follows the thread. Null explicitly clears the suggested role. */
  role?: string | null
  fileAccess?: import('./types').FileAccess
  effort?: Thinking
}
export type RetainedDraft = { key: string; draft: Draft }
type Session = { active: string; drafts: Record<string, Draft>; retained?: RetainedDraft[] }
type Dock = { current?: string; session?: Session; focus?: string }
export const useProjectChat = create<Dock>(() => ({}))
const get = useProjectChat.getState
const set = useProjectChat.setState
function newDraft(active: string): Draft {
  const thread = active ? threadById(active) : undefined
  return {
    text: '',
    fileAccess: thread ? thread.workspace?.access : data().defaultFileAccess,
    mode: thread?.composerMode ?? thread?.mode ?? data().defaultMode,
    local: thread ? !!thread.private : !!data().privateByDefault,
  }
}
export function activeDraft(s?: Session) {
  return s?.drafts[s.active] ?? newDraft(s?.active ?? '')
}
const slot = (pid: string) => 'editor/assistant/' + scope() + '/' + pid
export const projectReady = (project?: WorkspaceProject | null) =>
  !!project && get().current === slot(project.id)
let restore: Promise<void> | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let dirty = false
export async function flushProjectChat() {
  clearTimeout(timer)
  const { session, current } = get()
  if (!session || !current || !dirty) return
  dirty = false
  try {
    await writeData(current, session)
  } catch (e) {
    if (get().current === current) dirty = true
    throw e
  }
}
const flush = () => void flushProjectChat().catch(warn)
window.addEventListener('lingyuan:scope-leave', () => {
  flush()
  set({}, true)
  restore = undefined
})
window.addEventListener('lingyuan:flush', (e) => (e as CustomEvent).detail.waitUntil(flushProjectChat()))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush()
})
window.addEventListener('pagehide', flush)

// Drafts stay with their original directory. Never merge them with a different project's prompt.
function retain(session: Session, thread: string): Session {
  const drafts = { ...session.drafts }
  const draft = drafts[thread]
  delete drafts[thread]
  const prefix = 'thread:' + thread
  let key = prefix
  for (let n = 1; session.retained?.some((row) => row.key === key); n++) key = prefix + ':' + n
  const retained = draft?.text ? [{ key, draft }, ...(session.retained ?? [])] : session.retained
  return { active: session.active === thread ? '' : session.active, drafts, retained }
}

function reconcile(session: Session, projectId: string) {
  for (const key of Object.keys(session.drafts)) {
    if (key && threadById(key)?.workspace?.id !== projectId) session = retain(session, key)
  }
  return session
}

export function detachCodeDraft(projectId: string, threadId: string) {
  const { current, session } = get()
  if (current === slot(projectId) && session && threadId && session.drafts[threadId])
    save(retain(session, threadId))
}

export async function retainedCodeDrafts(projectId: string) {
  const key = slot(projectId)
  const stored =
    get().current === key && get().session ? get().session : await readData<Session | null>(key, null)
  if (key !== slot(projectId) || !stored) return []
  return reconcile(stored, projectId).retained ?? []
}

export function recoverCodeDraft(project: WorkspaceProject, key: string) {
  const { current, session } = get()
  if (current !== slot(project.id) || !session) throw new Error('文件夹已切换，请重试。')
  const retained = [...(session.retained ?? [])]
  const index = retained.findIndex((v) => v.key === key)
  if (index < 0) throw new Error('草稿已变化，请重新打开。')
  const [previous] = retained.splice(index, 1)
  const fresh = session.drafts['']
  if (fresh?.text) retained.unshift({ key: id(), draft: fresh })
  save({ active: '', drafts: { ...session.drafts, '': previous.draft }, retained }, true)
}

export async function prepareProjectChat(project: WorkspaceProject) {
  const current = slot(project.id)
  if (get().current === current) return restore
  flush()
  set({ current }, true)
  const start = async () => {
    const saved = await readData<Session | null>(current, null)
    if (get().current !== current) return
    const active =
      saved?.active ?? data().threads.find((t) => t.workspace?.id === project.id && !t.archived)?.id ?? ''
    const exists = threadById(active)?.workspace?.id === project.id
    const session = reconcile(
      { ...saved, active: exists ? active : '', drafts: saved?.drafts ?? {} },
      project.id,
    )
    set({ session })
  }
  const running = (restore = start())
  try {
    await running
  } catch (e) {
    if (get().current === current) set({ session: { active: '', drafts: {} } })
    throw e
  } finally {
    if (restore === running) restore = undefined
  }
}

function save(session: Session, focus = false) {
  dirty = true
  set({ session, ...(focus ? { focus: id() } : {}) })
  clearTimeout(timer)
  timer = setTimeout(flush, 350)
}

export function editCodeDraft(edit: Partial<Draft>, focus = false) {
  const { session: s } = get()
  if (!s) return
  const next = { ...activeDraft(s), ...edit }
  save({ ...s, drafts: { ...s.drafts, [s.active]: next } }, focus)
}

export function showCodeThread(active: string) {
  const { session: s, current } = get()
  if (!s || !current) return
  const thread = threadById(active)
  if (active && (!thread?.workspace || slot(thread.workspace.id) !== current)) return
  const drafts = { ...s.drafts }
  if (!drafts[active]) drafts[active] = newDraft(active)
  save({ ...s, active, drafts }, true)
}

export function markCodeSent(project: WorkspaceProject, previous: string, draft: Draft, thread: string) {
  const { current, session: s } = get()
  if (!s || current !== slot(project.id) || s.active !== previous) return
  const active = activeDraft(s)
  const drafts = { ...s.drafts }
  delete drafts[previous]
  drafts[thread] = active === draft ? { text: '', mode: draft.mode, local: draft.local } : active
  save({ ...s, active: thread, drafts })
}

export async function askFromEditor(
  project: WorkspaceProject,
  prompt: string,
  mode: ComposerMode,
  selection?: CodeSelection,
) {
  const owner = scope()
  await prepareProjectChat(project)
  if (scope() !== owner || get().current !== slot(project.id)) return
  const d = activeDraft(get().session)
  const location = selection
    ? {
        path: selection.path,
        fromLine: selection.fromLine,
        toLine:
          selection.toColumn === 1 && selection.toLine > selection.fromLine
            ? selection.toLine - 1
            : selection.toLine,
        dirty: selection.dirty,
      }
    : undefined
  const text = d.text.includes(prompt) ? d.text : [d.text, prompt].filter(Boolean).join('\n\n')
  editCodeDraft({ text, mode, location }, true)
}

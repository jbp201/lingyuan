import { create } from 'zustand'
import { data, id, scope, threadById, warn } from './app'
import { readData, writeData } from './storage'
import type { CodeSelection, WorkspaceProject } from '../code/contracts'
import type { Mode } from '../engine'

type Location = Pick<CodeSelection, 'path' | 'fromLine' | 'toLine' | 'dirty'>
type Draft = { text: string; mode: Mode; location?: Location; local?: boolean }
type Session = { active: string; drafts: Record<string, Draft> }
type Dock = { current?: string; session?: Session; focus?: string }
export const useProjectChat = create<Dock>(() => ({}))
const get = useProjectChat.getState
const set = useProjectChat.setState
const fresh: Draft = { text: '', mode: 'plan' }
const local: Draft = { ...fresh, local: true }
export function activeDraft(s?: Session) {
  return s?.drafts[s.active] ?? (data().privateByDefault ? local : fresh)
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
    const drafts = saved?.drafts ?? {}
    if (active && !exists && drafts[active]?.text && !drafts['']?.text) drafts[''] = drafts[active]
    for (const key of Object.keys(drafts))
      if (key && threadById(key)?.workspace?.id !== project.id) delete drafts[key]
    set({ session: { active: exists ? active : '', drafts } })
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
  if (!drafts[active])
    drafts[active] = {
      text: '',
      mode: thread?.mode || 'plan',
      local: thread ? !!thread.private : !!data().privateByDefault,
    }
  save({ active, drafts }, true)
}

export function markCodeSent(project: WorkspaceProject, previous: string, draft: Draft, thread: string) {
  const { current, session: s } = get()
  if (!s || current !== slot(project.id) || s.active !== previous) return
  const active = activeDraft(s)
  const drafts = { ...s.drafts }
  delete drafts[previous]
  drafts[thread] = active === draft ? { text: '', mode: draft.mode, local: draft.local } : active
  save({ active: thread, drafts })
}

export async function askFromEditor(
  project: WorkspaceProject,
  prompt: string,
  mode: Mode,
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

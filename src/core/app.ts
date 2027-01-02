import { create } from 'zustand'
import { call as desktopCall } from '../platform/desktop'
import { useComputer, stopComputer } from '../computer/session'
import type { Data, PageId, Thread, UiState } from './types'
import type { StudioRequest } from '../studio/contract'
import type { PlannerRequest } from '../planner/contracts'
import { deviceScope, flushStorage } from './storage'
import { Profile } from './profile'
import { Drafts } from './drafts'
import { restoreTask } from './recovery'

export const id = () => crypto.randomUUID()
export const safeError = (e: unknown) =>
  (e instanceof Error ? e.message : typeof e === 'string' ? e : '操作未完成，请重试。')
    .replace(/(Bearer\s+|nap_|sk-)[\w._~-]{6,}/gi, '[已隐藏]')
    .slice(0, 480)
export const newest = <T extends { updated: number }>(values: T[]) =>
  [...values].sort((a, b) => b.updated - a.updated)
export const short = (text: string, n = 24) => {
  const s = text.replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n) + '…' : s
}
export const when = (ts: number) => {
  const now = new Date(),
    date = new Date(ts)
  if (date.toDateString() === now.toDateString())
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (new Date(Date.now() - 86400000).toDateString() === date.toDateString()) return '昨天'
  return date.toLocaleDateString('zh-CN', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}
export const emptyData = (): Data => ({
  imports: [],
  threads: [],
  notes: [],
  noteTrash: [],
  projects: [],
  favorites: [],
  skills: [],
  activeBinding: '',
  bindings: [],
  flows: [],
  taskForms: [],
  workflowRuns: [],
  defaultMode: 'auto',
  modePreferenceVersion: 1,
  thinking: 'auto',
  instructions: '',
  budget: 0,
  budgetPeriod: 'month',
  notify: true,
  keepTray: false,
  autoLan: false,
  sync: false,
  syncConversations: true,
  syncHistory: false,
  memories: [],
  autoTitle: true,
})
export const useData = create<Data>(() => emptyData())
export const data = useData.getState
export const update = useData.setState
const uiDefault = (): UiState => ({
  page: 'home',
  sidebar: false,
  compact: localStorage.getItem('ly.slim') === '1',
  search: false,
  draft: '',
  mode: 'auto',
  attachments: [],
})
export const useUI = create<UiState>(uiDefault)
export const ui = useUI.getState
export const show = useUI.setState
export const useStoreStatus = create<{ scope: string; ready: boolean; error: string }>(() => ({
  scope: deviceScope(),
  ready: false,
  error: '',
}))
export const scope = () => useStoreStatus.getState().scope
let noticeId = 0
let dismiss: ReturnType<typeof setTimeout> | undefined
export function toast(text: string, type: 'alert' | 'ok' = 'ok') {
  clearTimeout(dismiss)
  show({ notice: { id: ++noticeId, text, type } })
  dismiss = setTimeout(() => show({ notice: undefined }), type === 'ok' ? 3100 : 5800)
}
export const warn = (e: unknown) => toast(safeError(e), 'alert')
let flushTimer: ReturnType<typeof setTimeout> | null = null
let needFlush = false
let suspended = false
let activeWrite: Promise<void> | undefined
let currentProfile = new Profile(deviceScope())
let repairedIds: string[] = []
export const repairedTasks = () => repairedIds
let drafts = new Drafts(deviceScope(), warn)
export const profile = () => currentProfile
export function saveLocal() {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (!needFlush || !useStoreStatus.getState().ready) return activeWrite ?? Promise.resolve()
  const selected = currentProfile
  const value = data()
  needFlush = false
  activeWrite = selected.save(value).catch((error) => {
    if (selected === currentProfile) needFlush = true
    toast('保存遇到问题，请先导出重要内容。' + safeError(error), 'alert')
    throw error
  })
  return activeWrite
}
function queueSave() {
  if (suspended || !useStoreStatus.getState().ready) return
  needFlush = true
  if (!flushTimer) flushTimer = setTimeout(() => void saveLocal().catch(() => {}), 300)
}
useData.subscribe(queueSave)
function flushApp() {
  void saveLocal().catch(() => {})
  void drafts.flush().catch(warn)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushApp()
})
addEventListener('pagehide', flushApp)
addEventListener('lingyuan:flush', (event) =>
  (event as CustomEvent<{ waitUntil: (p: Promise<void>) => void }>).detail.waitUntil(drafts.flush()),
)
useUI.subscribe((s) => {
  if (!suspended && useStoreStatus.getState().ready) drafts.keep(s)
})
let serial = 0
export async function openScope(account: string) {
  const change = ++serial
  const prev = ui()
  const previousOwner = scope()
  window.dispatchEvent(new CustomEvent('lingyuan:scope-leave'))
  await Promise.all([saveLocal(), drafts.flush()])
  await flushStorage()
  if (change !== serial) return
  suspended = true
  useStoreStatus.setState({ ready: false, error: '' })
  try {
    const profile = new Profile(account)
    const book = new Drafts(account, warn)
    const [saved] = await Promise.all([profile.load(), book.load()])
    if (change !== serial) return
    // Folder bookmarks and window grants belong to the same profile as chats.
    // Move the native host first, before subscribers can load its workspaces.
    if (window.lingyuan) await desktopCall('host.profile', account)
    if (change !== serial) return
    currentProfile = profile
    drafts = book
    activeWrite = undefined
    needFlush = false
    const next = { ...emptyData(), ...saved }
    if (!saved.modePreferenceVersion && saved.defaultMode === 'chat') next.defaultMode = 'auto'
    repairedIds = []
    const now = Date.now()
    next.threads = next.threads.map((thread) => {
      const fixed = restoreTask(thread, now)
      if (fixed !== thread) repairedIds.push(thread.id)
      return fixed
    })
    localStorage.setItem('ly.dataScope', account)
    update(next, true)
    const pendingLogin =
      previousOwner === 'guest' &&
      account !== 'guest' &&
      prev.activeDialog === 'login' &&
      prev.page === 'home' &&
      (!!prev.draft || prev.attachments.length > 0)
    if (pendingLogin && drafts.get()) drafts.stashHome()
    show(
      {
        ...uiDefault(),
        mode: next.defaultMode,
        localOnly: next.privateByDefault,
        ...(pendingLogin
          ? {
              draft: prev.draft,
              attachments: prev.attachments
                .filter((f) => !f.analysis)
                .map(({ work: _, evidence: _hit, sourceVersion: _source, ...f }) => f),
              skillId: prev.skillId,
              mode: prev.mode,
              effort: prev.effort,
              localOnly: prev.localOnly || next.privateByDefault,
            }
          : (drafts.get() ?? {})),
      },
      true,
    )
    drafts.keep(ui())
    drafts.publish()
    useStoreStatus.setState({ scope: account, ready: true, error: '' })
    if (
      pendingLogin &&
      (prev.knowledgeIds?.length ||
        prev.attachments.some((f) => f.analysis || f.work || f.sourceVersion || f.evidence))
    )
      toast('已切换资料空间。若需本机分析、修订作品或回查证据，请在当前账号下重新选择。')
    if (repairedIds.length || profile.upgrade) queueMicrotask(queueSave)
  } catch (e) {
    useStoreStatus.setState({ ready: false, error: '无法打开本机加密资料。' + safeError(e) })
    throw e
  } finally {
    if (change === serial) suspended = false
  }
}
export function threadById(thread?: string) {
  return data().threads.find((t) => t.id === thread)
}
export function replaceThread(thread: Thread) {
  update((s) => ({ threads: [thread, ...s.threads.filter((t) => t.id !== thread.id)] }))
}
export function patchThread(threadId: string, fn: (value: Thread) => Partial<Thread>) {
  update((s) => ({ threads: s.threads.map((t) => (t.id === threadId ? { ...t, ...fn(t) } : t)) }))
}
export function renamedFolder(id: string, name: string) {
  update((state) => ({
    threads: state.threads.map((t) =>
      !t.origin && t.workspace?.id === id ? { ...t, workspace: { ...t.workspace, name } } : t,
    ),
  }))
  const ref = ui().nextWorkspace
  if (ref?.id === id) show({ nextWorkspace: { ...ref, name } })
  drafts.renameFolder(id, name)
}
export function rememberDraft() {
  if (!suspended && useStoreStatus.getState().ready) drafts.keep(ui())
}
export function discardDraft(thread?: string) {
  drafts.discard(thread)
}
export function saveAside(thread: string) {
  if (!drafts.get(thread)) return
  const key = drafts.stash(thread)
  if (key) toast('输入框原来的内容已单独存入草稿箱。')
  return key
}
export function removeDraft(key: string) {
  const item = drafts.byId(key)
  if (
    item &&
    ((ui().page === 'home' && key === 'start') ||
      (ui().page === 'thread' && key === item.thread && item.thread === ui().thread))
  )
    show({ draft: '', attachments: [] })
  drafts.remove(key)
}
export function resumeDraft(key: string) {
  const item = drafts.byId(key)
  if (!item) return
  const t = threadById(item.thread)
  if (t && key === t.id) openThread(t.id)
  else if (t) {
    saveAside(t.id)
    go('thread', { ...item.value, thread: t.id, project: t.project, nextBinding: undefined })
    drafts.remove(key)
  } else {
    go('home', item.thread ? { ...item.value, localOnly: true } : item.value)
    if (key !== 'start') drafts.remove(key)
  }
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
}
const history: Pick<
  UiState,
  'page' | 'thread' | 'project' | 'projectTab' | 'remoteSpaceKey' | 'noteId' | 'currentTool'
>[] = []
window.addEventListener('lingyuan:scope-leave', () => {
  history.length = 0
})
export function go(page: PageId, extra: Partial<UiState> = {}, pop = false) {
  const prev = ui()
  const grant = useComputer.getState()
  if (
    (grant.status === 'active' || grant.status === 'paused') &&
    !(page === 'thread' && extra.thread && grant.threadId === extra.thread)
  )
    stopComputer()
  const same = prev.page === page && prev.thread === extra.thread
  if (!same && !pop) {
    history.push({
      page: prev.page,
      thread: prev.thread,
      project: prev.project,
      projectTab: prev.projectTab,
      remoteSpaceKey: prev.remoteSpaceKey,
      noteId: prev.noteId,
      currentTool: prev.currentTool,
    })
    if (history.length > 40) history.shift()
  }
  rememberDraft()
  if (page === 'home' && 'draft' in extra) {
    const old = drafts.get()
    if (
      old &&
      (old.draft !== extra.draft || (old.attachments.length && old.attachments !== extra.attachments))
    )
      drafts.stashHome()
  }
  const base: Partial<UiState> = {
    page,
    effort: undefined,
    projectTab: undefined,
    remoteSpaceKey: undefined,
    nextWorkspace: undefined,
    nextBinding: undefined,
    knowledgeIds: undefined,
    vaultFile: undefined,
    listenRequest: undefined,
    studyRequest: undefined,
    delivery: undefined,
    focusEntry: undefined,
    searchTarget: undefined,
    searchTrail: undefined,
    searchWithin: undefined,
    thread: undefined,
    sidebar: false,
    search: false,
    activeDialog: undefined,
    focusSkill: undefined,
    focusForm: undefined,
    flowDraft: undefined,
    currentTool: undefined,
    compareRequest: undefined,
    noteId: undefined,
    newNoteRequest: undefined,
  }
  if (page === 'thread' || page === 'home') {
    const item = threadById(extra.thread)
    const savedDraft = drafts.get(extra.thread)
    // Returning to the same stored draft keeps native undo. A new draft or
    // an explicitly restored copy must not inherit the previous editor.
    if (same && 'draft' in extra && extra !== savedDraft)
      base.draftRevision = (prev.draftRevision ?? 0) + 1
    Object.assign(
      base,
      {
        draft: '',
        attachments: [],
        mode:
          item?.composerMode ??
          (item?.mode === 'chat' && data().defaultMode === 'auto' && !item.origin
            ? 'auto'
            : item?.mode || data().defaultMode),
        effort: item?.effort,
        localOnly: item?.private || data().privateByDefault,
        web: 'off',
        skillId: item?.skill,
        project: item?.project,
        knowledgeIds: item?.knowledgeIds,
      },
      savedDraft,
    )
  }
  show({ ...base, ...extra, page })
}
export function openThread(thread: string, focusEntry?: string, searchTarget?: UiState['searchTarget']) {
  const t = threadById(thread)
  if (t) go('thread', { thread, project: t.project, focusEntry, searchTarget })
}
export function newChat(
  prompt = '',
  extra: {
    skillId?: string
    mode?: UiState['mode']
    project?: string
    attachments?: UiState['attachments']
  } = {},
) {
  go('home', {
    draft: prompt,
    nextWorkspace: undefined,
    nextBinding: undefined,
    knowledgeIds: undefined,
    attachments: [],
    mode: data().defaultMode,
    localOnly: data().privateByDefault,
    web: 'off',
    skillId: undefined,
    project: undefined,
    ...extra,
  })
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
}
export function openStudio(request?: Omit<StudioRequest, 'id'>) {
  go('studio', { studioRequest: request ? { id: id(), ...request } : undefined })
}
export function openPlan(request?: Omit<PlannerRequest, 'id'>) {
  go('planner', { plannerRequest: request ? { ...request, id: id() } : undefined })
}
export function back() {
  const { sidebar, search, activeDialog, page } = ui()
  const event = new CustomEvent('lingyuan:back', { cancelable: true })
  if (!window.dispatchEvent(event)) return true
  if (search || sidebar || activeDialog) {
    show({ sidebar: false, search: false, activeDialog: undefined })
    return true
  }
  const previous = history.pop()
  if (previous) {
    go(previous.page, previous, true)
    return true
  }
  if (page !== 'home') {
    go('home', {}, true)
    return true
  }
  return false
}

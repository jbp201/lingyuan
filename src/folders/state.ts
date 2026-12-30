import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import type { WorkspaceProject } from '../code/contracts'
import type { CodeState } from '../code/workspace'
import { data, scope, threadById, ui, useData, useStoreStatus, useUI } from '../core/app'
import { readData, writeData } from '../core/storage'
import type { Thread } from '../core/types'
import { getWorkspace, useCode } from '../core/workspace'

export type FolderRef = NonNullable<Thread['workspace']>
export type FolderIntent = 'browse' | 'bind' | 'new'
export type FolderOptions = {
  threadId?: string
  projectId?: string
  intent?: FolderIntent
  folderId?: string
  onNavigate?: () => void
}
export type FolderRequest = FolderOptions & {
  owner: string
  intent: FolderIntent
  home: boolean
  original?: string
  key: number
}

type Pins = { project: string; folder: FolderRef }[]
type Library = {
  scope?: string
  defaults: Pins
  error?: string
  request?: FolderRequest
  pending: boolean
}
export const useLibrary = create<Library>(() => ({ defaults: [], pending: false }))
let loading: Promise<void> | undefined
let serial = 0
const slot = (owner: string) => 'folders/' + encodeURIComponent(owner) + '/defaults-v1'
export const refOf = (item: FolderRef): FolderRef => ({ id: item.id, name: item.name })
export function requestFor(options: FolderOptions = {}): FolderRequest {
  const screen = ui()
  const fromComposer = options.intent !== 'new' && options.intent !== 'browse'
  const threadId =
    options.threadId ?? (fromComposer && screen.page === 'thread' ? screen.thread : undefined)
  const thread = threadById(threadId)
  const home = fromComposer && !threadId && screen.page === 'home'
  const original = (threadId ? thread?.workspace : home ? screen.nextWorkspace : undefined)?.id
  const projectId = options.projectId ?? thread?.project ?? (home ? screen.project : undefined)
  return {
    ...options,
    owner: scope(),
    home,
    original,
    threadId,
    projectId,
    folderId: options.folderId ?? original,
    intent: options.intent ?? (home || (thread && !thread.origin) ? 'bind' : 'browse'),
    key: ++serial,
  }
}

export function openFolders(options?: FolderOptions) {
  if (!useLibrary.getState().pending) useLibrary.setState({ request: requestFor(options) })
}

export function dismissFolders() {
  if (!useLibrary.getState().pending) useLibrary.setState({ request: undefined })
}

export function ensureOwner(owner: string) {
  if (scope() !== owner || !useStoreStatus.getState().ready || useCode.getState().owner !== owner)
    throw new Error('资料空间已切换，请重新打开文件夹。')
}

export async function refreshFolders() {
  if (loading) return loading
  const owner = scope()
  ensureOwner(owner)
  const task = (async () => {
    const code = await getWorkspace()
    ensureOwner(owner)
    const [pins] = await Promise.all([readData<Pins>(slot(owner), []), code.refreshRecent()])
    if (useCode.getState().workspace !== code || owner !== scope()) return
    const defaults = Array.isArray(pins)
      ? pins.filter(
          (item) =>
            typeof item?.project === 'string' &&
            typeof item.folder?.id === 'string' &&
            typeof item.folder?.name === 'string',
        )
      : []
    useLibrary.setState({ scope: owner, defaults, error: undefined })
  })()
  loading = task
  try {
    await task
  } finally {
    if (loading === task) loading = undefined
  }
}

export async function refreshPinName(owner: string, id: string, name: string) {
  ensureOwner(owner)
  if (loading || useLibrary.getState().scope !== owner) await refreshFolders()
  ensureOwner(owner)
  const saved = useLibrary.getState().defaults
  if (!saved.some((row) => row.folder.id === id)) return
  const defaults = saved.map((row) =>
    row.folder.id === id ? { ...row, folder: { ...row.folder, name } } : row,
  )
  await writeData(slot(owner), defaults)
  ensureOwner(owner)
  useLibrary.setState({ defaults })
}

export async function setDefaultFolder(owner: string, project: string, folder?: FolderRef) {
  ensureOwner(owner)
  if (!data().projects.some((p) => p.id === project && !p.done)) throw new Error('项目空间已结项或已移除。')
  if (loading || useLibrary.getState().scope !== owner) await refreshFolders()
  ensureOwner(owner)
  const pins = useLibrary.getState().defaults.filter((p) => p.project !== project)
  if (folder) pins.push({ project, folder: refOf(folder) })
  await writeData(slot(owner), pins)
  ensureOwner(owner)
  useLibrary.setState({ defaults: pins })
}

// Scope changes must also dismiss the previous profile's still-open picker.
window.addEventListener('lingyuan:scope-leave', () => {
  ++serial
  loading = undefined
  useLibrary.setState({ defaults: [], pending: false }, true)
})

const noListen = () => () => {}
function useCodePart<T>(read: (state: CodeState) => T) {
  const code = useCode((s) => s.workspace)
  return useSyncExternalStore(code?.subscribe ?? noListen, () => code && read(code.getState()))
}

export function useFolderState(thread?: Thread) {
  const draft = useUI((s) => s.nextWorkspace)
  const threadId = useUI((s) => s.thread)
  const stored = useData((s) => (threadId ? s.threads.find((item) => item.id === threadId) : undefined))
  const chosen = thread ?? stored
  const selected = chosen ? (chosen.origin ? undefined : chosen.workspace) : draft
  const current = useCodePart((s) => s.project)
  const desktops = useCodePart((s) => s.desktopFolders)
  const recent = useCodePart((s) => s.recent)
  const opening = useCodePart((s) => s.opening)
  const pending = useLibrary((s) => s.pending)
  const active = !!selected && selected.id === current?.id
  const known =
    desktops?.some((item) => item.id === selected?.id) || recent?.some((item) => item.id === selected?.id)
  const status = !selected ? 'none' : active ? 'open' : known ? 'reopen' : 'authorize'
  return {
    selected,
    current: current ? refOf(current) : undefined,
    active,
    status,
    pending: pending || !!opening,
  } as const
}

export type FolderRow = FolderRef & {
  kind: WorkspaceProject['kind']
  updated: number
  location?: string
  count?: number
  available: boolean
  threads: Thread[]
}

export function useFolderLibrary(projectId?: string) {
  const owner = useCode((s) => s.owner)
  const saved = useLibrary((s) => s.scope)
  const defaults = useLibrary((s) => s.defaults)
  const error = useLibrary((s) => s.error)
  const active = useCodePart((s) => s.project)
  const recent = useCodePart((s) => s.recent)
  const desktop = useCodePart((s) => s.desktopFolders)
  const issue = useCodePart((s) => s.recentIssue)
  const threads = useData((s) => s.threads)
  const projects = useData((s) => s.projects)
  const draft = useUI((s) => s.nextWorkspace)
  useEffect(() => {
    if (!owner || owner === saved || error) return
    void refreshFolders().catch(() => {
      if (owner === useCode.getState().owner) useLibrary.setState({ error: '暂时无法读取文件夹，请重试。' })
    })
  }, [owner, saved, error])
  const pinned = useMemo(
    () => defaults.find((item) => item.project === projectId)?.folder,
    [defaults, projectId],
  )
  const rows = useMemo(() => {
    if (!owner) return []
    const map = new Map<string, FolderRow>()
    const row = (ref: FolderRef) => {
      const prior = map.get(ref.id)
      if (prior) return prior
      const value: FolderRow = {
        ...refOf(ref),
        kind: /^[a-f0-9]{64}$/i.test(ref.id) ? 'desktop' : 'sandbox',
        updated: 0,
        available: false,
        threads: [],
      }
      map.set(ref.id, value)
      return value
    }
    for (const folder of desktop ?? [])
      Object.assign(row(folder), folder, { kind: 'desktop', available: true })
    for (const folder of recent ?? [])
      Object.assign(row(folder), folder, { kind: 'sandbox', available: true })
    for (const item of defaults) {
      if (projects.some((p) => p.id === item.project)) row(item.folder)
    }
    if (active)
      Object.assign(row(active), { kind: active.kind, location: active.location, available: true })
    if (draft) row(draft)
    for (const t of threads) {
      if (t.origin || !t.workspace || (projectId && t.project !== projectId)) continue
      const parent = row(t.workspace)
      parent.threads.push(t)
      parent.updated = Math.max(t.updated, parent.updated)
    }
    for (const item of map.values()) item.threads.sort((a, b) => b.updated - a.updated)
    const rank = (item: FolderRow) => (item.id === pinned?.id ? 2 : item.id === active?.id ? 1 : 0)
    return [...map.values()].sort(
      (a, b) => rank(b) - rank(a) || b.updated - a.updated || a.name.localeCompare(b.name),
    )
  }, [owner, active, recent, desktop, threads, projects, defaults, projectId, pinned, draft])
  return { rows, pinned, active, issue: error || issue, ready: !!owner && owner === saved }
}

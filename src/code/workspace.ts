import type { PlatformBridge } from '../platform/contracts'
import { readData, writeData } from '../core/storage'
import type { Tool } from '../engine/contracts'
import type {
  ChangePlan,
  Checkpoint,
  CodeSelection,
  CommandPlan,
  CommandResult,
  DesktopFolder,
  FileChange,
  FileSnapshot,
  FindOptions,
  GitIntent,
  GitLayer,
  GitSummary,
  GitMessage,
  GitPlan,
  ClonePlan,
  RemoteIntent,
  RemotePlan,
  WorktreeIntent,
  WorktreePlan,
  RepositoryIntent,
  RepositoryPlan,
  RepositoryTab,
  ProjectFile,
  ProjectResult,
  SourceFile,
  WorkspaceAction,
  WorkspaceCommand,
  WorkspaceContext,
  WorkspaceProject,
  WorkspaceReply,
  WriteResult,
} from './contracts'
import { conflict, relativeName, validateText, sourceBytes } from './files'
import { outputPath } from './present/records'
import { projectDocument } from './project-documents'
import { projectImage } from '../project-images/paths'
import type { ProjectSources, SymbolScan } from './compiler/project'
import type { DraftFile } from './draft-edits'
import type { TurnPlan, TurnQuery, TurnSelection } from './turns/contracts'
import { validateContext, type ContextPart } from './context-parts'
import { runIsolated, scriptKind, scriptNames } from './isolated'
import { Sandbox, type LocalCard } from './sandbox'
import { projectTools } from './tools'
import { dirtyInputs } from './project-tasks/list'
import { afterCheckout, checkDrafts } from './repository/editor'
import type { WorktreeComparison } from './worktrees/return/types'
import { address, endpointURL, localRequest } from './repository/remotes'

export type { WorkspaceContext } from './contracts'
export interface BufferTab extends SourceFile {
  base: FileSnapshot | null
}
interface Layout {
  active: string | null
  tabs: { path: string; draft?: BufferTab }[]
}
export const dirty = (tab: BufferTab) => !tab.base || tab.base.text !== tab.text
export interface DraftBatch {
  kind: 'rename' | 'restore' | 'replace'
  title: string
  count: number
  previousActive: string | null
  entries: { change: DraftFile; prior?: BufferTab; next: BufferTab }[]
}
type BatchSnapshot = Pick<ProjectSources, 'lease' | 'tabs' | 'sources' | 'versions'>
export interface TimelineSnapshot {
  lease: string
  path: string
  tabs: BufferTab[]
  current: string | null
  saved: FileSnapshot | null
  history: Checkpoint[]
  dirty: boolean
  conflict: string
}

export interface TerminalEntry {
  id: string
  title: string
  runId?: string
  at: number
  output: string
  result?: CommandResult
  /** Exact outcomes remain only in this project's volatile output panel. */
  checks?: import('./module-cases/cases').CaseReport
  task?: import('./project-tasks/catalog').TaskStamp
  /** Never part of a tool response or the saved editor layout. */
  pythonResult?: Pick<import('../python/contracts').RunSummary, 'output' | 'files'>
}
export type LocalCommand =
  | { type: 'native'; plan: CommandPlan }
  | {
      type: 'isolated'
      lease: string
      source: SourceFile
      bundle?: import('./modules').LocalModule
      checks?: import('./module-cases/cases').Request
      runId?: string
      preview: string
    }
export interface CodeState {
  project: WorkspaceProject | null
  repositoryView?: { tab: RepositoryTab; key: string; request?: RemoteIntent }
  repositoryBranch?: string
  /** Saved working tree only. Never persisted or included in a model context. */
  repositoryCheck?: { branch: string; modified: boolean; at: number }
  /** Selections stay in memory for this lease and are never included in editor layout or tool context. */
  contextParts: ContextPart[]
  /** In-memory rollback for the last batch. Only the ordinary drafts are persisted. */
  draftBatch?: DraftBatch
  undoneBatch?: DraftBatch
  files: ProjectFile[]
  documents?: ProjectFile[]
  documentsTruncated?: boolean
  images?: ProjectFile[]
  imagesTruncated?: boolean
  truncated: boolean
  tabs: BufferTab[]
  active: string | null
  target?: { path: string; line: number; column: number; length?: number }
  history: Checkpoint[]
  runs: TerminalEntry[]
  recent: LocalCard[]
  desktopFolders: DesktopFolder[]
  recentIssue: string
  opening: boolean
  running: boolean
  writing: boolean
  error: string
}

const empty = (): CodeState => ({
  project: null,
  repositoryView: undefined,
  repositoryBranch: undefined,
  repositoryCheck: undefined,
  contextParts: [],
  files: [],
  images: undefined,
  imagesTruncated: false,
  truncated: false,
  tabs: [],
  active: null,
  history: [],
  runs: [],
  recent: [],
  desktopFolders: [],
  recentIssue: '',
  opening: false,
  running: false,
  writing: false,
  error: '',
})
const fallback = (files: ProjectFile[]) =>
  files.find((file) => /^index\.html?$/i.test(file.path)) ??
  files.find((file) => /^(?:readme\.md|main\.js|app\.js)$/i.test(file.path)) ??
  files.find((file) => /\/index\.html?$/i.test(file.path)) ??
  files[0]

export class CodeWorkspace {
  readonly #host: PlatformBridge
  readonly #sandbox: Sandbox
  readonly #scope: string
  readonly #listeners = new Set<() => void>()
  #state = empty()
  #selection = ''
  #range?: CodeSelection
  #context: WorkspaceContext = {
    open: false,
    projectId: null,
    projectName: '',
    kind: null,
    currentFile: null,
    selection: '',
    dirty: false,
  }
  #detach?: () => void
  #running?: AbortController
  #repositoryPlan?: string
  #remotePlan?: string
  #worktreePlan?: string
  #worktreeReturn?: { id: string; proof: string }
  #clonePlan?: { id: string; proof: string }
  #turnPlans = new WeakMap<TurnPlan, { lease: string; id: string; paths: string[] }>()
  #redoing?: AbortController
  #opening = false
  #recentRequest = 0
  #focus = 0
  #timer?: ReturnType<typeof setTimeout>
  #disposed = false
  #gitGeneration = 0

  constructor(
    host: PlatformBridge,
    scope = 'guest',
    private readonly beforeSwitch?: (active: WorkspaceProject | null) => void,
  ) {
    this.#host = host
    this.#scope = scope
    this.#sandbox = new Sandbox(scope)
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.#onHide)
      window.addEventListener('blur', this.#forgetGitCheck)
      document.addEventListener('visibilitychange', this.#forgetGitCheck)
      document.addEventListener('visibilitychange', this.#onHide)
    }
    this.#detach = host.onWorkspaceOutput?.((e) => {
      if (e.lease === this.#state.project?.lease) this.#output(e.requestId, e.text)
    })
  }

  get desktop() {
    return this.#host.kind === 'desktop' && !!this.#host.workspace
  }
  get active() {
    return this.#state.tabs.find((file) => file.path === this.#state.active)
  }
  get project() {
    return this.#state.project
  }
  get selection() {
    return this.#selection
  }
  get codeSelection() {
    const active = this.active
    if (!this.#range || !active || active.path !== this.#range.path) return
    return { ...this.#range, dirty: dirty(active) }
  }
  getContext = () => this.#context
  getState = () => this.#state
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #set(update: Partial<CodeState>) {
    if (this.#disposed) return
    if (update.active !== undefined && update.active !== this.#state.active) {
      this.#selection = ''
      this.#range = undefined
    }
    this.#state = { ...this.#state, ...update }
    if (update.writing || update.running || update.opening || update.project !== undefined) {
      this.#gitGeneration++
      this.#state.repositoryCheck = undefined
    }
    // Redo is valid only until another document or tab changes. Moving the
    // cursor or reading a panel does not invalidate the restored drafts.
    if (update.tabs && !update.undoneBatch) this.#state.undoneBatch = undefined
    const batch = this.#state.draftBatch
    if (
      update.tabs &&
      batch &&
      batch.entries.some(
        ({ next }) => update.tabs!.find((tab) => tab.path === next.path)?.base !== next.base,
      )
    )
      this.#state.draftBatch = undefined
    const { project, active, tabs } = this.#state
    const selection = this.#selection.slice(0, 600)
    const changed = tabs.some(dirty)
    if (
      this.#context.projectId !== (project?.id ?? null) ||
      this.#context.currentFile !== active ||
      this.#context.selection !== selection ||
      this.#context.dirty !== changed
    ) {
      this.#context = {
        open: !!project,
        projectId: project?.id ?? null,
        projectName: project?.name ?? '',
        kind: project?.kind ?? null,
        currentFile: active,
        selection,
        dirty: changed,
      }
    }
    if (this.project && !this.#opening && (update.tabs || update.active !== undefined)) {
      clearTimeout(this.#timer)
      this.#timer = setTimeout(() => this.#onHide(), 350)
    }
    for (const listener of this.#listeners) listener()
  }
  #layoutKey(id: string) {
    return 'code/' + encodeURIComponent(this.#scope) + '/layout/' + id
  }
  #onHide = () => {
    void this.flushDrafts().catch((error) => this.notice(error))
  }
  async flushDrafts(): Promise<void> {
    clearTimeout(this.#timer)
    if (!this.project || this.#disposed || this.#opening) return
    const { active, tabs } = this.#state
    const layout: Layout = {
      active,
      tabs: tabs.map((tab) => (dirty(tab) ? { path: tab.path, draft: tab } : { path: tab.path })),
    }
    await writeData(this.#layoutKey(this.project.id), layout)
  }
  async #restoreTabs(project: WorkspaceProject): Promise<boolean> {
    const layout = await readData<Layout | null>(this.#layoutKey(project.id), null)
    if (!layout?.tabs.length) return false
    const tabs: BufferTab[] = []
    const memory = project.kind === 'sandbox' ? await this.#sandbox.exportFiles(project.lease) : undefined
    for (const entry of layout.tabs) {
      const path = relativeName(entry.path)
      if (entry.draft) {
        tabs.push({ ...entry.draft, path })
        continue
      }
      const fresh = memory
        ? memory.find((file) => file.path === path)
        : await this.read(path, project.lease).catch(() => null)
      if (fresh) tabs.push({ path, base: fresh, text: fresh.text })
    }
    this.assertCurrent(project.lease)
    const active = tabs.find((file) => file.path === layout.active)?.path ?? tabs.at(0)?.path ?? null
    this.#set({ tabs, active })
    return !!active
  }

  notice(reason: unknown): void {
    this.#set({ error: reason instanceof Error ? reason.message : String(reason ?? '') })
  }

  assertCurrent(lease: string) {
    const project = this.project
    if (!project || lease !== project.lease) throw new Error('项目已更改，请重新选择文件。')
    return project
  }
  #lease(): string {
    if (!this.project) throw new Error('请先选择项目。')
    return this.project.lease
  }
  async #call<A extends Extract<WorkspaceAction, { lease: string }>>(
    action: A,
  ): Promise<WorkspaceReply<A>> {
    const project = this.assertCurrent(action.lease)
    const result =
      project.kind === 'sandbox'
        ? await this.#sandbox.dispatch(action)
        : await this.#host.workspace!(action)
    this.assertCurrent(action.lease)
    return result
  }

  async refreshRecent(): Promise<void> {
    const request = ++this.#recentRequest
    const [local, folders] = await Promise.allSettled([
      this.#sandbox.recent(),
      this.desktop
        ? this.#host.workspace!({ type: 'recentFolders', scope: this.#scope })
        : Promise.resolve([]),
    ])
    if (request !== this.#recentRequest || this.#disposed) return
    this.#set({
      recent: local.status === 'fulfilled' ? local.value : this.#state.recent,
      desktopFolders: folders.status === 'fulfilled' ? folders.value : this.#state.desktopFolders,
      recentIssue:
        local.status === 'rejected' || folders.status === 'rejected'
          ? '部分最近项目暂时无法读取，请刷新后重试。'
          : '',
    })
  }
  #available() {
    if (this.#disposed) throw new Error('资料空间已切换，请重试。')
    if (this.#opening || this.#state.running || this.#state.writing)
      throw new Error('文件夹正在切换或执行操作，请稍后重试。')
    this.beforeSwitch?.(this.project)
  }
  async #beginSwitch() {
    this.#available()
    const tabs = this.#state.tabs
    await this.flushDrafts()
    this.#available()
    if (tabs !== this.#state.tabs && this.getContext().dirty)
      throw new Error('保存草稿期间编辑内容已变化，请核对后重新切换。')
    this.#opening = true
    this.#set({ opening: true })
  }
  async #switch(choose: () => Promise<WorkspaceProject | null>, main?: string) {
    await this.#beginSwitch()
    if (this.#disposed) throw new Error('资料空间已切换，请重试。')
    const prior = this.project
    try {
      const project = await choose()
      if (!project) return null
      if (this.#disposed) {
        if (project.kind === 'desktop')
          await this.#host.workspace?.({ type: 'close', lease: project.lease })
        throw new Error('资料空间已切换，请重试。')
      }
      if (project.lease === prior?.lease && project.id === prior.id) return prior
      if (prior && prior.kind !== project.kind) {
        if (prior.kind === 'desktop') await this.#host.workspace?.({ type: 'close', lease: prior.lease })
        else this.#sandbox.dispose()
      }
      this.#focus++
      this.#selection = ''
      this.#range = undefined
      const { recent, desktopFolders, recentIssue } = this.#state
      this.#set({ ...empty(), project, recent, desktopFolders, recentIssue, opening: true })
      await this.refresh()
      if (!(await this.#restoreTabs(project))) {
        const file = this.#state.files.find((row) => row.path === main) ?? fallback(this.#state.files)
        if (file) await this.openFile(file.path).catch((error) => this.notice(error))
      }
      return this.assertCurrent(project.lease)
    } catch (error) {
      // A partial open must not flush an empty layout over this project's saved drafts.
      const failed = this.project
      if (failed && failed !== prior && !this.#disposed) {
        await this.#call({ type: 'close', lease: failed.lease }).catch(() => undefined)
        const { recent, desktopFolders } = this.#state
        this.#set({ ...empty(), recent, desktopFolders, opening: true })
      }
      throw error
    } finally {
      if (!this.#disposed && this.project !== prior) await this.refreshRecent()
      this.#opening = false
      this.#set({ opening: false })
    }
  }
  choose(expectedId?: string, drop?: { ticket: string; check: () => void }) {
    return this.#switch(async () => {
      if (!this.desktop) throw new Error('请在电脑端选择本机目录。')
      drop?.check()
      return this.#host.workspace!({
        type: 'choose',
        scope: this.#scope,
        expectedId,
        ...(drop ? { dropTicket: drop.ticket } : {}),
      })
    })
  }
  async checkFolder() {
    if (this.#opening) throw new Error('文件夹正在切换，请稍后重试。')
    await this.#call({ type: 'checkFolder', lease: this.#lease() })
  }
  reopenFolder(id: string) {
    return this.#switch(async () => {
      if (!this.desktop) throw new Error('请在原电脑打开文件夹，或在本机导入 ZIP 副本。')
      return this.#host.workspace!({ type: 'reopenFolder', scope: this.#scope, id })
    })
  }
  async saveDelivery(id: string, name: string, bytes: Uint8Array) {
    const current = this.project
    if (current?.kind !== 'desktop' || current.id !== id)
      throw new Error('目标文件夹已变化，请重新确认交付位置。')
    if (this.#opening || this.#state.running || this.#state.writing)
      throw new Error('文件夹正在使用，请稍后再另存。')
    this.#set({ writing: true })
    try {
      const saved = await this.#call({ type: 'saveDelivery', lease: current.lease, name, bytes })
      if (saved) await this.refresh().catch((error) => this.notice(error))
      return saved
    } finally {
      this.#set({ writing: false })
    }
  }
  async forgetFolder(id: string) {
    if (!this.desktop) throw new Error('只能移除本机目录的最近记录。')
    if (this.project?.id === id) await this.close()
    if (this.#disposed) throw new Error('资料空间已切换，请重试。')
    await this.#host.workspace!({ type: 'forgetFolder', scope: this.#scope, id })
    await this.refreshRecent()
  }
  openLocal(id: string) {
    return this.#switch(() => this.#sandbox.open(id))
  }
  fromFiles(name: string, files: Record<string, string> | SourceFile[], main?: string) {
    const input = Array.isArray(files)
      ? files
      : Object.entries(files).map(([path, text]) => ({ path, text }))
    return this.#switch(() => this.#sandbox.create(name, input), main)
  }
  async importZip(file: File) {
    const { readZip } = await import('./archive')
    const { files, skipped } = await readZip(file)
    await this.fromFiles(file.name.replace(/\.zip$/i, ''), files)
    return skipped
  }
  async projectZip() {
    const project = this.assertCurrent(this.#lease())
    if (project.kind !== 'sandbox') throw new Error('只有沙盒项目需要导出 ZIP。')
    if (this.getContext().dirty) throw new Error('请先保存编辑器中的修改。')
    const files = await this.#sandbox.exportFiles(project.lease)
    const { makeZip } = await import('./archive')
    const contents = await makeZip(files)
    this.assertCurrent(project.lease)
    return { name: project.name.replace(/[\\/:*?"<>|]/g, '_') + '.zip', contents }
  }
  async exportZip(): Promise<void> {
    const { name, contents } = await this.projectZip()
    await this.#host.saveFile(name, 'application/zip', contents)
  }
  async renameSavedProject(id: string, name: string) {
    this.#available()
    this.#set({ writing: true })
    try {
      await this.#sandbox.renameSaved(id, name)
      await this.refreshRecent()
    } finally {
      if (!this.#disposed) this.#set({ writing: false })
    }
  }
  async copySavedProject(id: string, name: string) {
    this.#available()
    const saved = await this.#sandbox.saved(id)
    this.#available()
    return this.fromFiles(
      name,
      saved.files.map(({ path, text, bom, eol }) => ({
        path,
        text: (bom ? '\uFEFF' : '') + (eol === 'crlf' ? text.replaceAll('\n', '\r\n') : text),
      })),
    )
  }
  async exportSavedZip(id: string) {
    this.#available()
    const { files, name } = await this.#sandbox.saved(id)
    const { makeZip } = await import('./archive')
    const contents = await makeZip(files)
    this.#available()
    await this.#host.saveFile(name.replace(/[\\/:*?"<>|]/g, '_') + '.zip', 'application/zip', contents)
  }
  async removeLocal(id: string) {
    await this.#sandbox.remove(id)
    const { removeFolderGuides } = await import('../folder-guides/store')
    await Promise.all([writeData(this.#layoutKey(id), null), removeFolderGuides(this.#scope, id)])
    await this.refreshRecent()
  }
  async close() {
    await this.#beginSwitch()
    try {
      const project = this.project
      if (project) await this.#call({ type: 'close', lease: project.lease })
      this.#focus++
      const { recent, desktopFolders } = this.#state
      this.#set({ ...empty(), recent, desktopFolders, opening: true })
      await this.refreshRecent()
    } finally {
      this.#opening = false
      this.#set({ opening: false })
    }
  }

  async refresh() {
    const lease = this.#lease()
    const [tree, history] = await Promise.all([
      this.#call({ type: 'tree', lease }),
      this.#call({ type: 'history', lease }),
    ])
    this.assertCurrent(lease)
    this.#set({
      files: tree.files.sort((a, b) => a.path.localeCompare(b.path)),
      documents: tree.documents,
      documentsTruncated: tree.documentsTruncated,
      images: tree.images,
      imagesTruncated: tree.imagesTruncated,
      truncated: tree.truncated,
      history,
    })
  }
  read(path: string, lease = this.#lease()) {
    return this.#call({ type: 'read', lease, path: relativeName(path) })
  }

  async projectResult(raw: string, lease: string, version?: string): Promise<ProjectResult> {
    const path = outputPath(raw)
    const project = this.assertCurrent(lease)
    const files = projectDocument(path) ? this.#state.documents : this.#state.files
    if (!files?.some((f) => f.path === path))
      throw Error('未在当前项目找到可交付的文件 ' + path + '。请核对路径与保存状态。')
    if (this.isDirty(path)) throw Error('请先保存编辑器中的修改，再交付 ' + path + '。')
    if (project.kind === 'desktop') return this.#call({ type: 'projectResult', lease, path, version })
    const source = await this.read(path, lease)
    if (version !== undefined && version !== source.version)
      throw Error('项目文件已更新，请重新核对交付版本。')
    const contents = sourceBytes(source.text, source)
    return { version: source.version, size: contents.byteLength, ...(version ? { bytes: contents } : {}) }
  }
  async readDocument(path: string, lease: string, verify?: string) {
    if (
      this.assertCurrent(lease).kind !== 'desktop' ||
      !this.#state.documents?.some((d) => d.path === path)
    )
      throw Error('项目资料已变化，请刷新文件列表。')
    const snapshot = await this.#call({ type: 'readDocument', path, lease, verify })
    this.assertCurrent(lease)
    return snapshot
  }
  async readImage(path: string, lease: string, verify?: string) {
    const listed = () => this.#state.images?.find((f) => f.path === path)
    const project = this.assertCurrent(lease)
    if (
      project.kind !== 'desktop' ||
      !projectImage(path) ||
      this.#state.opening ||
      this.#state.writing ||
      !listed()
    )
      throw Error('请选择当前项目清单内的静态图片。')
    const snapshot = await this.#call({ type: 'readImage', path, lease, verify })
    this.assertCurrent(lease)
    const current = listed()
    if (
      this.#state.opening ||
      this.#state.writing ||
      !current ||
      current.size !== snapshot.size ||
      current.modified !== snapshot.modified ||
      (verify !== undefined && snapshot.version !== verify)
    )
      throw Error('项目图片已变化，请刷新目录并重新选择。')
    return snapshot
  }
  setContextParts(lease: string, parts: ContextPart[]) {
    this.assertCurrent(lease)
    validateContext(parts)
    this.#set({ contextParts: parts })
  }
  async inspectionSources(
    active: SourceFile,
    signal: AbortSignal,
    scope: 'file' | 'project',
    savedOnly = false,
    symbols?: SymbolScan,
  ) {
    const project = this.assertCurrent(this.#lease())
    const { projectSources } = await import('./compiler/project')
    signal.throwIfAborted()
    this.assertCurrent(project.lease)
    const memory = project.kind === 'sandbox' ? await this.#sandbox.exportFiles(project.lease) : undefined
    this.assertCurrent(project.lease)
    return projectSources(this, active, signal, scope, savedOnly, memory, symbols)
  }
  find(options: FindOptions, lease = this.#lease()) {
    return this.#call({ ...options, type: 'search', lease })
  }
  async searchSnapshot(lease: string) {
    // A single sandbox read avoids decrypting its entire project per file.
    // Native files remain behind the normal per-path, per-lease read action.
    if (this.assertCurrent(lease).kind === 'sandbox') return this.#sandbox.exportFiles(lease)
    const tree = await this.#call({ type: 'tree', lease })
    this.assertCurrent(lease)
    this.#set({
      files: tree.files.sort((a, b) => a.path.localeCompare(b.path)),
      documents: tree.documents,
      documentsTruncated: tree.documentsTruncated,
      images: tree.images,
      imagesTruncated: tree.imagesTruncated,
      truncated: tree.truncated,
    })
  }
  #forgetGitCheck = () => {
    this.#gitGeneration++
    if (this.#state.repositoryCheck) this.#set({ repositoryCheck: undefined })
  }
  #rememberGitCheck(info: GitSummary, generation: number) {
    if (generation !== this.#gitGeneration || this.#state.writing || this.#state.running) return
    const modified = !!(info.files.length || info.skipped)
    const branch = info.branch
    this.#set({
      repositoryBranch: branch || undefined,
      repositoryCheck:
        branch && (modified || !info.truncated) ? { branch, modified, at: Date.now() } : undefined,
    })
  }
  repositoryHead(lease: string) {
    if (this.assertCurrent(lease).kind !== 'desktop') throw Error('请在电脑上打开项目目录。')
    return this.#call({ type: 'repositoryHead', lease })
  }
  async gitStatus() {
    this.#forgetGitCheck()
    const generation = this.#gitGeneration
    const info = await this.#call({ type: 'gitStatus', lease: this.#lease() })
    this.#rememberGitCheck(info, generation)
    return info
  }
  showRepository(tab: RepositoryTab = 'changes') {
    if (this.project?.kind !== 'desktop') throw Error('请先在电脑端打开本机项目文件夹。')
    this.#set({ repositoryView: { tab, key: crypto.randomUUID() } })
  }
  closeRepository() {
    this.#set({ repositoryView: undefined })
  }
  repositoryWorktrees(lease = this.#lease()) {
    return this.#call({ type: 'repositoryWorktrees', lease })
  }
  async compareWorktree(folderId: string, lease = this.#lease()): Promise<WorktreeComparison> {
    this.#gitAvailable()
    const project = this.assertCurrent(lease)
    if (project.kind !== 'desktop') throw Error('请在本机仓库查看任务差异。')
    this.#worktreeReturn = undefined
    const drafts = this.#state.tabs.filter(dirty).map((tab) => tab.path)
    const plan = await this.#call({ type: 'worktreeCompare', lease, folderId, drafts })
    if (plan.status === 'ready' && project.id === plan.primaryId) {
      try {
        this.#available()
        checkDrafts(this.#state.tabs, plan.files)
      } catch (error) {
        return {
          ...plan,
          status: 'blocked',
          reason: error instanceof Error ? error.message : '原仓库仍有任务或文件正在编辑，请稍后再试。',
        }
      }
      this.#worktreeReturn = { id: plan.id, proof: JSON.stringify(plan) }
    }
    return plan
  }
  worktreeCommits(plan: WorktreeComparison, offset: number) {
    return this.#call({ type: 'worktreeCommits', id: plan.id, lease: plan.lease, offset })
  }
  worktreeDifference(plan: WorktreeComparison, path: string) {
    return this.#call({
      type: 'worktreeDifference',
      id: plan.id,
      lease: plan.lease,
      path: relativeName(path),
    })
  }
  async mergeWorktree(plan: WorktreeComparison) {
    const { lease } = plan
    const project = this.assertCurrent(lease)
    if (
      project.kind !== 'desktop' ||
      project.id !== plan.primaryId ||
      plan.status !== 'ready' ||
      this.#worktreeReturn?.proof !== JSON.stringify(plan)
    )
      throw Error('请在原仓库重新核对要合入的任务。')
    this.#worktreeReturn = undefined
    const tabs = this.#state.tabs
    try {
      this.#available()
      checkDrafts(tabs, plan.files)
    } catch (error) {
      await this.discard(plan).catch(() => {})
      throw error
    }
    this.#focus++
    this.#set({ writing: true, error: '' })
    try {
      const receipt = await this.#call({ type: 'worktreeMerge', lease, id: plan.id })
      try {
        const { update, notice } = await afterCheckout(this, lease, receipt.files, tabs)
        this.#set(update)
        if (notice) receipt.notice = notice
        await this.refresh()
      } catch {
        receipt.notice = '任务提交已合入，请刷新项目，核对原仓库的工作文件。'
      }
      return receipt
    } finally {
      if (this.project?.lease === lease) this.#set({ writing: false })
    }
  }
  async prepareWorktree(intent: WorktreeIntent, lease = this.#lease()) {
    this.#gitAvailable()
    if (this.assertCurrent(lease).kind !== 'desktop') throw Error('请先在电脑上打开原仓库。')
    this.#set({ writing: true })
    try {
      const plan = await this.#call({
        type: 'worktreePrepare',
        intent: { base: intent.base, branch: intent.branch },
        lease,
      })
      this.#worktreePlan = plan ? JSON.stringify(plan) : undefined
      return plan
    } finally {
      if (this.project?.lease === lease) this.#set({ writing: false })
    }
  }
  async applyWorktree(plan: WorktreePlan) {
    const { lease } = plan
    this.#gitAvailable()
    if (this.assertCurrent(lease).kind !== 'desktop' || this.#worktreePlan !== JSON.stringify(plan))
      throw Error('请重新核对工作树位置与起点。')
    this.#worktreePlan = undefined
    this.#set({ writing: true })
    try {
      const result = await this.#call({ type: 'worktreeApply', id: plan.id, lease })
      void this.refreshRecent().catch(() => {})
      return result
    } finally {
      if (this.project?.lease === lease) this.#set({ writing: false })
    }
  }
  async openWorktree(id: string, lease = this.#lease()) {
    const path = this.active?.path
    const opened = await this.#switch(async () => {
      if (!this.desktop || this.assertCurrent(lease).kind !== 'desktop') throw Error('请重新打开本机仓库。')
      return this.#host.workspace!({ type: 'reopenFolder', id, scope: this.#scope, worktreeFrom: lease })
    }, path)
    if (opened) void this.repositoryOverview(opened.lease).catch(() => {})
    return opened
  }
  showRemoteRequest(intent: RemoteIntent, lease = this.#lease()) {
    if (this.assertCurrent(lease).kind !== 'desktop') throw Error('请先打开电脑上的项目文件夹。')
    const request = localRequest(intent)
    this.#set({ repositoryView: { tab: 'remote', key: crypto.randomUUID(), request } })
  }
  repositoryRemotes(lease = this.#lease()) {
    return this.#call({ type: 'repositoryRemotes', lease })
  }
  #gitAvailable() {
    if (this.#disposed || !this.desktop) throw Error('请在当前电脑端操作。')
    if (this.#opening || this.#state.running || this.#state.writing) throw Error('请先等待当前操作结束。')
  }
  async prepareRemote(intent: RemoteIntent, lease = this.#lease()) {
    this.#gitAvailable()
    if (this.assertCurrent(lease).kind !== 'desktop') throw Error('请先打开电脑上的项目文件夹。')
    const request = localRequest(intent)
    const plan = await this.#call({ type: 'remotePrepare', intent: request, lease })
    try {
      checkDrafts(this.#state.tabs, plan.files)
    } catch (error) {
      await this.discard(plan)
      throw error
    }
    this.#remotePlan = JSON.stringify(plan)
    return plan
  }
  remoteTransition(plan: RemotePlan, path: string) {
    return this.#call({
      type: 'remoteTransition',
      lease: plan.lease,
      id: plan.id,
      path: relativeName(path),
    })
  }
  async stopRemote(plan: RemotePlan) {
    if (this.project?.lease === plan.lease)
      await this.#call({ type: 'remoteStop', id: plan.id, lease: plan.lease })
  }
  async applyRemote(plan: RemotePlan) {
    const { lease } = plan
    this.#gitAvailable()
    if (this.assertCurrent(lease).kind !== 'desktop' || this.#remotePlan !== JSON.stringify(plan))
      throw Error('请重新核对远程操作。')
    const tabs = this.#state.tabs
    checkDrafts(tabs, plan.files)
    this.#remotePlan = undefined
    this.#set({ writing: true, error: '' })
    if (plan.kind === 'advance') this.#focus++
    try {
      const receipt = await this.#call({ type: 'remoteApply', id: plan.id, lease })
      if (receipt.kind === 'advance') {
        try {
          const { update, notice } = await afterCheckout(this, lease, receipt.files, tabs)
          this.#set(update)
          if (notice) receipt.notice = notice
          await this.refresh()
        } catch {
          receipt.notice = '快进已完成，请重新打开项目核对工作文件。'
        }
      }
      return receipt
    } finally {
      if (this.project?.lease === lease) this.#set({ writing: false })
    }
  }
  async prepareClone(url: string) {
    this.#gitAvailable()
    const checked = endpointURL(address(url))
    this.#set({ writing: true })
    try {
      const plan = await this.#host.workspace!({ type: 'clonePrepare', scope: this.#scope, url: checked })
      if (plan && this.#disposed) {
        await this.cancelClone(plan)
        throw Error('资料空间已切换。')
      }
      this.#clonePlan = plan ? { id: plan.id, proof: JSON.stringify(plan) } : undefined
      return plan
    } finally {
      this.#set({ writing: false })
    }
  }
  async cancelClone(plan: Pick<ClonePlan, 'id'>) {
    if (this.#clonePlan?.id === plan.id) this.#clonePlan = undefined
    await this.#host.workspace?.({ type: 'cloneCancel', scope: this.#scope, id: plan.id })
  }
  async applyClone(plan: ClonePlan) {
    this.#gitAvailable()
    if (!this.#clonePlan || this.#clonePlan.proof !== JSON.stringify(plan))
      throw Error('请重新核对克隆目标。')
    this.#set({ writing: true })
    try {
      const receipt = await this.#host.workspace!({ type: 'cloneApply', scope: this.#scope, id: plan.id })
      if (this.#disposed) throw Error('资料空间已切换。')
      void this.refreshRecent().catch(() => {})
      return receipt
    } finally {
      this.#clonePlan = undefined
      this.#set({ writing: false })
    }
  }
  async repositoryOverview(lease = this.#lease()) {
    this.#forgetGitCheck()
    const generation = this.#gitGeneration
    const value = await this.#call({ type: 'repositoryOverview', lease })
    this.#rememberGitCheck(value, generation)
    return value
  }
  repositoryHistory(cursor?: string, lease = this.#lease()) {
    return this.#call({ type: 'repositoryHistory', cursor, lease })
  }
  repositoryCommit(id: string, index: number, lease = this.#lease()) {
    return this.#call({ type: 'repositoryCommit', id, index, lease })
  }
  repositoryPatch(id: string, index: number, path: string, lease = this.#lease()) {
    return this.#call({ type: 'repositoryPatch', id, index, path: relativeName(path), lease })
  }
  repositoryTransition(plan: RepositoryPlan, path: string) {
    return this.#call({
      type: 'repositoryTransition',
      id: plan.id,
      path: relativeName(path),
      lease: plan.lease,
    })
  }
  async prepareRepository(intent: RepositoryIntent, lease = this.#lease()) {
    if (this.assertCurrent(lease).kind !== 'desktop') throw Error('请先打开本机项目文件夹。')
    if (this.#opening || this.#state.running || this.#state.writing) throw Error('请先等待当前操作结束。')
    const plan = await this.#call({ type: 'repositoryPrepare', intent, lease })
    try {
      checkDrafts(this.#state.tabs, plan.files)
    } catch (error) {
      await this.discard(plan)
      throw error
    }
    this.#repositoryPlan = JSON.stringify(plan)
    return plan
  }
  async applyRepository(plan: RepositoryPlan) {
    const { lease } = plan
    if (this.assertCurrent(lease).kind !== 'desktop' || this.#repositoryPlan !== JSON.stringify(plan))
      throw Error('请重新核对仓库操作。')
    if (this.#opening || this.#state.running || this.#state.writing) throw Error('请先等待当前操作结束。')
    const tabs = this.#state.tabs
    checkDrafts(tabs, plan.files)
    this.#repositoryPlan = undefined
    this.#focus++
    this.#set({ writing: true, error: '' })
    try {
      const receipt = await this.#call({ type: 'repositoryApply', id: plan.id, lease })
      this.#set({ repositoryBranch: receipt.branch })
      if (receipt.files.length) {
        const { update, notice } = await afterCheckout(this, lease, receipt.files, tabs)
        this.#set(update)
        if (notice) receipt.notice = notice
      }
      try {
        await this.refresh()
      } catch {
        receipt.notice = [receipt.notice, '仓库操作已完成，请手动刷新文件树。'].filter(Boolean).join(' ')
      }
      return receipt
    } finally {
      if (this.project?.lease === lease) this.#set({ writing: false })
    }
  }
  gitPatch(path: string, layer: GitLayer) {
    return this.#call({ type: 'gitPatch', lease: this.#lease(), path: relativeName(path), layer })
  }
  gitFileHistory(path: string, lease: string) {
    return this.#call({ type: 'gitFileHistory', lease, path: relativeName(path) })
  }
  gitFileSnapshot(path: string, id: string, index: number, lease: string) {
    return this.#call({ type: 'gitFileSnapshot', lease, path: relativeName(path), id, index })
  }
  prepareGit(intent: GitIntent, lease = this.#lease()) {
    if (this.assertCurrent(lease).kind !== 'desktop') throw new Error('仅本机 Git 项目可用。')
    if (this.#opening || this.#state.running || this.#state.writing)
      throw new Error('请先等待当前操作结束。')
    return this.#call({ type: 'gitPrepare', lease, intent })
  }
  async applyGit(plan: GitPlan, message?: GitMessage, blocks?: number[]) {
    if (this.assertCurrent(plan.lease).kind !== 'desktop') throw new Error('项目已更改，请重新审阅。')
    if (this.#opening || this.#state.running || this.#state.writing)
      throw new Error('请先等待当前操作结束。')
    this.#set({ writing: true, error: '' })
    try {
      // Git changes only its local index/branch. Never reload editor tabs
      // or record this as a work-tree file checkpoint.
      return await this.#call({ type: 'gitApply', lease: plan.lease, id: plan.id, message, blocks })
    } finally {
      if (this.project?.lease === plan.lease) this.#set({ writing: false })
    }
  }
  backup(id: string, path: string, lease = this.#lease()) {
    return this.#call({ type: 'backup', lease, id, path: relativeName(path) })
  }
  turnHistory(query: TurnQuery, lease: string, focus?: string, compare = false) {
    return this.#call({ type: 'turnHistory', query, lease, focus, compare })
  }
  turnBlocker(path: string) {
    const key = path.toLowerCase()
    for (const tab of this.#state.tabs) {
      if (tab.path.toLowerCase() !== key) continue
      if (tab.path !== path) return '编辑器打开了仅大小写不同的路径，请先核对。'
      if (dirty(tab)) return '编程台有未保存的草稿，请先处理草稿。'
    }
    return ''
  }
  #checkTurn(lease: string, paths: string[]) {
    this.assertCurrent(lease)
    this.#available()
    for (const path of paths) {
      const reason = this.turnBlocker(path)
      if (reason) throw Error(path + ' · ' + reason)
    }
  }
  async turnPreview(selection: TurnSelection, lease: string) {
    const request = structuredClone(selection)
    this.#checkTurn(lease, request.paths)
    const plan = await this.#call({ type: 'turnPreview', lease, selection: request })
    const paths = plan.files.map((file) => file.path)
    try {
      if (
        plan.lease !== lease ||
        plan.mode !== request.mode ||
        paths.length !== request.paths.length ||
        paths.some((path, i) => path !== request.paths[i])
      )
        throw Error('预览文件与所选内容不符，请重新核对。')
      this.#checkTurn(lease, paths)
      this.#turnPlans.set(plan, { lease, id: plan.id, paths })
      return plan
    } catch (error) {
      void this.discard(plan).catch(() => {})
      throw error
    }
  }
  turnCommit(plan: TurnPlan) {
    const prepared = this.#turnPlans.get(plan)
    if (!prepared) throw Error('请重新预览本次更改。')
    this.#turnPlans.delete(plan)
    const { id, paths, lease } = prepared
    this.#checkTurn(lease, paths)
    return this.commit({ type: 'turnCommit', lease, planId: id })
  }
  isDirty(path: string) {
    return this.#state.tabs.some((item) => item.path === path && dirty(item))
  }
  async openFile(
    input: string,
    line = 0,
    column = 1,
    reload = false,
    length = 0,
    expected?: string,
    acceptLoaded?: (file: FileSnapshot) => boolean,
  ): Promise<void> {
    const path = relativeName(input)
    const focus = ++this.#focus
    const lease = this.#lease()
    const tab = this.#state.tabs.find((entry) => entry.path === path)
    if (tab && expected !== undefined && tab.text !== expected)
      throw new Error('符号位置已过期，请重新查找。')
    if (!tab || reload) {
      const loaded = await this.read(path, lease)
      // Navigation from a reply can expire while the unopened tab is loading.
      if (focus !== this.#focus || (acceptLoaded && !acceptLoaded(loaded))) return
      if (expected !== undefined && loaded.text !== expected)
        throw new Error('文件在分析后已有更改，请重新查找。')
      if (tab && this.#state.tabs.find((t) => t.path === path) !== tab)
        throw new Error('内容已更新，请重新打开。')
      this.#set({
        tabs: [
          ...this.#state.tabs.filter((entry) => entry.path !== path),
          { path, text: loaded.text, base: loaded },
        ],
      })
    }
    this.#set({ active: path, target: line > 0 ? { path, line, column, length } : undefined, error: '' })
  }
  /** Replace the base and editor text together. No intermediate clean tab is
   * exposed to draft persistence. Saving still goes through prepare/apply. */
  async reconcileDraft(
    lease: string,
    draft: BufferTab,
    saved: FileSnapshot,
    text: string,
    check: () => void,
  ) {
    const path = relativeName(draft.path)
    const ready = (expected: BufferTab) => {
      this.assertCurrent(lease)
      if (
        this.#disposed ||
        this.#opening ||
        this.#state.writing ||
        this.#state.running ||
        this.active !== expected ||
        this.#state.draftBatch?.entries.some(({ next }) => next.path === path)
      )
        throw Error('草稿或项目已变化，请重新核对。')
    }
    const replace = (current: BufferTab, next: BufferTab) => {
      ready(current)
      this.#focus++
      this.#range = undefined
      this.#selection = ''
      this.#set({
        tabs: this.#state.tabs.map((item) => (item === current ? next : item)),
        target: undefined,
      })
    }
    ready(draft)
    check()
    if (!draft.base || !dirty(draft) || draft.base.path !== path || saved.path !== path)
      throw Error('请重新打开原文件核对草稿。')
    validateText(text)
    sourceBytes(text, saved)
    const focus = this.#focus
    const latest = await this.read(path, lease)
    check()
    if (
      this.#focus !== focus ||
      latest.path !== path ||
      latest.version !== saved.version ||
      latest.text !== saved.text ||
      latest.eol !== saved.eol ||
      latest.bom !== saved.bom
    )
      throw Error('文件又有变化。草稿已保留，请重新比较。')
    const next = { path, base: latest, text }
    replace(draft, next)
    return { next, undo: () => replace(next, draft) }
  }
  newFile(input: string) {
    const path = relativeName(input.trim())
    this.#lease()
    if (
      [...this.#state.tabs, ...this.#state.files].some(
        (file) => file.path.toLowerCase() === path.toLowerCase(),
      )
    )
      throw new Error('同名文件已经存在。')
    this.#focus++
    this.#set({
      tabs: [...this.#state.tabs, { path, text: '', base: null }],
      active: path,
      target: undefined,
    })
  }
  closeFile(path: string, discard = false): boolean {
    if (!discard && this.isDirty(path)) return false
    this.#focus++
    const tabs = this.#state.tabs.filter((file) => file.path !== path)
    this.#set({
      tabs,
      active: this.#state.active === path ? (tabs.at(-1)?.path ?? null) : this.#state.active,
    })
    return true
  }
  update(
    path: string,
    text: string,
    selection: string,
    range?: Pick<CodeSelection, 'fromLine' | 'fromColumn' | 'toLine' | 'toColumn'>,
  ) {
    if (path !== this.#state.active) return
    const file = this.active
    const different = file?.text !== text
    const moved =
      range &&
      (range.fromLine !== this.#range?.fromLine ||
        range.fromColumn !== this.#range.fromColumn ||
        range.toLine !== this.#range.toLine ||
        range.toColumn !== this.#range.toColumn)
    this.#range = range ? { ...range, path, text: selection, dirty: !!file && dirty(file) } : undefined
    if (!different && this.#selection === selection && !moved) return
    this.#selection = selection
    this.#set(
      different
        ? { tabs: this.#state.tabs.map((row) => (row.path === path ? { ...row, text } : row)) }
        : {},
    )
  }
  prepare(title: string, files: FileChange[], runId?: string, lease = this.#lease()) {
    return this.#call({ type: 'prepare', lease, files, title, runId })
  }
  async timelineSnapshot(input: string, lease: string, signal: AbortSignal): Promise<TimelineSnapshot> {
    const path = relativeName(input)
    signal.throwIfAborted()
    this.assertCurrent(lease)
    await this.refresh()
    signal.throwIfAborted()
    this.assertCurrent(lease)
    const { files, tabs, history, truncated } = this.#state
    const tab = tabs.find((entry) => entry.path === path)
    const listed = files.some((file) => file.path === path)
    // Never infer deletion from a truncated tree. A known open file may
    // still be read through the ordinary path-checked workspace bridge.
    const saved = listed || (truncated && !!tab?.base) ? await this.read(path, lease) : null
    signal.throwIfAborted()
    this.assertCurrent(lease)
    if (tabs !== this.#state.tabs) throw new Error('读取期间草稿有变化，请刷新文件历史。')
    const conflict =
      !saved && truncated
        ? '目录未完整载入，无法确认目标文件是否存在。'
        : tab && tab.base?.version !== saved?.version
          ? '此文件在工作台外有变更。请核对最新版本并保留所需草稿，再重新打开。'
          : ''
    return {
      lease,
      path,
      tabs,
      current: tab?.text ?? saved?.text ?? null,
      saved,
      history: history.filter((row) => row.paths.includes(path)),
      dirty: !!tab && dirty(tab),
      conflict,
    }
  }
  stageRestore(snapshot: TimelineSnapshot, change: DraftFile, title: string, signal: AbortSignal) {
    if (snapshot.conflict) throw new Error(snapshot.conflict)
    if (change.path !== snapshot.path || change.before !== (snapshot.current ?? ''))
      throw conflict(snapshot.path)
    validateText(change.text)
    return this.#stageBatch(
      {
        lease: snapshot.lease,
        tabs: snapshot.tabs,
        sources: [{ path: snapshot.path, text: change.before }],
        versions: new Map([[snapshot.path, snapshot.saved?.version ?? null]]),
      },
      [change],
      title,
      'restore',
      signal,
    )
  }
  stageRename(input: BatchSnapshot, files: DraftFile[], title: string, signal: AbortSignal) {
    return this.#stageBatch(input, files, title, 'rename', signal)
  }
  stageReplace(input: BatchSnapshot, files: DraftFile[], title: string, signal: AbortSignal) {
    return this.#stageBatch(input, files, title, 'replace', signal)
  }
  async #stageBatch(
    input: BatchSnapshot,
    files: DraftFile[],
    title: string,
    kind: DraftBatch['kind'],
    signal: AbortSignal,
  ) {
    const { lease } = input
    const ensure = () => {
      signal.throwIfAborted()
      this.assertCurrent(lease)
      if (this.#opening || this.#state.running || this.#state.writing)
        throw new Error('请先等待当前操作结束。')
      if (input.tabs !== this.#state.tabs) throw new Error('编辑器内容已变，请重新核对差异。')
    }
    ensure()
    if (!files.length) throw new Error('没有要更改的文件。')
    const memory = this.project?.kind === 'sandbox' ? await this.#sandbox.exportFiles(lease) : undefined
    if (!memory && files.some((file) => input.versions.get(file.path) === null)) await this.refresh()
    const drafts: DraftBatch['entries'] = []
    const tabs = new Map(input.tabs.map((tab) => [tab.path, tab]))
    const text = new Map(input.sources.map((file) => [file.path, file.text]))
    for (const change of files) {
      ensure()
      const path = relativeName(change.path)
      const version = input.versions.get(path)
      const prior = tabs.get(path)
      if (
        version === undefined ||
        text.get(path) !== change.before ||
        (prior && (prior.text !== change.before || (prior.base?.version ?? null) !== version))
      )
        throw conflict(path)
      let base: FileSnapshot | null = null
      if (version === null) {
        if (
          (!prior && (kind !== 'restore' || change.before !== '' || this.#state.truncated)) ||
          prior?.base ||
          (memory ?? this.#state.files).some((file) => file.path.toLowerCase() === path.toLowerCase())
        )
          throw conflict(path)
      } else {
        const actual = memory ? memory.find((file) => file.path === path) : await this.read(path, lease)
        if (!actual || actual.version !== version) throw conflict(path)
        base = prior?.base ?? actual
      }
      const next = { path, text: change.text, base }
      drafts.push({ change, prior, next })
      tabs.set(path, next)
    }
    // Publish once, only after all versions and the original editor snapshot
    // have passed validation. No file plan or disk write is issued here.
    ensure()
    this.#focus++
    const draftBatch = {
      kind,
      title,
      count: files.reduce((n, f) => n + (f.occurrences ?? f.edits.length), 0),
      previousActive: this.#state.active,
      entries: drafts,
    }
    const target =
      kind === 'restore'
        ? {
            path: files[0].path,
            line: files[0].before.slice(0, files[0].edits[0]?.from ?? 0).split('\n').length,
            column: 1,
          }
        : undefined
    this.#set({
      tabs: [...tabs.values()],
      draftBatch,
      error: '',
      active: target?.path ?? this.#state.active,
      target,
    })
  }
  canRevertBatch() {
    const batch = this.#state.draftBatch
    return (
      !!batch &&
      batch.entries.every(({ next }) =>
        this.#state.tabs.some(
          (tab) => tab.path === next.path && tab.base === next.base && tab.text === next.text,
        ),
      )
    )
  }
  revertBatch() {
    const batch = this.#state.draftBatch
    if (!batch || !this.canRevertBatch()) throw new Error('相关草稿有后续修改，无法整体撤销。')
    if (this.#opening || this.#state.writing || this.#state.running)
      throw new Error('请先等待当前操作结束。')
    this.#focus++
    const prior = new Map(batch.entries.map((e) => [e.next.path, e.prior]))
    const tabs = this.#state.tabs.flatMap((tab) => {
      if (!prior.has(tab.path)) return [tab]
      const before = prior.get(tab.path)
      return before ? [before] : []
    })
    const active = [this.#state.active, batch.previousActive].find((path) =>
      tabs.some((tab) => tab.path === path),
    )
    this.#set({
      draftBatch: undefined,
      undoneBatch: batch,
      tabs,
      active: active ?? tabs.at(-1)?.path ?? null,
      target: undefined,
      error: '',
    })
  }
  async redoBatch() {
    const { undoneBatch: batch, tabs } = this.#state
    if (!batch || this.#redoing) return
    const controller = (this.#redoing = new AbortController())
    try {
      // Use the same all-files version check as the first application. Keep
      // only the affected files after undo, not the whole analysis snapshot.
      const input = {
        lease: this.#lease(),
        tabs,
        sources: batch.entries.map(({ change }) => ({ path: change.path, text: change.before })),
        versions: new Map(batch.entries.map(({ next }) => [next.path, next.base?.version ?? null])),
      }
      await this.#stageBatch(
        input,
        batch.entries.map(({ change }) => change),
        batch.title,
        batch.kind,
        controller.signal,
      )
    } catch (reason) {
      if (!controller.signal.aborted) throw reason
    } finally {
      this.#redoing = undefined
    }
  }
  forgetBatch() {
    this.#redoing?.abort()
    this.#set({ draftBatch: undefined, undoneBatch: undefined })
  }
  async prepareBatch() {
    const batch = this.#state.draftBatch
    if (!batch) throw new Error('本次操作已结束，请用“审阅”查看当前草稿。')
    const files = this.#state.tabs.filter(
      (tab) => dirty(tab) && batch.entries.some((e) => e.next.path === tab.path),
    )
    if (!files.length) throw new Error('当前内容与已保存的项目一致。')
    return this.prepare(
      batch.title,
      files.map((tab) => ({ path: tab.path, text: tab.text, previous: tab.base?.version ?? null })),
    )
  }
  async prepareOpen(all = false): Promise<ChangePlan> {
    const tabs = this.#state.tabs.filter((tab) => dirty(tab) && (all || tab.path === this.#state.active))
    if (!tabs.length) throw new Error('没有未保存的修改。')
    return this.prepare(
      '保存编辑器内容',
      tabs.map((tab) => ({ path: tab.path, text: tab.text, previous: tab.base?.version ?? null })),
    )
  }
  async discard(plan: Pick<ChangePlan, 'lease' | 'id'>): Promise<void> {
    if (this.#worktreeReturn?.id === plan.id) this.#worktreeReturn = undefined
    if (this.project?.lease === plan.lease)
      await this.#call({ type: 'discard', lease: plan.lease, planId: plan.id })
  }
  private async commit(
    action: Extract<WorkspaceAction, { type: 'apply' | 'undo' | 'turnCommit' }>,
  ): Promise<WriteResult> {
    if (this.#state.writing || this.#state.running || this.#opening)
      throw new Error('请先等待正在执行的操作。')
    const initial = this.#state.tabs
    this.#set({ writing: true, error: '' })
    try {
      const result = await this.#call(action)
      const tabs: BufferTab[] = this.#state.tabs.flatMap((tab) => {
        const changed = initial.find((item) => item.path === tab.path)?.text !== tab.text
        if (result.removed.includes(tab.path)) return changed ? [{ ...tab, base: null }] : []
        const after = result.files.find((file) => file.path === tab.path)
        return after ? [{ path: tab.path, text: changed ? tab.text : after.text, base: after }] : [tab]
      })
      this.#set({
        tabs,
        active: tabs.some((tab) => tab.path === this.#state.active)
          ? this.#state.active
          : (tabs.at(-1)?.path ?? null),
      })
      await this.refresh().catch((error) => this.notice(error))
      return result
    } finally {
      this.#set({ writing: false })
    }
  }
  apply(plan: ChangePlan, paths?: string[], editor = false) {
    this.assertCurrent(plan.lease)
    for (const file of plan.files) {
      if (paths && !paths.includes(file.path)) continue
      const tab = this.#state.tabs.find((row) => row.path === file.path)
      if (editor && (!tab || tab.text !== file.text)) throw new Error('编辑器内容已改变，请重新审阅。')
      if (!editor && tab && dirty(tab)) throw new Error('请先保存或关闭 ' + file.path + ' 的未保存修改。')
    }
    return this.commit({ type: 'apply', lease: plan.lease, planId: plan.id, paths })
  }
  async save() {
    const plan = await this.prepareOpen()
    return this.apply(plan, undefined, true)
  }
  undo(id: string, lease = this.#lease(), reviewed?: string[]) {
    this.assertCurrent(lease)
    const row = this.#state.history.find((item) => item.id === id)
    if (!row || row.undone) throw new Error('此撤销记录不可用。')
    const paths = reviewed ?? row.paths.filter((path) => !row.undonePaths?.includes(path))
    if (paths.some((path) => this.turnBlocker(path)))
      throw new Error('相关文件有未保存修改或同名草稿，无法撤销。')
    return this.commit({ type: 'undo', lease, id, reviewed: paths })
  }

  async prepareCommand(
    command: WorkspaceCommand,
    runId?: string,
    lease = this.#lease(),
  ): Promise<LocalCommand> {
    const project = this.assertCurrent(lease)
    if (project.kind !== 'desktop') throw new Error('此项目只支持内置运行器。')
    if (command.program === 'npm' && dirtyInputs(this.#state)) throw Error('请先保存 package.json 的修改。')
    const plan = await this.#call({ type: 'prepareCommand', lease, command, runId })
    if (command.program === 'npm' && dirtyInputs(this.#state, plan.task?.entries)) {
      await this.discard(plan).catch(() => {})
      throw Error('请先保存项目清单或任务入口的修改。')
    }
    return { type: 'native', plan }
  }
  prepareScript(source: SourceFile, runId?: string, lease = this.#lease()): LocalCommand {
    this.assertCurrent(lease)
    const language = scriptKind(source.path)
    if (!language) throw new Error('请打开可独立运行的 JS、TS 或 Python 脚本。')
    return {
      type: 'isolated',
      lease,
      source: { path: source.path, text: source.text },
      runId,
      preview:
        '在隔离的 ' +
        scriptNames[language] +
        ' 运行器执行 ' +
        source.path +
        '\n仅运行下方代码，不联网、不读取项目目录。\n\n' +
        source.text,
    }
  }
  async prepareModules(
    source: SourceFile,
    signal: AbortSignal,
    runId?: string,
    lease = this.#lease(),
  ): Promise<LocalCommand> {
    this.assertCurrent(lease)
    const { prepareModules } = await import('./modules')
    const entry = {
      path: source.path,
      text: source.text,
      ...('version' in source && typeof source.version === 'string' && { version: source.version }),
    }
    const bundle = await prepareModules(this, entry, lease, signal, !!runId)
    signal.throwIfAborted()
    this.assertCurrent(lease)
    return { type: 'isolated', lease, source: entry, runId, bundle, preview: bundle.preview }
  }
  #output(id: string, text: string) {
    this.#set({
      runs: this.#state.runs.map((row) =>
        row.id === id ? { ...row, output: (row.output + text).slice(-128_000) } : row,
      ),
    })
  }
  stop() {
    this.#running?.abort()
  }
  run(action: LocalCommand, external?: AbortSignal) {
    return this.#execute(action, external)
  }
  // Both manual and assistant launches require this local dialog's snapshot.
  // Return only a local lookup ID. LocalCommand remains single-file for Python.
  async runPythonProject(
    project: import('./python-project/project').ReviewedPython,
    signal?: AbortSignal,
    runId?: string,
  ) {
    const result = await this.#execute(
      {
        type: 'isolated',
        lease: project.lease,
        source: { path: project.entry, text: '' },
        runId,
        preview: '',
      },
      signal,
      project,
    )
    return result.requestId
  }
  async #execute(
    action: LocalCommand,
    external?: AbortSignal,
    project?: import('./python-project/project').ReviewedPython,
  ) {
    const lease = action.type === 'native' ? action.plan.lease : action.lease
    this.assertCurrent(lease)
    if (
      action.type === 'native' &&
      action.plan.command.program === 'npm' &&
      dirtyInputs(this.#state, action.plan.task?.entries)
    ) {
      await this.discard(action.plan).catch(() => {})
      throw Error('清单或任务脚本有未保存的修改，请先保存再核对。')
    }
    if (this.#state.running || this.#state.writing || this.#opening)
      throw new Error('请先等待当前操作完成。')
    external?.throwIfAborted()
    const id = crypto.randomUUID()
    const ctrl = new AbortController()
    this.#running = ctrl
    const stop = () => ctrl.abort()
    external?.addEventListener('abort', stop, { once: true })
    const abort = () => {
      if (action.type === 'native')
        void this.#call({ type: 'stop', lease, requestId: id }).catch(() => undefined)
    }
    ctrl.signal.addEventListener('abort', abort, { once: true })
    const title =
      action.type === 'native'
        ? [action.plan.command.program, ...action.plan.command.args].join(' ')
        : scriptNames[scriptKind(action.source.path)!] +
          ' · ' +
          action.source.path +
          (action.checks
            ? ' · 用例 ' + action.checks.spec.exportName
            : project
              ? ' · 项目 ' + project.count + ' 个文件'
              : action.bundle
                ? ' · ' + action.bundle.units.length + ' 个文件'
                : '')
    const runId = action.type === 'native' ? action.plan.runId : action.runId
    const row: TerminalEntry = { id, title, runId, at: Date.now(), output: '' }
    if (action.type === 'native' && action.plan.task) row.task = action.plan.task
    let pythonResult: TerminalEntry['pythonResult']
    const local = project && {
      input: project.input,
      receive: ({ output, files }: import('../python/contracts').RunSummary) => {
        if (output.length || files.length) pythonResult = { output, files }
      },
    }
    this.#set({ running: true, runs: [row, ...this.#state.runs].slice(0, 12) })
    try {
      const result =
        action.type === 'native'
          ? await this.#call({ type: 'run', lease, planId: action.plan.id, requestId: id })
          : action.checks
            ? await (
                await import('./module-cases/execute')
              ).runCases(this, action, id, ctrl.signal, (checks) => {
                this.#set({
                  runs: this.#state.runs.map((item) => (item.id === id ? { ...item, checks } : item)),
                })
              })
            : action.bundle
              ? await (
                  await import('./preview')
                ).runJavaScript(action.bundle.code, id, ctrl.signal, (text) => this.#output(id, text))
              : await runIsolated(action.source, id, ctrl.signal, (text) => this.#output(id, text), local)
      this.#set({
        runs: this.#state.runs.map((item) =>
          item.id === id
            ? { ...item, result, output: result.output, pythonResult }
            : pythonResult && item.pythonResult
              ? { ...item, pythonResult: undefined }
              : item,
        ),
      })
      return result
    } catch (error) {
      this.#output(id, error instanceof Error ? error.message : '命令执行失败。')
      throw error
    } finally {
      external?.removeEventListener('abort', stop)
      ctrl.signal.removeEventListener('abort', abort)
      this.#running = undefined
      this.#set({ running: false })
      if (action.type === 'native') await this.refresh().catch((error) => this.notice(error))
    }
  }
  tools(taskAccess?: () => boolean): Tool[] {
    return this.project ? projectTools(this, this.project, taskAccess) : []
  }
  dispose() {
    this.#onHide()
    if (this.#clonePlan) void this.cancelClone(this.#clonePlan).catch(() => {})
    this.#redoing?.abort()
    this.#disposed = true
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.#onHide)
      window.removeEventListener('blur', this.#forgetGitCheck)
      document.removeEventListener('visibilitychange', this.#forgetGitCheck)
      document.removeEventListener('visibilitychange', this.#onHide)
    }
    this.stop()
    this.#detach?.()
    if (this.project?.kind === 'desktop')
      void this.#host.workspace?.({ type: 'close', lease: this.project.lease }).catch(() => undefined)
    this.#sandbox.dispose()
    this.#listeners.clear()
    this.#selection = ''
    this.#range = undefined
    this.#context = {
      open: false,
      projectId: null,
      projectName: '',
      kind: null,
      currentFile: null,
      selection: '',
      dirty: false,
    }
    this.#state = empty()
  }
}

export function createCodeWorkspace(
  platform: PlatformBridge,
  scope = 'guest',
  beforeSwitch?: (active: WorkspaceProject | null) => void,
) {
  return new CodeWorkspace(platform, scope, beforeSwitch)
}

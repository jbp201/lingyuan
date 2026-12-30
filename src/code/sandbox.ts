import { changedLines } from './turns/summary'
import { readData, writeData } from '../core/storage'
import {
  inspectTurn,
  priorInRun,
  returnedPath,
  verifyRemaining,
  TurnPlans,
  type TurnArchive,
} from './turns/history'
import type {
  ChangePlan,
  Checkpoint,
  FileSnapshot,
  SourceFile,
  WorkspaceAction,
  WorkspaceProject,
  WorkspaceReply,
  WriteResult,
} from './contracts'
import {
  conflict,
  findFiles,
  normalized,
  preparePlan,
  relativeName,
  selectChanges,
  sourceBytes,
  validateText,
} from './files'

interface Revision {
  info: Checkpoint
  files: {
    before: FileSnapshot | null
    after: string
    path: string
    afterText?: string
    afterSize?: number
    afterBom?: boolean
    afterEol?: FileSnapshot['eol']
  }[]
}
export interface LocalCard {
  id: string
  name: string
  updated: number
  count: number
}
interface Project {
  card: LocalCard
  files: FileSnapshot[]
  revisions: Revision[]
}
export const MAX_ARCHIVE = 16 * 1024 * 1024
export const MAX_SANDBOX_FILES = 600

function snapshot(file: SourceFile, previous?: FileSnapshot): FileSnapshot {
  const path = relativeName(file.path)
  validateText(file.text)
  const bom = previous?.bom ?? file.text.startsWith('\uFEFF')
  const text = normalized(!previous && bom ? file.text.slice(1) : file.text)
  const eol = previous?.eol ?? (file.text.includes('\r\n') ? 'crlf' : 'lf')
  const size = sourceBytes(text, { eol, bom }).length
  return { path, text, version: crypto.randomUUID(), size, modified: Date.now(), eol, bom }
}

function checkProject(files: FileSnapshot[]) {
  if (!files.length || files.length > MAX_SANDBOX_FILES)
    throw new Error('沙盒项目支持 1 到 600 个文本文件。')
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_ARCHIVE)
    throw new Error('沙盒项目的文本总量不能超过 16 MiB。')
  const seen = new Set<string>()
  for (const { path } of files) {
    const key = path.toLowerCase()
    if (seen.has(key)) throw new Error('存在同名文件，请核对大小写。')
    seen.add(key)
  }
  for (const path of seen) {
    let next = path
    while (next.includes('/')) {
      next = next.slice(0, next.lastIndexOf('/'))
      if (seen.has(next)) throw new Error('存在文件和文件夹同名的路径。')
    }
  }
}

function apply(project: Project, plan: ChangePlan, paths?: string[]): WriteResult {
  const selected = selectChanges(plan, paths)
  const info: Checkpoint = {
    id: crypto.randomUUID(),
    title: plan.title,
    at: Date.now(),
    runId: plan.runId,
    priorInRun: priorInRun(
      project.revisions.map((row) => row.info),
      plan.runId,
    ),
    paths: selected.map((f) => f.path),
    stats: plan.runId ? changedLines(selected) : undefined,
  }
  const revision: Revision = { info, files: [] }
  const files = new Map(project.files.map((file) => [file.path, file]))
  const changed: FileSnapshot[] = []
  for (const update of selected) {
    const current = files.get(update.path)
    if ((current?.version ?? null) !== update.previous) throw conflict(update.path)
    const next = snapshot(update, current)
    revision.files.push({
      path: next.path,
      before: current ?? null,
      after: next.version,
      afterText: next.text,
      afterSize: next.size,
      afterBom: next.bom,
      afterEol: next.eol,
    })
    files.set(next.path, next)
    changed.push(next)
  }
  project.files = [...files.values()]
  checkProject(project.files)
  let bytes = 0
  project.revisions = [revision, ...project.revisions].slice(0, 32).filter((row) => {
    bytes += row.files.reduce((sum, item) => sum + (item.before?.size ?? 0) + (item.afterSize ?? 0), 0)
    return bytes <= MAX_ARCHIVE
  })
  return { checkpoint: info, files: changed, removed: [] }
}

function undo(project: Project, id: string, reviewed?: string[]): WriteResult {
  const entry = project.revisions.find((item) => item.info.id === id)
  if (!entry || entry.info.undone) throw new Error('此撤销记录不可用。')
  verifyRemaining(entry.info, reviewed)
  const files = new Map(project.files.map((file) => [file.path, file]))
  const restored: FileSnapshot[] = []
  const removed: string[] = []
  for (const { path, before, after } of entry.files) {
    if (returnedPath(entry.info, path)) continue
    if (files.get(path)?.version !== after) throw conflict(path)
    if (before) {
      files.set(path, before)
      restored.push(before)
    } else {
      files.delete(path)
      removed.push(path)
    }
  }
  project.files = [...files.values()]
  checkProject(project.files)
  entry.info.undone = Date.now()
  delete entry.info.undonePaths
  return { checkpoint: entry.info, files: restored, removed }
}

export class Sandbox {
  private active?: WorkspaceProject
  private plans = new Map<string, ChangePlan>()
  private turns = new TurnPlans()

  private readonly prefix: string
  private pending = Promise.resolve()
  constructor(scope: string) {
    this.prefix = 'code/' + encodeURIComponent(scope) + '/'
  }

  private async serialized<T>(operation: () => Promise<T>): Promise<T> {
    const run = () => (navigator.locks ? navigator.locks.request(this.prefix, operation) : operation())
    const work = this.pending.then(run)
    this.pending = work.then(
      () => undefined,
      () => undefined,
    )
    return work
  }
  private async load(id: string): Promise<Project> {
    const project = await readData<Project | null>(this.prefix + 'project/' + id, null)
    if (!project || project.card.id !== id) throw new Error('此沙盒项目已不存在。')
    return project
  }
  async recent(): Promise<LocalCard[]> {
    return (await readData<LocalCard[]>(this.prefix + 'cards', [])).sort((a, b) => b.updated - a.updated)
  }
  private async updateCard(card: LocalCard) {
    const list = await this.recent()
    await writeData(this.prefix + 'cards', [card, ...list.filter((item) => item.id !== card.id)])
  }
  async create(name: string, input: SourceFile[]): Promise<WorkspaceProject> {
    const files = input.map((file) => snapshot(file))
    checkProject(files)
    const card = {
      id: crypto.randomUUID(),
      name: name.trim().slice(0, 120) || '新项目',
      count: files.length,
      updated: Date.now(),
    }
    await this.serialized(async () => {
      const slot = this.prefix + 'project/' + card.id
      await writeData(slot, { card, files, revisions: [] })
      try {
        await this.updateCard(card)
      } catch (error) {
        await writeData(slot, null)
        throw error
      }
    })
    return this.open(card.id)
  }
  async open(id: string): Promise<WorkspaceProject> {
    const { card } = await this.load(id)
    this.active = { id, lease: crypto.randomUUID(), kind: 'sandbox', name: card.name }
    this.plans.clear()
    this.turns.clear()
    return { ...this.active }
  }
  async saved(id: string) {
    return this.serialized(async () => {
      if (this.active?.id === id) throw Error('请先关闭当前项目。')
      const { card, files } = await this.load(id)
      return { name: card.name, files }
    })
  }
  async renameSaved(id: string, label: string) {
    const name = label.trim()
    if (!name || name.length > 120 || /[\\/\p{Cc}]/u.test(name)) throw Error('请核对项目名。')
    return this.serialized(async () => {
      if (this.active?.id === id) throw Error('请先关闭当前项目。')
      const project = await this.load(id)
      const updated = { ...project, card: { ...project.card, name, updated: Date.now() } }
      const storage = this.prefix + 'project/' + id
      await writeData(storage, updated)
      try {
        await this.updateCard(updated.card)
      } catch (e) {
        await writeData(storage, project)
        throw e
      }
    })
  }
  async remove(id: string): Promise<void> {
    if (this.active?.id === id) throw new Error('请先关闭此项目。')
    await this.serialized(async () => {
      const cards = (await this.recent()).filter((item) => item.id !== id)
      await writeData(this.prefix + 'project/' + id, null)
      await writeData(this.prefix + 'cards', cards)
    })
  }
  dispose() {
    this.active = undefined
    this.plans.clear()
    this.turns.clear()
  }
  private require(lease: string): WorkspaceProject {
    if (!this.active || this.active.lease !== lease) throw new Error('项目已更改，请重新发起操作。')
    return this.active
  }
  private async mutate(
    lease: string,
    operation: (project: Project) => WriteResult | Promise<WriteResult>,
  ): Promise<WriteResult> {
    const project = this.require(lease)
    return this.serialized(async () => {
      const current = await this.load(project.id)
      this.require(lease)
      const result = await operation(current)
      this.require(lease)
      current.card.updated = Date.now()
      current.card.count = current.files.length
      await writeData(this.prefix + 'project/' + project.id, current)
      // The independent recent-list projection must not turn a completed write into a retry.
      await this.updateCard(current.card).catch(() => undefined)
      return result
    })
  }

  async dispatch<A extends WorkspaceAction>(action: A): Promise<WorkspaceReply<A>> {
    return this.handle(action) as Promise<WorkspaceReply<A>>
  }

  private archive(project: Project, lease: string): TurnArchive<FileSnapshot> {
    const current = new Map(project.files.map((file) => [file.path.toLowerCase(), file]))
    const revisions = new Map(project.revisions.map((row) => [row.info.id, row]))
    return {
      project: this.require(lease),
      history: project.revisions.map((r) => r.info),
      valid: () => this.require(lease),
      read: (path) => {
        const file = current.get(path.toLowerCase())
        if (file && file.path !== path) throw conflict(path)
        return file ?? null
      },
      copy: (id, path) => {
        const revision = revisions.get(id)
        const saved = revision?.files.find((item) => item.path === path)
        if (!saved || !revision) return
        const { before, after: written, afterText: text } = saved
        if (text === undefined) return { before, written }
        const eol = saved.afterEol ?? before?.eol ?? 'lf'
        const bom =
          saved.afterBom ??
          before?.bom ??
          saved.afterSize === sourceBytes(text, { eol, bom: false }).length + 3
        const size = sourceBytes(text, { eol, bom }).length
        if (saved.afterSize !== undefined && saved.afterSize !== size) return { before, written }
        return {
          before,
          written,
          after: { path, text, eol, bom, size, version: written, modified: revision.info.at },
        }
      },
    }
  }
  private async turnCommit(project: Project, lease: string, id: string): Promise<WriteResult> {
    const plan = await this.turns.consume(this.archive(project, lease), id)
    const files = new Map(project.files.map((file) => [file.path, file]))
    const result: WriteResult = { checkpoint: plan.checkpoint, files: [], removed: [] }
    for (const { path, to } of plan.changes) {
      if (to) {
        const next = { ...to, modified: Date.now() }
        files.set(path, next)
        result.files.push(next)
      } else {
        files.delete(path)
        result.removed.push(path)
      }
    }
    project.files = [...files.values()]
    checkProject(project.files)
    for (const row of project.revisions) row.info = plan.stamps.get(row.info.id) ?? row.info
    return result
  }

  private async handle(action: WorkspaceAction): Promise<WorkspaceReply<WorkspaceAction>> {
    if (!('lease' in action)) throw new Error('请创建沙盒项目，或导入 ZIP。')
    const current = this.require(action.lease)
    if (action.type === 'close') return this.dispose()
    if (action.type === 'checkFolder') {
      await this.load(current.id)
      this.require(action.lease)
      return
    }
    if (action.type === 'discard') {
      this.plans.delete(action.planId)
      this.turns.discard(action.planId)
      return
    }
    if (action.type === 'apply') {
      const plan = this.plans.get(action.planId)
      if (!plan) throw new Error('变更审阅已过期。')
      this.plans.delete(plan.id)
      return this.mutate(action.lease, (data) => apply(data, plan, action.paths))
    }
    if (action.type === 'undo')
      return this.mutate(action.lease, (data) => undo(data, action.id, action.reviewed))
    if (action.type === 'turnCommit')
      return this.mutate(action.lease, (data) => this.turnCommit(data, action.lease, action.planId))
    const project = await this.load(current.id)
    this.require(action.lease)
    const files = new Map(project.files.map((file) => [file.path, file]))
    const read = async (path: string) => files.get(relativeName(path)) ?? null
    switch (action.type) {
      case 'tree':
        return {
          files: project.files.map(({ path, modified, size }) => ({ path, modified, size })),
          truncated: false,
        }
      case 'read': {
        const file = await read(action.path)
        if (!file) throw new Error('找不到文件 ' + action.path)
        return file
      }
      case 'search':
        return findFiles(project.files, action, read)
      case 'prepare': {
        const plan = await preparePlan(
          { lease: action.lease, id: crypto.randomUUID(), title: action.title, runId: action.runId },
          action.files,
          read,
        )
        if (this.plans.size >= 12) this.plans.delete(this.plans.keys().next().value!)
        this.plans.set(plan.id, plan)
        return structuredClone(plan)
      }
      case 'history':
        return project.revisions.map((entry) => entry.info)
      case 'turnHistory':
        return inspectTurn(this.archive(project, action.lease), action.query, action.focus, action.compare)
      case 'turnPreview':
        return this.turns.prepare(
          this.archive(project, action.lease),
          action.selection,
          crypto.randomUUID(),
        )
      case 'backup': {
        const path = relativeName(action.path)
        const saved = project.revisions
          .find((entry) => entry.info.id === action.id)
          ?.files.find((row) => row.path === path)
        if (!saved) throw new Error('这条记录没有可查看的备份。')
        const file = files.get(path)
        const current = file?.version === saved.after
        return {
          path,
          before: saved.before?.text ?? null,
          text: saved.afterText ?? file?.text ?? '',
          current,
          exact: current || saved.afterText !== undefined,
        }
      }
      default:
        throw new Error('沙盒不支持系统命令，请使用内置 JavaScript 运行器。')
    }
  }
  async exportFiles(lease: string): Promise<FileSnapshot[]> {
    return (await this.load(this.require(lease).id)).files
  }
}

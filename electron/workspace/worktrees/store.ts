import type { WorktreeList, WorktreeRow } from '../../../src/code/worktrees/contracts'
import { relative, sep, isAbsolute } from 'node:path'
import { type Root, verifyRoot } from '../disk'
import { DesktopFolders } from '../folders'
import type { WorkspaceVault } from '../journal'
import { stat, metadata } from '../git-policy'
import { validOid } from '../git'
import { branchName } from '../repository/write'
import {
  bind,
  commonRoot,
  denyLink,
  expired,
  inspectLink,
  linked,
  realDirectory,
  verifyGitRoot,
  type LinkProof,
} from './layout'

export type Entry = {
  id: string
  primaryId: string
  branch: string
  base: string
  start: string
  created: number
  proof: LinkProof
}
const identity = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const physical = (v: unknown) => typeof v === 'string' && /^\d+:\d+$/.test(v)
const invalid = () => Error('本机工作树记录无法核对。请先保留现场，用原有 Git 工具检查。')
const missing = () => Error('两个目录都需要本机授权。请重新选择原仓库和工作树文件夹。')

/** Bookmarks, rather than paths from a gitfile, establish the two user grants.
 * Forgetting either bookmark suspends the relationship, but never removes files. */
export class WorktreeStore {
  readonly folders: DesktopFolders
  private readonly key: string
  constructor(
    private readonly vault: WorkspaceVault,
    owner: string,
    private readonly valid: () => void,
  ) {
    this.folders = new DesktopFolders(vault, owner, valid)
    this.key = 'workspace/' + owner + '/linked-v1'
  }
  private async records(): Promise<Entry[]> {
    this.valid()
    const text = await this.vault.read(this.key)
    this.valid()
    if (!text) return []
    try {
      const entries: Entry[] = JSON.parse(text)
      if (
        !Array.isArray(entries) ||
        entries.length > 512 ||
        new Set(entries.map((v) => v.id)).size !== entries.length
      )
        throw invalid()
      for (const row of entries) {
        const p = row.proof
        if (
          !identity(row.id) ||
          !identity(row.primaryId) ||
          row.id === row.primaryId ||
          !validOid(row.start) ||
          !Number.isSafeInteger(row.created) ||
          typeof p.admin !== 'string' ||
          ![p.commonNode, p.poolNode, p.linkNode, p.privateNode].every(physical)
        )
          throw invalid()
        branchName(row.branch)
        branchName(row.base)
      }
      return entries
    } catch {
      throw invalid()
    }
  }
  async attach(root: Root) {
    const meta = await stat(metadata(root)).catch(() => null)
    if (!meta?.isFile()) return
    try {
      const entry = (await this.records()).find((e) => e.id === root.project.id)
      if (!entry) return
      const authorized = await this.folders.list()
      if (!authorized.some((f) => f.id === entry.id && f.location === root.base)) throw missing()
      const primary = await this.folders.reopen(entry.primaryId)
      await bind(root, { primary, branch: entry.branch, proof: entry.proof })
    } catch {
      denyLink(root)
    }
    this.valid()
  }
  async checkRoom(primary: Root, target: Root) {
    const bookmarks = await this.folders.list()
    if (
      primary.project.sessionOnly ||
      !bookmarks.some((f) => f.id === primary.project.id && f.location === primary.base)
    )
      throw missing()
    const entries = await this.records()
    for (const row of entries) {
      const base = bookmarks.find((f) => f.id === row.id)?.location
      if (!base) continue
      const offset = relative(base, target.base)
      if (!isAbsolute(offset) && offset !== '..' && !offset.startsWith('..' + sep))
        throw Error('请使用已有工作树之外的空文件夹。')
    }
    if (entries.length >= 512) throw Error('工作树记录较多，请在原有 Git 工具中操作。')
    if (
      entries.some(
        (e) =>
          e.id === target.project.id || e.primaryId === target.project.id || e.id === primary.project.id,
      )
    )
      throw Error('此文件夹已有工作树关系，请换一个空文件夹，或先核对原来的工作树。')
    this.valid()
  }
  async register(primary: Root, target: Root, entry: Entry) {
    await this.checkRoom(primary, target)
    await inspectLink(primary, target, entry.branch, entry.proof)
    const rows = await this.records()
    this.valid()
    await this.vault.write(this.key, JSON.stringify([entry, ...rows]))
    this.valid()
    await this.folders.store(primary)
    await this.folders.store(target)
    await this.assertRegistration(primary, target, entry)
  }
  private async assertRegistration(primary: Root, target: Root, entry: Entry) {
    if (entry.primaryId !== primary.project.id || entry.id !== target.project.id) throw expired()
    await verifyRoot(primary)
    const source = await this.folders.reopen(primary.project.id)
    if (source.base !== primary.base || source.node !== primary.node) throw expired()
    await bind(target, { primary, proof: entry.proof, branch: entry.branch })
    this.valid()
  }
  async inspect(root: Root): Promise<WorktreeList> {
    await verifyGitRoot(root)
    const home = commonRoot(root)
    const rows = (await this.records()).filter((e) => e.primaryId === home.project.id)
    const bookmarks = new Map((await this.folders.list()).map((folder) => [folder.id, folder]))
    const entries: WorktreeRow[] = []
    for (const row of rows) {
      this.valid()
      const saved = bookmarks.get(row.id)
      let status: WorktreeRow['status'] = 'permission'
      if (saved && bookmarks.has(home.project.id)) {
        try {
          const target = await this.folders.reopen(row.id)
          await inspectLink(home, target, row.branch, row.proof)
          status = 'ready'
        } catch {
          status = 'changed'
        }
      }
      entries.push({
        id: row.id,
        name: saved?.name ?? '',
        branch: row.branch,
        base: row.base,
        start: row.start,
        created: row.created,
        status,
      })
    }
    this.valid()
    return { primary: { id: home.project.id, name: home.project.name }, entries }
  }
  /** Bind the exact pair selected in this profile. A missing task grant
   * permits only a read-only comparison in an already open primary repo.
   * Never infer the task path from a Git marker or a renderer argument. */
  async comparison(
    root: Root,
    id: string,
  ): Promise<{ primary: Root; task?: Root; entry: Entry; reason?: string }> {
    this.valid()
    if (!identity(id) || (linked(root) && root.project.id !== id)) throw missing()
    await verifyGitRoot(root)
    const primary = commonRoot(root)
    const entry = (await this.records()).find(
      (row) => row.id === id && row.primaryId === primary.project.id,
    )
    if (!entry) throw missing()
    const saved = await this.folders.reopen(primary.project.id)
    if (
      saved.node !== primary.node ||
      saved.base !== primary.base ||
      (await realDirectory(metadata(primary))) !== entry.proof.commonNode
    )
      throw expired()
    this.valid()
    if (!(await this.folders.list()).some((row) => row.id === id)) {
      if (linked(root)) throw missing()
      return {
        primary,
        entry,
        reason: '任务目录的授权已移除。仅展示原仓库内登记分支的差异，请先重新授权原任务目录。',
      }
    }
    try {
      const task = await this.folders.reopen(id)
      if (linked(root) && (task.base !== root.base || task.node !== root.node)) throw expired()
      await this.assertRegistration(primary, task, entry)
      return { primary, task, entry }
    } catch {
      this.valid()
      if (linked(root)) throw expired()
      return {
        primary,
        entry,
        reason: '任务目录、分支或双向登记已变化。只能对照原仓库内的分支，请先核对工作树位置。',
      }
    }
  }
  async open(root: Root, id: string) {
    this.valid()
    if (!identity(id) || root.project.id === id) throw expired()
    await verifyGitRoot(root)
    const source = commonRoot(root)
    if (linked(root) && id === source.project.id) {
      const parent = await this.folders.reopen(id)
      if (parent.base !== source.base || parent.node !== source.node) throw expired()
      await verifyGitRoot(parent)
      this.valid()
      return parent
    }
    const row = (await this.records()).find((e) => e.id === id && e.primaryId === source.project.id)
    if (!row) throw missing()
    const target = await this.folders.reopen(id)
    await this.assertRegistration(source, target, row)
    return target
  }
}

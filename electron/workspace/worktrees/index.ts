import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import type { WorktreeIntent, WorktreePlan, WorktreeReceipt } from '../../../src/code/worktrees/contracts'
import { presentFolder } from '../folders'
import type { Root } from '../disk'
import { ensureState, gitState, withLockedIndex } from '../git-index'
import { repository } from '../git-policy'
import { bind, checkPool, inspectLink, linked } from './layout'
import { checkAttributes, destination, drift, empty, request, snapshot, startPoint } from './snapshot'
import type { WorktreeStore } from './store'
import { WorktreeReturn } from './return'

type Pending = { intent: WorktreeIntent; target: Root; plan: WorktreePlan; proof: string }
const expired = () => Error('工作树审阅已失效，请重新选择空目录并核对。')

// The caller authorizes one exact empty directory and one new branch. A
// failure never triggers worktree remove, branch deletion, pruning or repair.
export class WorktreeActions {
  private pending?: Pending
  readonly integration: WorktreeReturn
  constructor(
    private readonly source: Root,
    private readonly store: WorktreeStore,
    private readonly owner: string,
    private readonly pick: () => Promise<string | null>,
    private readonly valid: () => void,
  ) {
    this.integration = new WorktreeReturn(source, store, valid)
  }
  clear() {
    this.pending = undefined
    this.integration.clear()
  }
  discard(id: string) {
    if (this.pending?.plan.id === id) this.clear()
    this.integration.discard(id)
  }
  list() {
    return this.store.inspect(this.source)
  }
  open(id: string) {
    return this.store.open(this.source, id)
  }
  async prepare(value: WorktreeIntent) {
    this.clear()
    this.valid()
    const intent = request(value)
    if (linked(this.source)) throw Error('请从原仓库创建工作树。')
    const repo = await repository(this.source, 'checkout')
    if (!repo.ref || !repo.head) throw Error('请先在本地分支完成首次提交。')
    const initial = await startPoint(repo, intent)
    this.valid()
    const choice = await this.pick()
    this.valid()
    if (!choice) return null
    const target = await destination(this.source, choice, this.owner)
    await this.store.checkRoom(this.source, target)
    const current = await snapshot(this.source, target, intent)
    if (
      current.start !== initial ||
      repo.head !== current.repo.head ||
      repo.location !== current.repo.location ||
      repo.ref !== current.repo.ref
    )
      throw drift()
    const plan: WorktreePlan = {
      ...intent,
      id: randomUUID(),
      lease: this.source.project.lease,
      expires: Date.now() + 10 * 60_000,
      start: current.start,
      source: this.source.project.name,
      destination: presentFolder(target.project).location ?? target.project.name,
      files: current.files.length,
      bytes: current.bytes,
      localChanges: current.localChanges,
    }
    this.valid()
    this.pending = { intent, target, plan, proof: current.proof }
    return structuredClone(plan)
  }
  async apply(id: string): Promise<WorktreeReceipt> {
    const pending = this.pending
    if (!pending || pending.plan.id !== id) throw expired()
    this.clear()
    const { intent, target, proof, plan } = pending
    const valid = () => {
      this.valid()
      if (Date.now() > plan.expires) throw expired()
    }
    valid()
    await this.store.checkRoom(this.source, target)
    const current = await snapshot(this.source, target, intent)
    const { repo, start, files, tree } = current
    if (current.proof !== proof) throw drift()
    if ((await checkPool(this.source, intent.branch, target)) !== current.poolNode) throw drift()
    await empty(this.source, target)
    ensureState(current.before, await gitState(repo, true))
    valid()
    try {
      await repo.run([
        'worktree',
        'add',
        '--quiet',
        '--no-checkout',
        '--no-track',
        '-b',
        intent.branch,
        '--',
        target.base,
        start,
      ])
    } catch {
      throw Error('Git 未能确认创建工作树。请检查分支、目录占用与 Git 版本，如有新登记或分支将保留。')
    }
    try {
      this.valid()
      const link = await inspectLink(this.source, target, intent.branch)
      if (link.commonNode !== repo.location || (current.poolNode && link.poolNode !== current.poolNode))
        throw drift()
      await bind(target, { primary: this.source, proof: link, branch: intent.branch })
      const task = await repository(target, 'populate')
      if (
        task.head !== start ||
        task.ref !== 'refs/heads/' + intent.branch ||
        task.reader.binary !== repo.reader.binary
      )
        throw drift()
      const before = await gitState(task, true)
      if (before.index !== null) throw drift()
      await checkAttributes(task, start, files)
      const materialize = [
        '-c',
        'core.symlinks=false',
        '-c',
        'core.protectNTFS=true',
        '-c',
        'submodule.recurse=false',
      ]
      await withLockedIndex(task, before, async (lock) => {
        this.valid()
        const options = { index: lock.file }
        await task.run([...materialize, 'read-tree', start], options)
        if ((await task.line(['write-tree'], options)) !== tree) throw drift()
        await lock.verify()
        const entries = await readdir(target.base)
        if (entries.length !== 1 || entries[0] !== '.git') throw drift()
        this.valid()
        await task.run([...materialize, 'checkout-index', '--all', '--index'], options)
        await task.run([...materialize, 'diff-files', '--quiet', '--ignore-submodules=all', '--'], options)
        if ((await task.line(['write-tree'], options)) !== tree) throw drift()
        this.valid()
        await lock.publish()
      })
      this.valid()
      await this.store.register(this.source, target, {
        id: target.project.id,
        primaryId: this.source.project.id,
        branch: intent.branch,
        base: intent.base,
        start,
        created: Date.now(),
        proof: link,
      })
      this.valid()
      return { folderId: target.project.id, branch: intent.branch, start }
    } catch {
      throw Error(
        'Git 已创建任务分支，但检出或双目录授权未能完整确认。请保留目标目录与分支，在原 Git 工具中核对。',
      )
    }
  }
}

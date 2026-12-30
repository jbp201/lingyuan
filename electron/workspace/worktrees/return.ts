import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { relativeName } from '../../../src/code/files'
import type { WorktreeComparison, WorktreeMerged } from '../../../src/code/worktrees/return/types'
import { digest, type Root } from '../disk'
import { gitReader, gitSummary } from '../git'
import { gitState, ensureState } from '../git-index'
import { metadata, repository, stat, verifyLayout } from '../git-policy'
import { deltaArgs } from '../repository/read'
import { checkAdvancePolicy, fastForward } from '../repository/fast-forward'
import { inspectCheckout } from '../repository/write'
import { checkPool, linked } from './layout'
import { boundary, describe, page, pair, staleReturn, type Pair } from './return-review'
import type { WorktreeStore } from './store'

const expired = () => Error('本次任务对照已失效，请刷新后重新核对。')
const fold = (value: string) => value.normalize('NFC').toLowerCase()
const message = (reason: unknown) => {
  const text = reason instanceof Error ? reason.message : ''
  return text && !/^[A-Z_]{3,}:|[A-Za-z]:[\\/]/.test(text)
    ? text
    : '暂时无法完整核对原仓库和任务目录，请检查文件状态与权限。'
}

function protectDrafts(drafts: string[], plan: WorktreeComparison) {
  if (!Array.isArray(drafts)) throw expired()
  const targets = plan.files.map((file) => fold(file.path))
  for (const path of drafts) {
    const name = fold(relativeName(path))
    if (targets.some((file) => name === file || file.startsWith(name + '/') || name.startsWith(file + '/')))
      throw Error('原仓库的「' + path + '」有未保存草稿，合入会影响该位置。请先保存或另存草稿。')
  }
}

async function inspect(info: Pair, plan: WorktreeComparison, drafts: string[]) {
  const { primary, entry, targetHead, task, taskHead } = info
  if (
    !task ||
    !targetHead ||
    targetHead !== plan.from ||
    taskHead !== plan.taskHead ||
    info.currentBranch !== entry.base
  )
    throw staleReturn()
  protectDrafts(drafts, plan)
  const repo = await repository(primary, 'advance')
  if (
    repo.ref !== 'refs/heads/' + entry.base ||
    repo.head !== targetHead ||
    repo.location !== entry.proof.commonNode ||
    repo.reader.binary !== info.read.binary
  )
    throw staleReturn()
  const before = await gitState(repo)
  await checkAdvancePolicy(repo)
  await checkPool(primary, entry.base)
  await checkPool(task, entry.branch)
  // A dirty task folder can contain ordinary unfinished work. A pending
  // repository operation or an unmerged index needs explicit resolution.
  try {
    await verifyLayout(task)
    const read = await gitReader(task)
    if ((await read.bytes(['ls-files', '--unmerged', '-z'])).length) throw staleReturn()
  } catch {
    throw Error('任务工作树有未完成的操作、冲突或无法核对的登记。请先在任务目录确认状态。')
  }
  for (const name of ['ORIG_HEAD', 'logs/ORIG_HEAD']) {
    const prior = await stat(join(metadata(primary), name))
    if (prior && (!prior.isFile() || prior.isSymbolicLink() || prior.nlink !== 1n))
      throw Error('原仓库的上次操作记录不是普通文件，请在原 Git 工具中核对。')
  }
  // Also check paths hidden by the editor (binary, protected or beyond its
  // display cap). No staged entry may be folded into a task fast-forward.
  const staged = await repo.run([
    'diff',
    '--cached',
    '--name-only',
    '-z',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--ignore-submodules=none',
    '--ita-visible-in-index',
    targetHead,
    '--',
  ])
  if (staged.length) throw Error('原仓库已有暂存内容。请先核对并提交，或取消暂存，再刷新本次对照。')
  const changes = await inspectCheckout(repo, taskHead)
  if (JSON.stringify(changes.files) !== JSON.stringify(plan.files)) throw staleReturn()
  ensureState(before, await gitState(repo, true))
  const proof = digest(JSON.stringify([info.version, before, changes.proof, repo.reader.flags]))
  return { proof, repo, before, kept: !!changes.carried }
}

type Pending = { plan: WorktreeComparison; version: string; proof?: string }

export class WorktreeReturn {
  private pending?: Pending
  constructor(
    private readonly root: Root,
    private readonly store: WorktreeStore,
    private readonly valid: () => void,
  ) {}
  clear() {
    this.pending = undefined
  }
  discard(id: string) {
    if (id === this.pending?.plan.id) this.clear()
  }
  private require(id: string) {
    this.valid()
    if (!this.pending || this.pending.plan.id !== id || this.pending.plan.expires <= Date.now())
      throw expired()
    return this.pending
  }
  private async checked(pending: Pending) {
    this.valid()
    const info = await pair(this.root, this.store, pending.plan.folderId)
    this.valid()
    if (info.version !== pending.version) throw staleReturn()
    if (pending.plan.expires <= Date.now()) throw expired()
    return info
  }
  async review(folderId: string, drafts: string[]) {
    this.clear()
    this.valid()
    const info = await pair(this.root, this.store, folderId)
    const plan = await describe(this.root, info, randomUUID(), Date.now() + 10 * 60_000)
    const pending: Pending = { plan, version: info.version }
    if (info.task) {
      try {
        const status = await gitSummary(info.task)
        plan.taskChanges = !!(status.files.length || status.skipped || status.truncated)
      } catch {
        /* Fully verified committed revisions can still be compared. */
      }
    }
    // From the task directory only read commits. The user first returns to
    // the original project and restores its own editor drafts before approval.
    if (plan.status === 'ready' && !linked(this.root)) {
      try {
        const result = await inspect(info, plan, drafts)
        pending.proof = result.proof
        plan.keptChanges = result.kept
      } catch (reason) {
        plan.status = 'blocked'
        plan.reason = message(reason)
      }
    }
    await this.checked(pending)
    this.pending = pending
    return structuredClone(plan)
  }
  async commits(id: string, offset: number) {
    const pending = this.require(id)
    const { read } = await this.checked(pending)
    const { from, taskHead, count } = pending.plan
    const result = await page(read, from, taskHead, count, offset)
    this.require(id)
    return result
  }
  async difference(id: string, path: string) {
    const pending = this.require(id)
    const name = relativeName(path)
    if (name !== path || !pending.plan.files.some((file) => file.path === name)) throw expired()
    const { read } = await this.checked(pending)
    const result = await read(deltaArgs(pending.plan.from, pending.plan.taskHead, name))
    this.require(id)
    return result
  }
  async merge(id: string): Promise<WorktreeMerged> {
    const pending = this.require(id)
    this.clear()
    const { plan, proof } = pending
    if (
      !proof ||
      plan.status !== 'ready' ||
      !plan.targetHead ||
      plan.primaryId !== this.root.project.id ||
      linked(this.root)
    )
      throw expired()
    const info = await this.checked(pending)
    const range = await boundary(info)
    if (range.status !== 'ready' || range.from !== plan.from) throw staleReturn()
    const { repo, before, proof: fresh } = await inspect(info, plan, [])
    if (proof !== fresh) throw staleReturn()
    await this.checked(pending)
    await fastForward(repo, before, plan.taskHead, () => {
      this.valid()
      if (plan.expires <= Date.now()) throw expired()
    })
    return {
      branch: plan.base,
      previous: plan.targetHead,
      head: plan.taskHead,
      count: plan.count,
      files: structuredClone(plan.files),
    }
  }
}

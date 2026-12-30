import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type {
  GitReviewFile,
  RepositoryIntent,
  RepositoryPath,
  RepositoryPlan,
  RepositoryReceipt,
} from '../../../src/code/contracts'
import { fileDiff } from '../../../src/code/patch'
import { childEnvironment, executable } from '../commands'
import { digest, readDisk, verifyRoot, type Root } from '../disk'
import { gitReader, gitSummary, validOid } from '../git'
import { canonical, reviewFiles, type IndexEdit } from '../git-files'
import { changed, metadata, ordinaryRef, repository, stat, type Repository } from '../git-policy'
import { ensureState, gitState } from '../git-index'
import { currentHead, deltaArgs, deltaFiles } from './read'
import { managed } from '../worktrees/layout'

const run = promisify(execFile)
const lifetime = 15 * 60_000
const stale = () => Error('仓库或分支已变化，当前审阅失效，请刷新后重试。')
const invalid = () => Error('请填写有效的本地分支名。可用中文、字母、数字、短横线或分层名称。')

export function branchName(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 240 ||
    /[\s\p{Cc}\p{Cf}\p{Cs}~^:?*\[\\<>|"]|^[-/]|[./]$|@\{|\.\.|^@$|^HEAD$|^refs\//iu.test(value) ||
    /^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(value) ||
    value
      .split('/')
      .some(
        (s) =>
          !s ||
          s.startsWith('.') ||
          s.endsWith('.') ||
          /\.lock$|^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu.test(s) ||
          Buffer.byteLength(s) > 240,
      )
  )
    throw invalid()
  return value
}
function operation(value: RepositoryIntent): RepositoryIntent {
  if (!value || !['init', 'create', 'switch'].includes(value.kind)) throw invalid()
  const branch = branchName(value.branch)
  if (value.kind === 'create') {
    if (typeof value.checkout !== 'boolean') throw invalid()
    return { kind: value.kind, branch, checkout: value.checkout }
  }
  return { kind: value.kind, branch }
}

async function emptyProject(root: Root, branch: string) {
  await verifyRoot(root)
  if (await stat(metadata(root))) throw Error('这个目录已有 .git，请打开现有仓库。')
  const binary = await executable('git', root)
  const options = {
    cwd: root.base,
    shell: false as const,
    windowsHide: true,
    timeout: 15000,
    maxBuffer: 64000,
    env: {
      ...childEnvironment(root),
      GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: '',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_ATTR_NOSYSTEM: '1',
    },
  }
  await run(binary, ['check-ref-format', 'refs/heads/' + branch], options).catch(() => {
    throw invalid()
  })
  return { binary, options }
}

async function initialize(root: Root, name: string, expected: string, valid: () => void) {
  const { binary, options } = await emptyProject(root, name)
  if (expected !== binary) throw stale()
  await verifyRoot(root)
  valid()
  // Reserve just the metadata directory. Never reinitialize, replace or
  // recursively delete an existing .git, including on partial failure.
  await mkdir(metadata(root)).catch(() => {
    throw Error('未能新建 .git。请核对目录权限，或刷新查看已有仓库。')
  })
  try {
    await verifyRoot(root)
    const meta = await stat(metadata(root))
    if (!meta?.isDirectory() || meta.isSymbolicLink()) throw stale()
    valid()
    await run(binary, ['init', '--quiet', '--template=', '--initial-branch=' + name, '.'], options)
    const read = await gitReader(root)
    if ((await read(['symbolic-ref', 'HEAD'])).trim() !== 'refs/heads/' + name || (await currentHead(read)))
      throw stale()
  } catch {
    throw Error('未能确认初始化完成。已保留 .git，请核对 Git 版本、权限和目录状态。')
  }
}

export async function localTarget(repo: Repository, name: string, creating: boolean) {
  const ref = 'refs/heads/' + branchName(name)
  await repo.run(['check-ref-format', ref]).catch(() => {
    throw invalid()
  })
  await ordinaryRef(repo.root, ref)
  const all = (await repo.line(['for-each-ref', '--format=%(refname)', 'refs/heads/'])).split('\n')
  const same = all.filter((s) => s.normalize('NFC').toLowerCase() === ref.normalize('NFC').toLowerCase())
  if (creating) {
    if (same.length) throw Error('已有同名或仅大小写不同的本地分支，请换一个名字。')
    return repo.head!
  }
  if (same.length !== 1 || same[0] !== ref) throw Error('本地分支不存在或名称不唯一，请重新选择。')
  if (repo.ref === ref) throw Error('已在这个分支上。')
  if (await repo.line(['symbolic-ref', '--quiet', '--no-recurse', ref], { optional: true })) throw stale()
  const head = await repo.line(['rev-parse', '--verify', ref + '^{commit}'])
  if (!validOid(head)) throw stale()
  return head
}

async function attributes(repo: Repository, files: RepositoryPath[], target: string) {
  if (!files.length) return
  // Check literal paths using stdin. Never run a filter to find out what it does.
  const modes = [[], ['--cached']]
  if (files.some((f) => /(^|\/)\.gitattributes$/i.test(f.path))) modes.push(['--source=' + target])
  const touched = new Set(files.map((f) => f.path))
  const flags = (await repo.run(['ls-files', '-v', '-z'], { limit: 12 * 1024 * 1024 })).toString('utf8')
  for (const line of flags.split('\0')) {
    if (line && !line.startsWith('H ') && touched.has(line.slice(2)))
      throw Error('目标涉及特殊索引标记，请先用原 Git 工具核对。')
  }
  for (let i = 0; i < files.length; i += 140) {
    const paths = files.slice(i, i + 140).map((f) => f.path)
    const input = paths.join('\0') + '\0'
    for (const mode of modes) {
      const args = [
        'check-attr',
        '-z',
        '--stdin',
        ...mode,
        'filter',
        'working-tree-encoding',
        'ident',
        'diff',
        'text',
        'eol',
      ]
      const effective = await repo.run(args, { input, effective: true })
      if (!effective.equals(await repo.run(args, { input })))
        throw Error('项目和本机的文件属性不一致，请改用原有 Git 工具。')
      const values = effective.toString('utf8').split('\0')
      if (values.pop() !== '' || values.length !== paths.length * 18) throw stale()
      for (let j = 0; j < values.length; j += 3) {
        const [path, key, value] = values.slice(j, j + 3)
        if (!paths.includes(path)) throw stale()
        if (
          (key === 'diff' && value === 'unset') ||
          (['filter', 'working-tree-encoding', 'ident'].includes(key) &&
            !['unspecified', 'unset'].includes(value))
        )
          throw Error('涉及二进制或需要专用转换的文件。请在项目原有 Git 工具中处理。')
      }
    }
  }
}

export async function changesFor(repo: Repository, target: string) {
  if (!repo.head || !validOid(target)) throw stale()
  const edits: IndexEdit[] = []
  const delta = deltaFiles(await repo.run(deltaArgs(repo.head, target)), edits)
  if (delta.skipped || delta.truncated)
    throw Error(
      '变更超过 1,200 项，或包含链接、子模块、敏感或无法完整核对的文件。请在原有 Git 工具中处理。',
    )
  return { files: delta.files, edits }
}

async function workingFiles(repo: Repository, edits: IndexEdit[]) {
  const proof: string[] = []
  for (const edit of edits) {
    const file = await readDisk(repo.root, edit.path)
    if (!edit.before) {
      if (file) throw Error('目标文件与本机已有内容重名，已停止操作。请先检查 ' + edit.path)
      proof.push('')
    } else {
      if (!file) throw changed()
      canonical(file.bytes, edit.before.oid)
      proof.push(file.proof + file.document.version)
    }
  }
  return proof
}

export async function inspectCheckout(repo: Repository, target: string) {
  const { files, edits } = await changesFor(repo, target)
  const status = await gitSummary(repo.root, repo.reader)
  const local = new Set(status.files.map((f) => f.path.normalize('NFC').toLowerCase()))
  const conflict = files.find((f) => local.has(f.path.normalize('NFC').toLowerCase()))
  if (conflict) throw Error('「' + conflict.path + '」有未提交的修改，本次操作会影响它。请先提交或另存。')
  await attributes(repo, files, target)
  const previews = await reviewFiles(repo, edits)
  const proofs = await workingFiles(repo, edits)
  return {
    files,
    previews,
    carried: status.files.length + status.skipped,
    proof: digest(JSON.stringify([status.files, status.skipped, status.truncated, files, proofs])),
  }
}

type Record = {
  intent: RepositoryIntent
  plan: RepositoryPlan
  before: string
  previews: GitReviewFile[]
}

async function branchReview(root: Root, intent: Exclude<RepositoryIntent, { kind: 'init' }>) {
  const checkout = intent.kind === 'switch' || intent.checkout
  const repo = await repository(root, checkout ? 'checkout' : 'branch')
  if (!repo.head) throw Error('请先完成首次提交，再从该提交创建或切换分支。')
  const before = await gitState(repo)
  const target = await localTarget(repo, intent.branch, intent.kind === 'create')
  if (
    intent.kind === 'switch' &&
    (await stat(join(metadata(root), 'worktrees'))) &&
    (await repo.line([
      'for-each-ref',
      '--format=%(if)%(worktreepath)%(then)busy%(end)',
      'refs/heads/' + intent.branch,
    ]))
  )
    throw Error('该分支已在另一个工作树中打开。请从工作树列表进入任务目录。')
  const changes = await inspectCheckout(repo, target)
  ensureState(before, await gitState(repo, true))
  return { repo, target, checkout, before, changes }
}

export class BranchActions {
  private pending?: Record
  constructor(
    private readonly root: Root,
    private readonly valid: () => void,
  ) {}
  clear() {
    this.pending = undefined
  }
  discard(id: string) {
    if (this.pending?.plan.id === id) this.clear()
  }
  private require(id: string) {
    this.valid()
    const active = this.pending
    if (!active || active.plan.id !== id || Date.now() > active.plan.expires) throw stale()
    return active
  }
  async prepare(value: RepositoryIntent) {
    this.clear()
    if (managed(this.root)) throw Error('当前工作树固定在任务分支，请返回原仓库管理分支。')
    const intent = operation(value)
    const plan: RepositoryPlan = {
      kind: intent.kind,
      id: randomUUID(),
      lease: this.root.project.lease,
      expires: Date.now() + lifetime,
      branch: '',
      head: null,
      target: intent.branch,
      targetHead: null,
      checkout: true,
      files: [],
      carried: 0,
    }
    let before: string
    let previews: GitReviewFile[] = []
    if (intent.kind === 'init') {
      before = (await emptyProject(this.root, intent.branch)).binary
    } else {
      const reviewed = await branchReview(this.root, intent)
      const { repo, checkout, target, changes } = reviewed
      Object.assign(plan, {
        branch: repo.branch,
        head: repo.head,
        targetHead: target,
        checkout,
        files: changes.files,
        carried: changes.carried,
      })
      before = JSON.stringify([reviewed.before, target, changes.proof, repo.reader.binary])
      previews = changes.previews
    }
    this.valid()
    this.pending = { intent, plan, before, previews }
    return structuredClone(plan)
  }

  preview(id: string, path: string) {
    const file = this.require(id).previews.find((item) => item.path === path)
    if (!file) throw stale()
    return fileDiff({ path, before: file.before, text: file.after ?? '', previous: null })
  }

  async apply(id: string): Promise<RepositoryReceipt> {
    const { intent, plan, before } = this.require(id)
    this.clear()
    const valid = () => {
      this.valid()
      if (Date.now() > plan.expires) throw stale()
    }
    if (intent.kind === 'init') {
      await initialize(this.root, intent.branch, before, valid)
    } else {
      const check = await branchReview(this.root, intent)
      const { repo, target, checkout, changes } = check
      if (before !== JSON.stringify([check.before, target, changes.proof, repo.reader.binary]))
        throw stale()
      if (target !== (await localTarget(repo, intent.branch, intent.kind === 'create'))) throw stale()
      ensureState(check.before, await gitState(repo, true))
      valid()
      // Git itself owns the branch and index locks. Never force a checkout,
      // move a branch, stash a worktree, or overwrite ignored collisions.
      const args = checkout
        ? [
            'checkout',
            '--quiet',
            '--no-guess',
            '--no-progress',
            '--no-recurse-submodules',
            '--no-overwrite-ignore',
            ...(intent.kind === 'create' ? ['--no-track', '-b', intent.branch, target] : [intent.branch]),
            '--',
          ]
        : ['branch', '--no-track', intent.branch, target]
      await repo.run(args).catch(() => {
        throw Error('Git 未能确认分支操作。请检查工作区冲突、其他工作树或已有锁，刷新后再核对。')
      })
      const expected = checkout ? 'refs/heads/' + intent.branch : repo.ref
      const ref = await repo.line(['symbolic-ref', '--quiet', '--no-recurse', 'HEAD'], { optional: true })
      const created = checkout
        ? target
        : await repo.line(['rev-parse', '--verify', 'refs/heads/' + intent.branch + '^{commit}'])
      if (
        created !== target ||
        ref !== expected ||
        (await currentHead(repo.reader)) !== (checkout ? target : repo.head)
      )
        throw Error('Git 分支状态在操作时发生变化。请刷新核对当前工作区。')
    }
    const branch = plan.checkout ? plan.target : plan.branch
    return {
      kind: plan.kind,
      branch,
      head: plan.checkout ? plan.targetHead : plan.head,
      target: plan.target,
      checkout: plan.checkout,
      files: structuredClone(plan.files),
    }
  }
}

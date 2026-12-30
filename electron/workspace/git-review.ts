import { randomUUID } from 'node:crypto'
import { freezeHunks, makeHunks, recheckHunks, type FrozenHunks } from './hunks'
import type { GitIntent, GitMessage, GitPlan, GitReceipt } from '../../src/code/contracts'
import { gitMessage } from '../../src/code/git-input'
import type { Root } from './disk'
import { changed, repository, type Repository } from './git-policy'
import { validOid } from './git'
import { ensureState, gitState, withLockedIndex, type GitState } from './git-index'
import {
  checkAttributes,
  editIndex,
  indexChanges,
  markWorkingChanges,
  reviewFiles,
  sameEdits,
  stagedEntries,
  writeBlobs,
  type IndexEdit,
} from './git-files'

const life = 15 * 60_000
type Prepared = {
  hunks?: FrozenHunks
  id: string
  expires: number
  state: GitState
  edits: IndexEdit[]
  kind: GitIntent['kind']
}
type Undo = { token: string; expires: number; state: GitState; edits: IndexEdit[] }
const stale = () => new Error('这次 Git 审阅已失效，请重新读取并核对变更。')

async function recheck(repo: Repository, kind: GitIntent['kind'], expected: GitState) {
  const current = await repository(repo.root, kind)
  ensureState(expected, await gitState(current))
  return current
}

async function makeCommit(repo: Repository, file: string, edits: IndexEdit[], message: GitMessage) {
  if (!sameEdits(edits, await stagedEntries(repo, undefined, file))) throw changed()
  const tree = await repo.line(['write-tree'], { index: file })
  if (!validOid(tree)) throw changed()
  const text = message.subject + (message.body ? '\n\n' + message.body : '') + '\n'
  const oid = await repo.line(['commit-tree', tree, ...(repo.head ? ['-p', repo.head] : []), '-F', '-'], {
    input: text,
    identity: message,
    index: file,
  })
  if (!validOid(oid)) throw changed()
  // Inspect the actual object and tree before moving a branch. A failure
  // here leaves the user's branch, index and working files untouched.
  const data = await repo.run(['cat-file', 'commit', oid], { limit: 48 * 1024 })
  const parsed = data.toString('utf8')
  const split = parsed.indexOf('\n\n')
  const headers = parsed.slice(0, split).split('\n')
  const who = message.name + ' <' + message.email + '> '
  if (
    split < 0 ||
    parsed.slice(split + 2) !== text ||
    headers.shift() !== 'tree ' + tree ||
    (repo.head && headers.shift() !== 'parent ' + repo.head) ||
    headers.length !== 2 ||
    !headers[0].startsWith('author ' + who) ||
    !headers[1].startsWith('committer ' + who)
  )
    throw new Error('Git 生成的作者或提交说明与预览不一致。请检查姓名、邮箱与编码设置，分支尚未更新。')
  if (!sameEdits(edits, await stagedEntries(repo, oid))) throw changed()
  return oid
}

async function moveBranch(repo: Repository, oid: string, message: GitMessage) {
  // Never update an indirect target, another branch or a different parent.
  // The zero precondition permits only a genuinely unborn branch.
  const parent = repo.head ?? '0'.repeat(oid.length)
  try {
    await repo.run(
      ['update-ref', '--no-deref', '-m', 'commit: ' + message.subject, repo.ref, oid, parent],
      {
        identity: message,
      },
    )
    return undefined
  } catch {
    const current = await repo
      .line(['rev-parse', '--verify', '--quiet', repo.ref], { optional: true })
      .catch(() => null)
    if (current === oid) return '提交已记录，但 Git 的回复不完整。请在本地历史核对结果。'
    throw new Error(
      '未能确认本地提交结果。请刷新分支和历史，先核对 ' + oid.slice(0, 12) + '，不要重复提交。',
    )
  }
}

/** User-initiated Git operations only. No model tool or project-command verb
 * accepts a revision, a git executable or arbitrary flags through this API. */
export class LocalGitReview {
  #pending?: Prepared
  #undo?: Undo
  #closed = false
  constructor(
    private readonly root: Root,
    private readonly active?: () => void,
  ) {}
  dispose() {
    this.#closed = true
    this.#pending = undefined
    this.#undo = undefined
  }
  discard(id: string) {
    if (id === this.#pending?.id) this.#pending = undefined
  }
  #live(expires: number) {
    this.active?.()
    if (this.#closed || Date.now() > expires) throw stale()
  }
  async prepare(intent: GitIntent): Promise<GitPlan> {
    if (!intent || !['stage', 'unstage', 'commit', 'undoIndex'].includes(intent.kind))
      throw new Error('未知的 Git 审阅操作。')
    if (
      'byBlock' in intent &&
      intent.byBlock !== undefined &&
      ((intent.kind !== 'stage' && intent.kind !== 'unstage') ||
        intent.byBlock !== true ||
        !Array.isArray(intent.paths) ||
        intent.paths.length !== 1)
    )
      throw Error('请为按块操作选择一个普通文本文件。')
    this.#pending = undefined
    const repo = await repository(this.root, intent.kind)
    const state = await gitState(repo)
    let edits: IndexEdit[]
    let blobs: Map<string, Buffer> | undefined
    if (intent.kind === 'commit') {
      edits = await stagedEntries(repo)
      await checkAttributes(
        repo,
        edits.map((edit) => edit.path),
        true,
      )
      await markWorkingChanges(repo, edits)
    } else if (intent.kind === 'undoIndex') {
      const undo = this.#undo
      if (!undo || undo.token !== intent.token) throw stale()
      this.#live(undo.expires)
      ensureState(undo.state, state)
      edits = undo.edits
    } else {
      const changes = await indexChanges(repo, intent.kind, intent.paths)
      edits = changes.edits
      blobs = changes.blobs
    }
    const files = await reviewFiles(repo, edits, blobs)
    const hunks =
      (intent.kind === 'stage' || intent.kind === 'unstage') && intent.byBlock
        ? await freezeHunks(repo, edits[0], files[0], blobs!)
        : undefined
    ensureState(state, await gitState(repo, true))
    const id = randomUUID(),
      expires = intent.kind === 'undoIndex' && this.#undo ? this.#undo.expires : Date.now() + life
    this.#live(expires)
    this.#pending = { id, expires, state, edits, kind: intent.kind, hunks }
    return {
      id,
      lease: this.root.project.lease,
      kind: intent.kind,
      branch: repo.branch,
      head: repo.head,
      files,
      blocks: hunks ? structuredClone(hunks.blocks) : undefined,
      expires,
      identity: repo.identity,
    }
  }
  async apply(id: string, request?: GitMessage, blocks?: number[]): Promise<GitReceipt> {
    const plan = this.#pending
    if (!plan || plan.id !== id) throw stale()
    this.#pending = undefined
    const { state, edits, expires, kind, hunks } = plan
    if (!!hunks !== (blocks !== undefined) || (hunks && request !== undefined)) throw stale()
    let effective = edits
    let selectedBlocks: number | undefined
    this.#live(expires)
    const message = kind === 'commit' ? gitMessage(request) : undefined
    const repo = await repository(this.root, kind)
    ensureState(state, await gitState(repo))
    let blobs: Map<string, Buffer> | undefined
    if (kind === 'stage' || kind === 'unstage') {
      const now = await indexChanges(
        repo,
        kind,
        edits.map((e) => e.path),
      )
      if (!sameEdits(edits, now.edits)) throw changed()
      if (hunks) {
        const selected = await makeHunks(repo, edits[0], hunks, now.blobs, blocks)
        effective = selected.edits
        blobs = selected.blobs
        selectedBlocks = selected.count
      } else blobs = now.blobs
    } else if (kind === 'commit') {
      if (!sameEdits(edits, await stagedEntries(repo))) throw changed()
      await checkAttributes(
        repo,
        edits.map((edit) => edit.path),
        true,
      )
    } else {
      if (!this.#undo || this.#undo.edits !== edits) throw stale()
      this.#live(this.#undo.expires)
    }
    const receipt: GitReceipt = { kind, count: edits.length, branch: repo.branch, head: repo.head }
    if (selectedBlocks) receipt.selectedBlocks = selectedBlocks
    this.#live(expires)
    return withLockedIndex(repo, state, async (lock) => {
      this.#live(expires)
      if (message) {
        const oid = await makeCommit(repo, lock.file, edits, message)
        const current = await recheck(repo, kind, state)
        await checkAttributes(
          current,
          edits.map((edit) => edit.path),
          true,
        )
        await lock.verify()
        this.#live(expires)
        receipt.notice = await moveBranch(current, oid, message)
        receipt.head = oid
        this.#undo = undefined
      } else {
        if (blobs) await writeBlobs(repo, blobs)
        await editIndex(repo, lock.file, effective)
        this.#live(expires)
        const current = await recheck(repo, kind, state)
        if (kind === 'stage' || (kind === 'unstage' && hunks)) {
          // Re-evaluate ignore rules, attributes, mode and canonical content
          // under the index lock. No selected path is ever added implicitly.
          const now = await indexChanges(
            current,
            kind,
            edits.map((edit) => edit.path),
          )
          if (!sameEdits(edits, now.edits)) throw changed()
          if (hunks) await recheckHunks(current, edits[0], hunks)
        }
        this.#live(expires)
        const version = await lock.publish()
        this.#undo =
          kind === 'undoIndex'
            ? undefined
            : {
                token: randomUUID(),
                expires: Date.now() + life,
                state: { ...state, index: version },
                edits: effective.map(({ path, before, after }) => ({
                  path,
                  before: after,
                  after: before,
                  mixed: false,
                })),
              }
        receipt.undoIndex = this.#undo?.token
        receipt.undoExpires = this.#undo?.expires
      }
      return receipt
    })
  }
}

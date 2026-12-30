import type { ApprovalRequest, ToolContext, ToolPreview } from '../../../engine'
import type { CodeWorkspace } from '../../workspace'
import type {
  GitIdentity,
  GitMessage,
  GitPlan,
  RepositoryPlan,
  RemotePlan,
  WorktreePlan,
  WorktreeIntent,
} from '../../contracts'
import { safeError, toast } from '../../../core/app'
import { gitMessage } from '../../git-input'

export type GitRegistration = {
  thread: string
  workspace: CodeWorkspace
  lease: string
  active: () => boolean
  canChange: () => boolean
}
export type GitAction =
  | {
      tag: 'worktree'
      plan: { lease: string; expires: number }
      intent: WorktreeIntent
      start: string
      target?: WorktreePlan
    }
  | { tag: 'remote'; plan: RemotePlan }
  | { tag: 'branch'; plan: RepositoryPlan }
  | { tag: 'index'; plan: GitPlan }
  | { tag: 'commit'; plan: GitPlan; draft: GitMessage; combined: boolean }

type LiveRequest = Omit<ApprovalRequest, 'args'>
export type GitCard = {
  name: string
  runId: string
  id: string
  round: number
  thread: string
  operation: GitAction
  workspace: CodeWorkspace
  valid: () => boolean
  allowed: boolean
}
const pending = new Map<string, GitCard>()
const identities = new WeakMap<CodeWorkspace, { lease: string; author: GitIdentity }>()
export function messageDraft(
  session: GitRegistration,
  plan: GitPlan,
  subject: string,
  body: string,
): GitMessage {
  const previous = identities.get(session.workspace)
  const identity = plan.identity ?? (previous?.lease === session.lease ? previous.author : undefined)
  return { subject, body, name: identity?.name ?? '', email: identity?.email ?? '' }
}
const stale = () => Error('仓库或申请已变化，请重新查看 Git 状态后再操作。')
export function currentGitCard(a: LiveRequest, thread: string) {
  const c = pending.get(a.runId)
  if (c && c.id === a.id && c.round === a.round && c.name === a.name && c.thread === thread && c.valid())
    return c
}
export function watchGitCard(a: LiveRequest, thread: string, stop: () => void) {
  const c = currentGitCard(a, thread)
  if (!c) return
  const timer = window.setTimeout(stop, Math.max(1, c.operation.plan.expires - Date.now()))
  const unsubscribe = c.workspace.subscribe(() => {
    if (!c.valid()) stop()
  })
  return () => {
    window.clearTimeout(timer)
    unsubscribe()
  }
}

export function gitConsent(c: GitCard, draft?: GitMessage) {
  if (pending.get(c.runId) !== c || !c.valid() || c.allowed) throw stale()
  if (c.operation.tag === 'worktree') {
    const { target, intent, plan, start } = c.operation
    if (
      !target ||
      target.lease !== plan.lease ||
      target.expires <= Date.now() ||
      target.start !== start ||
      intent.branch !== target.branch ||
      intent.base !== target.base
    )
      throw stale()
  }
  if (c.operation.tag === 'commit') c.operation.draft = gitMessage(draft)
  c.allowed = true
}

/** Rich previews and the committer's local identity live only on the desktop. */
export async function requestGit(
  session: GitRegistration,
  ctx: ToolContext,
  name: string,
  summary: string,
  operation: GitAction,
): Promise<ToolPreview> {
  const { workspace, thread, lease } = session
  const { plan } = operation
  const dispose = async () => {
    const ticket = operation.tag === 'worktree' ? operation.target : operation.plan
    if (ticket) await workspace.discard(ticket)
  }
  const valid = () =>
    !ctx.signal.aborted &&
    session.canChange() &&
    session.active() &&
    workspace.project?.lease === lease &&
    plan.lease === lease &&
    Date.now() < plan.expires
  if (!valid() || pending.has(ctx.runId)) {
    await dispose()
    throw stale()
  }
  const card: GitCard = {
    name,
    runId: ctx.runId,
    id: ctx.callId,
    round: ctx.round,
    operation,
    workspace,
    thread,
    valid,
    allowed: false,
  }
  pending.set(ctx.runId, card)
  return {
    summary,
    prepared: card,
    dispose: () => {
      if (pending.get(card.runId) === card) pending.delete(card.runId)
      return dispose()
    },
  }
}

function checkFiles(a: GitPlan, b: GitPlan) {
  if (
    a.head !== b.head ||
    a.branch !== b.branch ||
    a.lease !== b.lease ||
    a.files.length !== b.files.length
  )
    return false
  const items = new Map(a.files.map((file) => [file.path, file]))
  return b.files.every((file) => {
    const item = items.get(file.path)
    return (
      !!item &&
      file.before === item.before &&
      file.after === item.after &&
      file.from === item.from &&
      file.to === item.to &&
      !file.mixed
    )
  })
}
export async function applyGitCard(ctx: ToolContext) {
  const card = pending.get(ctx.runId)
  if (
    !card ||
    card !== ctx.prepared ||
    card.id !== ctx.callId ||
    card.round !== ctx.round ||
    !card.valid() ||
    !card.allowed
  )
    throw stale()
  card.allowed = false
  const { operation, workspace } = card
  if (operation.tag === 'worktree') {
    const target = operation.target
    const primary = workspace.project?.id
    if (!target || !primary || target.start !== operation.start || target.lease !== operation.plan.lease)
      throw stale()
    try {
      const receipt = await workspace.applyWorktree(target)
      return {
        text: JSON.stringify({
          created: true,
          branch: receipt.branch,
          start: receipt.start,
          switched: false,
        }),
        reference: 'git:' + primary + ':worktree:' + receipt.folderId,
      }
    } catch (error) {
      if (card.valid()) toast(safeError(error), 'alert')
      throw Error('创建结果未确认。请在原电脑核对工作树列表和所选目录，不要重复申请。')
    }
  }
  if (operation.tag === 'remote') {
    const { plan } = operation
    const cancel = () => void workspace.stopRemote(plan).catch(() => {})
    ctx.signal.throwIfAborted()
    ctx.signal.addEventListener('abort', cancel, { once: true })
    try {
      const result = await workspace.applyRemote(plan)
      return {
        text: JSON.stringify({ action: result.kind, message: result.message, notice: result.notice }),
      }
    } catch (error) {
      if (card.valid()) toast(safeError(error), 'alert')
      throw Error('未确认远程操作完成。请先在本机检查仓库与远程分支，不要自动重发。')
    } finally {
      ctx.signal.removeEventListener('abort', cancel)
    }
  }
  if (operation.tag === 'branch') {
    const receipt = await workspace.applyRepository(operation.plan)
    return {
      text: JSON.stringify({
        action: receipt.kind,
        branch: receipt.branch,
        target: receipt.target,
        head: receipt.head,
        switched: receipt.checkout,
        files: receipt.files.length,
        notice: receipt.notice,
      }),
    }
  }
  if (operation.tag === 'index') {
    const receipt = await workspace.applyGit(operation.plan)
    return {
      text: JSON.stringify({
        action: receipt.kind,
        branch: receipt.branch,
        paths: operation.plan.files.map((f) => f.path),
        notice: receipt.notice,
      }),
    }
  }
  const { draft, combined, plan } = operation
  let commit = plan
  if (combined) {
    // Index and HEAD are independent Git resources. Re-read the complete index after staging and
    // compare all proposed bytes before committing. Any additional edit requires a fresh review.
    await workspace.applyGit(plan)
    let staged: GitPlan | undefined
    try {
      if (!card.valid()) throw stale()
      staged = await workspace.prepareGit({ kind: 'commit' }, plan.lease)
      if (!card.valid() || !checkFiles(plan, staged)) throw stale()
      commit = staged
    } catch {
      if (staged) await workspace.discard(staged)
      throw Error('已暂存，未执行提交。项目、分支或暂存区有变化，请核对完整暂存区。')
    }
  }
  try {
    if (!card.valid()) throw stale()
    const receipt = await workspace.applyGit(commit, draft)
    identities.set(workspace, { lease: commit.lease, author: { name: draft.name, email: draft.email } })
    return {
      text: JSON.stringify({
        action: 'commit',
        branch: receipt.branch,
        head: receipt.head,
        count: receipt.count,
        notice: receipt.notice,
      }),
      reference:
        receipt.head && workspace.project?.lease === plan.lease
          ? 'git:' + workspace.project.id + ':commit:' + receipt.head
          : undefined,
    }
  } catch (error) {
    if (!combined) throw error
    throw Error(
      '已执行暂存。请核对本地历史与暂存区，不要重复提交。' + (error instanceof Error ? error.message : ''),
    )
  } finally {
    if (combined) await workspace.discard(commit).catch(() => {})
  }
}

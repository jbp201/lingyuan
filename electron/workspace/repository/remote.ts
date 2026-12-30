import { randomUUID } from 'node:crypto'
import type { GitReviewFile, RemoteIntent, RemotePlan, RemoteReceipt } from '../../../src/code/contracts'
import { address, endpointURL } from '../../../src/code/repository/remotes'
import { fileDiff } from '../../../src/code/patch'
import { digest, type Root } from '../disk'
import { repository, type Repository } from '../git-policy'
import { gitState, ensureState } from '../git-index'
import { validOid } from '../git'
import { branchName, inspectCheckout } from './write'
import { safeText } from './read'
import {
  changedRemote,
  checkOrigin,
  currentRemote,
  externalPolicy,
  tracking,
  trackingRef,
  upstream,
} from './remote-policy'
import { authLabel, exchange, profile, type Guard, type TransportProfile } from './remote-transport'

const stale = () => Error('远程操作已过期或项目已变化，请重新核对。')
const noFastForward = () =>
  Error('两个分支不能直接快进。请先获取更新并核对历史，分叉时请在原 Git 工具中处理。')
function intentOf(value: RemoteIntent): RemoteIntent {
  if (value?.kind === 'origin') return { kind: 'origin', url: endpointURL(address(value.url)) }
  if (!value || !['push', 'fetch', 'advance'].includes(value.kind) || typeof value.remote !== 'string')
    throw stale()
  return { kind: value.kind, remote: value.remote, branch: branchName(value.branch) }
}

async function ordered(repo: Repository, from: string, to: string) {
  if (!validOid(from) || !validOid(to)) throw changedRemote()
  const common = await repo.line(['merge-base', from, to], { optional: true })
  if (common !== from) throw noFastForward()
}
async function commits(repo: Repository, from: string | null, to: string) {
  if (!validOid(to) || (from && !validOid(from))) throw changedRemote()
  if (from) await ordered(repo, from, to)
  const range = from ? from + '..' + to : to
  const count = Number(await repo.line(['rev-list', '--count', range, '--']))
  if (!Number.isSafeInteger(count) || count < 0) throw stale()
  const list = (
    await repo.run([
      'log',
      '--no-notes',
      '--no-show-signature',
      '--no-color',
      '--no-decorate',
      '--max-count=12',
      '--format=%H%x00%s',
      '-z',
      range,
      '--',
    ])
  )
    .toString('utf8')
    .split('\0')
  const commits: RemotePlan['commits'] = []
  for (let i = 0; i + 1 < list.length; i += 2) {
    if (!validOid(list[i])) throw stale()
    commits.push({ short: list[i].slice(0, 10), subject: safeText(list[i + 1]) || '（无标题）' })
  }
  if (commits.length !== Math.min(12, count)) throw stale()
  return { count, commits }
}
async function review(root: Root, intent: RemoteIntent) {
  const repo = await repository(
    root,
    intent.kind === 'push' ? 'push' : intent.kind === 'advance' ? 'advance' : 'remote',
  )
  const before = await gitState(repo)
  await externalPolicy(repo, intent.kind, intent.kind === 'origin' ? undefined : intent.remote)
  const destination =
    intent.kind === 'origin' ? undefined : await currentRemote(repo, intent.remote, intent.branch)
  if (!destination) await checkOrigin(repo)
  const point = intent.kind === 'origin' ? address(intent.url) : destination!
  const plan: Omit<RemotePlan, 'id' | 'lease' | 'expires'> = {
    kind: intent.kind,
    branch: repo.branch,
    head: repo.head,
    host: point.host,
    project: point.project,
    remote: destination?.name ?? 'origin',
    target: destination?.branch ?? '',
    targetHead: destination?.head ?? null,
    track: false,
    auth: 'local',
    count: 0,
    commits: [],
    files: [],
    carried: 0,
  }
  let previews: GitReviewFile[] = []
  let connection: TransportProfile | undefined
  let working = ''
  if (intent.kind === 'push' || intent.kind === 'advance') {
    if (!repo.head) throw Error('请先完成首次本地提交。要从远程项目开始，请克隆到一个空文件夹。')
    const target = plan.targetHead
    if (intent.kind === 'push') {
      if (target === repo.head && destination?.tracked)
        throw Error('本机跟踪记录与当前提交一致。可先获取更新，核对远程是否变化。')
      Object.assign(plan, await commits(repo, target, repo.head))
      plan.track = !destination?.tracked
    } else {
      if (!target) throw Error('请先获取更新，再核对要快进的内容。')
      if (repo.head === target) throw Error('当前分支已与本机跟踪记录一致。')
      Object.assign(plan, await commits(repo, repo.head, target))
      const changes = await inspectCheckout(repo, target)
      plan.files = changes.files
      plan.carried = changes.carried
      previews = changes.previews
      working = changes.proof
    }
  }
  if (intent.kind === 'push' || intent.kind === 'fetch') {
    connection = await profile(root, point)
    if (connection.binary !== repo.reader.binary) throw changedRemote()
    plan.auth = authLabel(connection)
  }
  ensureState(before, await gitState(repo, true))
  const proof = digest(JSON.stringify([before, plan, connection, working, repo.reader.binary]))
  return { repo, plan, proof, previews, connection, before }
}

type Pending = { intent: RemoteIntent; plan: RemotePlan; proof: string; previews: GitReviewFile[] }
type Checked = Awaited<ReturnType<typeof review>>

async function advance(check: Checked, guard: Guard): Promise<RemoteReceipt> {
  const { repo, plan, before } = check
  if (!plan.targetHead || (await tracking(repo, plan.remote, plan.target)) !== plan.targetHead)
    throw changedRemote()
  ensureState(before, await gitState(repo, true))
  guard.valid()
  await repo
    .run([
      'merge',
      '--ff-only',
      '--no-overwrite-ignore',
      '--no-autostash',
      '--no-stat',
      '--no-edit',
      '--quiet',
      plan.targetHead,
    ])
    .catch(() => {
      throw Error('Git 未能确认快进。请检查文件冲突与本机策略，刷新后核对实际状态。')
    })
  const after = await gitState(repo, true)
  if (after.location !== before.location || after.ref !== before.ref || after.head !== plan.targetHead)
    throw Error('快进后分支状态又发生变化，请刷新并核对已打开的文件。')
  return {
    kind: 'advance',
    message: '已快进 ' + plan.count + ' 个提交，更新 ' + plan.files.length + ' 个文件。',
    files: plan.files,
  }
}

// Never mutate a user's tracking ref until the transfer has completed and
// the reviewed repository, branch, endpoint and old ref still match.
async function unchanged(check: Checked) {
  const { repo: initial, plan } = check
  const repo = await repository(initial.root, plan.kind === 'push' ? 'push' : 'remote')
  if (
    repo.reader.binary !== initial.reader.binary ||
    repo.location !== initial.location ||
    repo.head !== plan.head ||
    repo.branch !== plan.branch
  )
    throw changedRemote()
  const target = await currentRemote(repo, plan.remote, plan.target)
  if (
    target.host !== plan.host ||
    target.project !== plan.project ||
    target.head !== plan.targetHead ||
    (plan.kind === 'push' && target.tracked === plan.track)
  )
    throw changedRemote()
  return { repo, target }
}
async function updateTracking(check: Checked, head: string, guard: Guard) {
  if (!validOid(head)) throw changedRemote()
  const { repo, target } = await unchanged(check)
  const { plan } = check
  const ref = trackingRef(plan.remote, plan.target)
  if (target.head && target.head !== head) await ordered(repo, target.head, head)
  guard.valid()
  if (target.head !== head)
    await repo.run(['update-ref', '--no-deref', '-m', '灵元同步远程跟踪分支', ref, head, target.head ?? ''])
  if ((await tracking(repo, plan.remote, plan.target)) !== head) throw changedRemote()
  if (plan.kind === 'push' && plan.track) {
    if (await upstream(repo)) throw changedRemote()
    guard.valid()
    await repo.run(['branch', '--set-upstream-to=' + ref, repo.branch])
    const bound = await upstream(repo)
    if (bound?.remote !== plan.remote || bound.branch !== plan.target) throw changedRemote()
  }
}

async function apply(check: Checked, guard: Guard): Promise<RemoteReceipt> {
  const { repo, plan, connection } = check
  const kind = plan.kind
  guard.valid()
  if (kind === 'origin') {
    await checkOrigin(repo)
    guard.valid()
    await repo.run(['remote', 'add', '--no-fetch', 'origin', endpointURL(plan)])
    let notice: string | undefined
    try {
      const url = await repo.line([
        'config',
        '--local',
        '--no-includes',
        '--get',
        'remote.origin.url',
        '^https://[a-zA-Z0-9.-]+/[^#%?:@[:space:]]+$',
      ])
      if (url !== endpointURL(plan)) throw changedRemote()
    } catch {
      notice = '远程配置可能已变化，请刷新后重新核对。'
    }
    return { kind, message: '已在本机添加 origin，未访问网络。', files: [], notice }
  }
  if (kind === 'advance') return advance(check, guard)
  if (!connection) throw stale()
  const recheck = async () => {
    guard.valid()
    const { repo: current } = await unchanged(check)
    await externalPolicy(current, 'push', plan.remote)
    guard.valid()
  }
  const head = await exchange(
    {
      repo,
      branch: plan.target,
      previous: plan.targetHead,
      endpoint: plan,
      profile: connection,
      guard,
      recheck,
    },
    kind,
  )
  let notice: string | undefined
  try {
    await updateTracking(check, head, guard)
  } catch {
    notice =
      kind === 'push'
        ? '远端已接受，本机跟踪记录或上游关联未能确认。请先获取更新并核对，勿重复推送。'
        : '已下载对象，未能确认跟踪记录。请检查分支是否被改写、权限或当前项目是否变化。'
  }
  const message =
    kind === 'push'
      ? '已推送 ' + plan.count + ' 个提交。' + (plan.track && !notice ? '已关联上游分支。' : '')
      : notice
        ? '已下载远程对象，工作区未变动。'
        : head === plan.targetHead
          ? '远程跟踪记录已是最新，工作区未变动。'
          : '已更新本机跟踪记录，工作区未变动。'
  return { kind, message, notice, files: [] }
}

export class RemoteActions {
  private pending?: Pending
  private active?: { id: string; controller: AbortController }
  constructor(
    private readonly root: Root,
    private readonly valid: () => void,
  ) {}
  clear() {
    this.pending = undefined
    this.active?.controller.abort()
  }
  discard(id: string) {
    if (this.pending?.plan.id === id) this.pending = undefined
  }
  stop(id: string) {
    if (this.active?.id === id) this.active.controller.abort()
    this.discard(id)
  }
  private require(id: string) {
    this.valid()
    if (!this.pending || this.pending.plan.id !== id || Date.now() > this.pending.plan.expires)
      throw stale()
    return this.pending
  }
  async prepare(value: RemoteIntent) {
    this.pending = undefined
    const intent = intentOf(value)
    const { plan: details, proof, previews } = await review(this.root, intent)
    this.valid()
    const plan = {
      ...details,
      lease: this.root.project.lease,
      id: randomUUID(),
      expires: Date.now() + 10 * 60_000,
    }
    this.pending = { intent, plan, proof, previews }
    return structuredClone(plan)
  }
  preview(id: string, path: string) {
    const item = this.require(id).previews.find((v) => v.path === path)
    if (!item) throw stale()
    return fileDiff({ path, before: item.before, text: item.after ?? '', previous: null })
  }
  async apply(id: string) {
    const { intent, proof, plan } = this.require(id)
    this.pending = undefined
    const controller = new AbortController()
    const valid = () => {
      this.valid()
      if (controller.signal.aborted) throw Error('已请求停止，请核对实际状态。')
    }
    this.active = { id, controller }
    try {
      const check = await review(this.root, intent)
      if (proof !== check.proof || Date.now() > plan.expires) throw stale()
      return await apply(check, { valid, signal: controller.signal })
    } finally {
      this.active = undefined
    }
  }
}

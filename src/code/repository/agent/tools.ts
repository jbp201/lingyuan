import type { Tool, ToolArgs, ToolContext } from '../../../engine'
import { toast, safeError } from '../../../core/app'
import { relativeName } from '../../files'
import type { GitLayer, RepositoryHistory, RepositoryIntent } from '../../contracts'
import { applyGitCard, messageDraft, requestGit, type GitRegistration } from './gate'

const text = (maxLength = 256, minLength = 1) => ({ type: 'string', minLength, maxLength })
const schema = (properties: ToolArgs, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const paths = { type: 'array', items: text(480), minItems: 1, maxItems: 30 }
const number = { type: 'integer', minimum: 0, maximum: 1000000 }
const choice = (...values: string[]) => ({ type: 'string', enum: values })
const chunk = (s: string, at = 0) => ({
  patch: s.slice(at, at + 7500),
  next: s.length > at + 7500 ? at + 7500 : undefined,
  total: s.length,
})
function pathsOf(a: ToolArgs) {
  const list = (a.paths as string[]).map(relativeName)
  if (!list.length || new Set(list).size !== list.length) throw Error('请选择不重复的具体文件路径。')
  return list
}

export function repositoryTools(options: GitRegistration): Tool[] {
  const { workspace, lease } = options
  const history = new Map<string, { id: string; index: number }>()
  const cursors = new Set<string>()
  const live = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted()
    if (!options.active()) throw Error('当前项目授权已变化。')
    workspace.assertCurrent(lease)
  }
  const revision = (head: string) => {
    const row = history.get(head)
    if (!row) throw Error('请先用 git_history 列出当前分支提交，使用本轮返回的完整 head。')
    return row
  }
  function keep(page: RepositoryHistory) {
    page.commits.forEach((row, index) => history.set(row.head, { id: page.id, index }))
    if (page.cursor) cursors.add(page.cursor)
  }
  const inspect: Tool[] = [
    {
      name: 'git_worktrees',
      risk: 'read',
      description: '查看本机管理的 Git 任务分支及授权状态。不显示磁盘路径或读取其他目录文件。',
      parameters: schema({}),
      async execute(_args, ctx) {
        live(ctx)
        const tree = await workspace.repositoryWorktrees(lease)
        live(ctx)
        return JSON.stringify({
          total: tree.entries.length,
          worktrees: tree.entries
            .slice(0, 40)
            .map(({ branch, base, start, status }) => ({ branch, base, start, status })),
        })
      },
    },
    {
      name: 'git_remotes',
      risk: 'read',
      description:
        '只读查看当前本机仓库的可用远程别名、当前分支和本地跟踪记录，不联网。不会返回仓库地址、主机或凭据。如果还没添加地址，请提示用户在仓库的「远程」页添加。',
      parameters: schema({}),
      async execute(_a, ctx) {
        live(ctx)
        const info = await workspace.repositoryRemotes(lease)
        live(ctx)
        return JSON.stringify({
          branch: info.branch,
          head: info.head,
          entries: info.entries.map(({ name, branch, head, tracked }) => ({ name, branch, head, tracked })),
          skipped: info.skipped,
          canAdd: info.canAdd,
        })
      },
    },
    {
      name: 'git_status',
      risk: 'read',
      description:
        '读取已选项目的本机 Git 状态。包含当前分支、HEAD、跟踪状态、其他分支、文件路径、index 暂存区和 work 工作区标记。点号表示没有变动，问号表示未跟踪。不会联网。',
      parameters: schema({ offset: number, branchOffset: number }, []),
      async execute(a, ctx) {
        live(ctx)
        const info = await workspace.repositoryOverview(lease)
        live(ctx)
        const from = Number(a.offset ?? 0),
          b = Number(a.branchOffset ?? 0)
        const { files, branches, worktree, ...meta } = info
        return JSON.stringify({
          ...meta,
          worktree: !!worktree,
          files: files.slice(from, from + 48),
          listedFiles: files.length,
          next: from + 48 < files.length ? from + 48 : undefined,
          branches: branches.slice(b, b + 20).map((row) => row.name),
          nextBranch: b + 20 < branches.length ? b + 20 : undefined,
        })
      },
    },
    {
      name: 'git_history',
      risk: 'read',
      description:
        '按页列出当前分支本地提交。传返回的 cursor 翻页。传本轮返回的完整 head 只看该提交的说明和改动文件，不写会话外的任何配置。',
      parameters: schema({ cursor: text(140), head: text(64) }, []),
      async execute(a, ctx) {
        live(ctx)
        if (a.head) {
          const r = revision(String(a.head))
          const row = await workspace.repositoryCommit(r.id, r.index, lease)
          live(ctx)
          return JSON.stringify({
            head: row.head,
            parents: row.parents,
            subject: row.subject,
            body: row.body.slice(0, 2200),
            at: row.at,
            files: row.files.slice(0, 64),
            skipped: row.skipped,
            truncated: row.truncated || row.files.length > 64,
          })
        }
        const cursor = a.cursor ? String(a.cursor) : undefined
        if (cursor && !cursors.has(cursor)) throw Error('请使用本轮历史页返回的 cursor。')
        const page = await workspace.repositoryHistory(cursor, lease)
        live(ctx)
        keep(page)
        return JSON.stringify({
          cursor: page.cursor,
          commits: page.commits.map((row) => ({
            head: row.head,
            subject: row.subject.slice(0, 112),
            at: new Date(row.at).toISOString(),
          })),
        })
      },
    },
    {
      name: 'git_diff',
      risk: 'read',
      description:
        '读取指定相对路径的单个 Git 差异。layer 选 working、staged、untracked。要读历史版本请传 git_history 返回的完整 head。offset 为补丁字符偏移。',
      parameters: schema(
        {
          path: text(480),
          layer: choice('working', 'staged', 'untracked'),
          head: text(64),
          offset: number,
        },
        ['path'],
      ),
      async execute(a, ctx) {
        live(ctx)
        const path = relativeName(String(a.path))
        const r = a.head ? revision(String(a.head)) : undefined
        const patch = r
          ? await workspace.repositoryPatch(r.id, r.index, path, lease)
          : (await workspace.gitPatch(path, (a.layer ?? 'working') as GitLayer)).patch
        live(ctx)
        return JSON.stringify({ path, ...chunk(patch, Number(a.offset ?? 0)) })
      },
    },
  ]
  const mutate: Tool[] = [
    {
      name: 'git_worktree',
      risk: 'write',
      description:
        '仅在用户要求单独工作树时使用。base 指起点本地分支，branch 指未使用的新分支名。用户在原电脑选择项目外的空目录并确认。只检出起点提交，不带未提交改动，不自动切换目录，后续工作须在新目录开始。',
      parameters: schema({ base: text(170), branch: text(170) }),
      async prepare(a, ctx) {
        live(ctx)
        const info = await workspace.repositoryOverview(lease)
        live(ctx)
        const intent = { base: String(a.base), branch: String(a.branch).trim() }
        const base = info.branches.find((row) => row.name === intent.base)
        if (info.worktree || !info.initialized || info.detached || !base?.head)
          throw Error('请在原仓库中选取已有提交的本地起点分支。')
        if (
          !intent.branch ||
          /[\s~^:?*\[\\\p{Cc}]/u.test(intent.branch) ||
          intent.branch.includes('..') ||
          intent.branch.startsWith('-') ||
          info.branches.some((row) => row.name.toLowerCase() === intent.branch.toLowerCase())
        )
          throw Error('请为工作树选择有效且未使用的本地分支名。')
        return requestGit(options, ctx, 'git_worktree', '新建工作树 · ' + intent.branch, {
          tag: 'worktree',
          plan: { lease, expires: Date.now() + 600000 },
          intent,
          start: base.head,
        })
      },
      async execute(_args, ctx) {
        live(ctx)
        return applyGitCard(ctx)
      },
    },
    {
      name: 'git_remote',
      risk: 'external',
      description:
        '仅按用户明确要求发起远程复核。先用 git_remotes 确认远程别名和目标分支。fetch 获取某分支，不合并；advance 根据已获取的本地跟踪记录快进当前分支；push 申请普通单分支推送。仅接受已配置的远程别名，不接受网址或密钥。每次均需用户在原电脑核对，拒绝或失败后不能自动重试。',
      parameters: schema({
        action: choice('fetch', 'advance', 'push'),
        remote: text(96),
        branch: text(200),
      }),
      async prepare(a, ctx) {
        live(ctx)
        const kind = a.action === 'advance' ? 'advance' : a.action === 'push' ? 'push' : 'fetch'
        const remote = String(a.remote)
        const branch = String(a.branch)
        if (!/^[a-zA-Z0-9_.-]+$/.test(remote)) throw Error('请使用 git_remotes 返回的别名。')
        const plan = await workspace.prepareRemote({ kind, remote, branch }, lease).catch((error) => {
          if (options.active()) toast(safeError(error), 'alert')
          throw Error('无法准备这次远程操作。请核对所选远程、分支与本机状态。')
        })
        const name = kind === 'push' ? '向远程推送分支' : kind === 'fetch' ? '获取远程分支' : '快进当前分支'
        return requestGit(options, ctx, 'git_remote', name, { tag: 'remote', plan })
      },
      async execute(_, ctx) {
        live(ctx)
        return applyGitCard(ctx)
      },
    },
    {
      name: 'git_branch',
      risk: 'write',
      description:
        '申请初始化当前项目的 Git 仓库（init）、创建分支（create）或切换到已有本地分支（switch）。只传本地分支名。创建时 checkout=true 才切换。不会执行强制切换、删除分支或远程操作。',
      parameters: schema(
        { action: choice('init', 'create', 'switch'), branch: text(180), checkout: { type: 'boolean' } },
        ['action', 'branch'],
      ),
      async prepare(a, ctx) {
        live(ctx)
        const branch = String(a.branch)
        const intent: RepositoryIntent =
          a.action === 'create'
            ? { kind: 'create', branch, checkout: a.checkout === true }
            : a.action === 'init'
              ? { kind: 'init', branch }
              : { kind: 'switch', branch }
        const plan = await workspace.prepareRepository(intent, lease)
        const verb =
          plan.kind === 'init'
            ? '初始化仓库'
            : plan.kind === 'switch'
              ? '切换分支'
              : plan.checkout
                ? '创建并切换分支'
                : '创建分支'
        return requestGit(options, ctx, 'git_branch', verb + ' · ' + plan.target, { tag: 'branch', plan })
      },
      async execute(_, ctx) {
        live(ctx)
        return applyGitCard(ctx)
      },
    },
    {
      name: 'git_index',
      risk: 'write',
      description:
        '对明确列出的项目相对路径申请暂存（stage）或取消暂存（unstage）。只允许具体文件，不接受通配符或整个目录。不会提交、删除文件或修改工作区。',
      parameters: schema({ action: choice('stage', 'unstage'), paths }),
      async prepare(a, ctx) {
        live(ctx)
        const add = a.action === 'stage'
        const plan = await workspace.prepareGit(
          { kind: add ? 'stage' : 'unstage', paths: pathsOf(a) },
          lease,
        )
        return requestGit(
          options,
          ctx,
          'git_index',
          (add ? '暂存' : '取消暂存') + ' · ' + plan.files.length + ' 个文件',
          { tag: 'index', plan },
        )
      },
      async execute(_, ctx) {
        live(ctx)
        return applyGitCard(ctx)
      },
    },
    {
      name: 'git_commit',
      risk: 'write',
      description:
        '仅在用户明确要求提交时申请本地提交。先用 git_status。若已有暂存改动，省略 paths 以提交完整暂存区，先向用户说明无关文件。暂存区为空时，可用 paths 仅暂存并提交列出的文件。提交标题 subject 和可选正文 body。作者身份由用户在本机核对。此操作不会推送。',
      parameters: schema({ subject: text(160), body: text(6000, 0), paths }, ['subject']),
      async prepare(a, ctx) {
        live(ctx)
        const selected = a.paths ? pathsOf(a) : undefined
        if (selected) {
          const status = await workspace.repositoryOverview(lease)
          live(ctx)
          if (status.files.some((f) => f.index !== '.') || status.truncated)
            throw Error('暂存区已有变更或文件过多。请先核对，与用户确认是否提交完整暂存区。没有更改仓库。')
          if (selected.some((name) => workspace.isDirty(name)))
            throw Error('所选文件有未保存的草稿，请先保存。')
        }
        const plan = await workspace.prepareGit(
          selected ? { kind: 'stage', paths: selected } : { kind: 'commit' },
          lease,
        )
        if (selected && plan.files.some((f) => f.mixed)) {
          await workspace.discard(plan)
          throw Error('选择范围包含未核对的暂存修改，请先核对暂存区。')
        }
        const draft = messageDraft(options, plan, String(a.subject), String(a.body ?? ''))
        return requestGit(
          options,
          ctx,
          'git_commit',
          (selected ? '暂存并提交' : '提交暂存区') + ' · ' + plan.files.length + ' 个文件',
          { tag: 'commit', plan, draft, combined: !!selected },
        )
      },
      async execute(_, ctx) {
        live(ctx)
        return applyGitCard(ctx)
      },
    },
  ]
  return [...inspect, ...mutate]
}

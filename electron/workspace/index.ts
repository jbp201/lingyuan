import { randomUUID } from 'node:crypto'
import { WorkspaceQueue, fileReadKey } from '../../src/shared/read-queue'
import type {
  ChangePlan,
  WorkspaceAction,
  WorkspaceOutput,
  WorkspacePort,
  WorkspaceReply,
} from '../../src/code/contracts'
import { findFiles, preparePlan, relativeName } from '../../src/code/files'
import { enumerate, readDisk, readDocument, readImage, selectRoot, verifyRoot, type Root } from './disk'
import { Journal, type WorkspaceVault } from './journal'
import { outputPath } from '../../src/code/present/records'
import { projectDocument } from '../../src/code/project-documents'
import { executeCommand, planCommand } from './commands'
import { gitSummary, gitPatch, gitFileHistory, gitFileSnapshot } from './git'
import { LocalGitReview } from './git-review'
import { overview, RepositoryLog } from './repository/read'
import { BranchActions } from './repository/write'
import { RemoteActions } from './repository/remote'
import { remoteOverview } from './repository/remote-policy'
import { CloneActions } from './repository/clone'
import { DesktopFolders, presentFolder } from './folders'
import { saveDelivery } from './delivery'
import { WorktreeActions } from './worktrees'
import { WorktreeStore } from './worktrees/store'
import { denyLink, linked, repositoryHead, verifyGitRoot } from './worktrees/layout'

export type { WorkspaceAction, WorkspaceOutput, WorkspaceReply } from '../../src/code/contracts'

export interface WorkspaceOptions {
  chooseDirectory: (purpose?: 'clone' | 'worktree') => Promise<string | null>
  chooseDroppedDirectory?: (ticket: string) => Promise<{ path: string; node?: string } | null>
  activeScope?: () => string
  onProjectClosed?: () => void
  markDelivery?: (path: string) => Promise<string | undefined>
  chooseDelivery?: (defaultPath: string) => Promise<string | null>
  emit: (event: WorkspaceOutput) => void
  vault: WorkspaceVault
  storageRoot?: string
}

export function createWorkspaceService(
  options: WorkspaceOptions,
): WorkspacePort & { terminalProject: (lease: string) => Root } {
  let current:
    | {
        root: Root
        journal: Journal
        git: LocalGitReview
        log: RepositoryLog
        branches: BranchActions
        remote: RemoteActions
        worktrees: WorktreeActions
        owner: string
      }
    | undefined
  let closed = false
  let closing: string | undefined
  const queue = new WorkspaceQueue()
  const executions = new Map<string, AbortController>()
  const edits = new Map<string, ChangePlan>()
  const gitLists = new Map<string, { path: string; commits: string[] }>()
  const commands = new Map<string, Awaited<ReturnType<typeof planCommand>>>()
  // Only the metadata from this root's last local tree can introduce an
  // image. A guessed path outside that list must not trigger a disk read.
  let imagePaths = new Set<string>()
  const clones = new CloneActions(
    requireScope,
    () => options.chooseDirectory('clone'),
    () => current?.root,
  )
  function clear() {
    if (current) options.onProjectClosed?.()
    for (const control of executions.values()) control.abort()
    current?.git.dispose()
    current?.branches.clear()
    current?.remote.clear()
    current?.worktrees.clear()
    clones.clear()
    current?.log.clear()
    current = undefined
    closing = undefined
    edits.clear()
    gitLists.clear()
    commands.clear()
    imagePaths.clear()
  }
  function remember<T>(store: Map<string, T>, key: string, value: T) {
    store.set(key, value)
    if (store.size > 12) store.delete(store.keys().next().value!)
  }
  function requireScope(owner: string) {
    if (
      closed ||
      typeof owner !== 'string' ||
      !/^[\w-]{1,96}$/.test(owner) ||
      (options.activeScope && options.activeScope() !== owner)
    )
      throw new Error('资料空间已切换。请在当前资料空间重新选择文件夹。')
  }
  function validate(lease: string) {
    if (closed || closing === lease || !current || current.root.project.lease !== lease)
      throw new Error('当前项目已改变，请重新选择文件。')
    requireScope(current.owner)
    return current
  }

  async function perform(action: WorkspaceAction): Promise<WorkspaceReply<WorkspaceAction>> {
    if (closed) throw new Error('工作区已关闭。')
    if (!('lease' in action)) {
      const owner = action.scope ?? 'guest'
      requireScope(owner)
      const folders = new DesktopFolders(options.vault, owner, () => requireScope(owner))
      if (action.type === 'clonePrepare') return clones.prepare(owner, action.url)
      if (action.type === 'cloneApply') return clones.apply(owner, action.id, (root) => folders.store(root))
      if (action.type === 'cloneCancel') return clones.cancel(owner, action.id)
      if (action.type === 'recentFolders') return (await folders.list()).map(presentFolder)
      if (action.type === 'forgetFolder') {
        if (current?.root.project.id === action.id) throw new Error('请先关闭正在使用的文件夹。')
        await folders.forget(action.id)
        if (current && linked(current.root)?.primary.project.id === action.id) denyLink(current.root)
        return
      }
      let root: Root
      if (action.type === 'choose') {
        const dropped = action.dropTicket !== undefined
        if (dropped && (!options.chooseDroppedDirectory || typeof action.dropTicket !== 'string'))
          throw Error('请点「项目文件夹」手动选择本机目录。')
        const choice = dropped ? await options.chooseDroppedDirectory!(action.dropTicket!) : undefined
        const selected = dropped ? choice?.path : await options.chooseDirectory()
        requireScope(owner)
        if (!selected) return null
        root = await selectRoot(selected, owner)
        if (choice?.node && choice.node !== root.node) throw Error('目录已变化，请重新选择。')
        if (action.expectedId && action.expectedId !== root.project.id)
          throw new Error('所选文件夹与原记录不符。可返回选择原目录，或为对话更换文件夹。')
        // Dragging the active folder to start another chat must not reset
        // the user's editor, worktree approvals or terminal sessions.
        if (dropped && current?.owner === owner && current.root.project.id === root.project.id) {
          const lease = current.root.project.lease
          await verifyRoot(current.root)
          return presentFolder(validate(lease).root.project)
        }
      } else if (action.type === 'reopenFolder') {
        if (action.worktreeFrom !== undefined && validate(action.worktreeFrom).owner !== owner)
          throw Error('资料空间已变化，请重新选择文件夹。')
        root =
          action.worktreeFrom !== undefined
            ? await validate(action.worktreeFrom).worktrees.open(action.id)
            : await folders.reopen(action.id)
      } else throw new Error('未知项目操作。')
      requireScope(owner)
      try {
        await folders.store(root)
      } catch {
        requireScope(owner)
        root.project.sessionOnly = true
      }
      await verifyRoot(root)
      const store = new WorktreeStore(options.vault, owner, () => requireScope(owner))
      await store.attach(root)
      if (action.type === 'reopenFolder' && action.worktreeFrom !== undefined) {
        validate(action.worktreeFrom)
        await verifyGitRoot(root)
      }
      requireScope(owner)
      clear()
      current = {
        root,
        owner,
        journal: new Journal(options.vault, root, () => validate(root.project.lease)),
        git: new LocalGitReview(root, () => validate(root.project.lease)),
        log: new RepositoryLog(root),
        branches: new BranchActions(root, () => validate(root.project.lease)),
        remote: new RemoteActions(root, () => validate(root.project.lease)),
        worktrees: new WorktreeActions(
          root,
          store,
          owner,
          () => options.chooseDirectory('worktree'),
          () => validate(root.project.lease),
        ),
      }
      return presentFolder(root.project)
    }
    if (action.type === 'close' && current?.root.project.lease === action.lease) return clear()
    const { root, journal, git, log, branches, remote, worktrees } = validate(action.lease)
    await verifyRoot(root)
    validate(action.lease)
    const read = async (path: string) => (await readDisk(root, relativeName(path)))?.document ?? null
    switch (action.type) {
      case 'checkFolder':
        return
      case 'saveDelivery': {
        if (!options.chooseDelivery) throw new Error('当前版本暂不支持保存到项目，请使用普通另存为。')
        return saveDelivery(
          root,
          action.name,
          action.bytes,
          options.chooseDelivery,
          () => validate(action.lease),
          options.markDelivery,
        )
      }
      case 'tree': {
        const tree = await enumerate(root, true)
        validate(action.lease)
        imagePaths = new Set(tree.images?.map((file) => file.path))
        return tree
      }

      case 'projectResult': {
        const path = outputPath(action.path)
        // The renderer receives only a fingerprint for a model proposal.
        // Export requires the exact fingerprint again after a local click.
        let bytes: Uint8Array
        let version: string
        if (projectDocument(path)) {
          const file = await readDocument(root, path)
          if (!file.bytes) throw Error('当前文档不可用。')
          bytes = file.bytes
          version = file.version
        } else {
          const file = await readDisk(root, path)
          if (!file) throw Error('项目文件已移动或删除。')
          bytes = file.bytes
          version = file.document.version
        }
        await verifyRoot(root)
        validate(action.lease)
        if (action.version !== undefined && action.version !== version)
          throw Error('项目文件已更新，请重新核对交付版本。')
        return { version, size: bytes.byteLength, ...(action.version === version ? { bytes } : {}) }
      }
      case 'readImage': {
        if (!imagePaths.has(action.path)) throw Error('请刷新项目目录并重新选择图片。')
        const file = await readImage(root, action.path, action.verify)
        await verifyRoot(root)
        validate(action.lease)
        return file
      }
      case 'readDocument': {
        const file = await readDocument(root, action.path, action.verify)
        await verifyRoot(root)
        validate(action.lease)
        return file
      }
      case 'read': {
        const file = await read(action.path)
        await verifyRoot(root)
        validate(action.lease)
        if (!file) throw new Error('文件已不存在，请刷新项目。')
        return file
      }
      case 'search': {
        const tree = await enumerate(root)
        const result = await findFiles(tree.files, action, read, tree.truncated)
        result.truncated ||= tree.truncated
        return result
      }
      case 'history':
        return journal.history()
      case 'backup':
        return journal.backup(action.id, action.path)
      case 'turnHistory':
        return journal.turnHistory(action.query, action.focus, action.compare)
      case 'turnPreview':
        return journal.turnPreview(action.selection)
      case 'turnCommit':
        return journal.turnCommit(action.planId)
      case 'gitStatus':
        return gitSummary(root)
      case 'repositoryHead': {
        const label = await repositoryHead(root)
        validate(action.lease)
        return label
      }
      case 'repositoryWorktrees': {
        const result = await worktrees.list()
        validate(action.lease)
        return result
      }
      case 'worktreePrepare':
        return worktrees.prepare(action.intent)
      case 'worktreeCompare':
        return worktrees.integration.review(action.folderId, action.drafts)
      case 'worktreeCommits':
        return worktrees.integration.commits(action.id, action.offset)
      case 'worktreeDifference':
        return worktrees.integration.difference(action.id, action.path)
      case 'worktreeMerge': {
        const result = await worktrees.integration.merge(action.id)
        const live = validate(action.lease)
        log.clear()
        branches.clear()
        worktrees.clear()
        remote.clear()
        commands.clear()
        gitLists.clear()
        edits.clear()
        git.dispose()
        live.git = new LocalGitReview(root, () => validate(root.project.lease))
        return result
      }
      case 'worktreeApply': {
        const result = await worktrees.apply(action.id)
        validate(action.lease)
        return result
      }
      case 'repositoryOverview': {
        const result = await overview(root)
        validate(action.lease)
        return result
      }
      case 'repositoryHistory': {
        const result = await log.list(action.cursor)
        validate(action.lease)
        return result
      }
      case 'repositoryCommit': {
        const result = await log.detail(action.id, action.index)
        validate(action.lease)
        return result
      }
      case 'repositoryPatch': {
        const result = await log.patch(action.id, action.index, action.path)
        validate(action.lease)
        return result
      }
      case 'repositoryPrepare':
        return branches.prepare(action.intent)
      case 'repositoryRemotes': {
        const value = await remoteOverview(root)
        validate(action.lease)
        return value
      }
      case 'remotePrepare':
        return remote.prepare(action.intent)
      case 'remoteTransition':
        return remote.preview(action.id, action.path)
      case 'remoteApply': {
        const result = await remote.apply(action.id)
        const live = validate(action.lease)
        if (result.kind === 'advance') {
          log.clear()
          branches.clear()
          edits.clear()
          commands.clear()
          gitLists.clear()
          git.dispose()
          live.git = new LocalGitReview(root, () => validate(root.project.lease))
        }
        return result
      }
      case 'repositoryTransition':
        return branches.preview(action.id, action.path)
      case 'repositoryApply': {
        const result = await branches.apply(action.id)
        const live = validate(action.lease)
        log.clear()
        if (result.checkout) {
          edits.clear()
          commands.clear()
          gitLists.clear()
          git.dispose()
          live.git = new LocalGitReview(root, () => validate(root.project.lease))
        }
        return result
      }
      case 'gitPatch':
        return gitPatch(root, action.path, action.layer)
      case 'gitFileHistory': {
        const { path, commits, versions, truncated } = await gitFileHistory(root, action.path)
        validate(action.lease)
        const id = randomUUID()
        remember(gitLists, id, { path, commits })
        return { id, path, versions, truncated }
      }
      case 'gitFileSnapshot': {
        const list = gitLists.get(action.id)
        if (
          !list ||
          list.path !== relativeName(action.path) ||
          !Number.isSafeInteger(action.index) ||
          action.index < 0 ||
          action.index >= list.commits.length
        )
          throw new Error('文件历史已失效，请重新读取 Git 记录。')
        const file = await gitFileSnapshot(root, list.path, list.commits[action.index])
        validate(action.lease)
        return file
      }
      case 'gitPrepare':
        return git.prepare(action.intent)
      case 'gitApply':
        return git.apply(action.id, action.message, action.blocks)
      case 'prepare': {
        const plan = await preparePlan(
          { id: randomUUID(), lease: action.lease, title: action.title, runId: action.runId },
          action.files,
          read,
        )
        remember(edits, plan.id, plan)
        return structuredClone(plan)
      }
      case 'apply': {
        const plan = edits.get(action.planId)
        if (!plan) throw new Error('请先审阅本次变更。')
        edits.delete(plan.id)
        return journal.apply(plan, action.paths)
      }
      case 'discard':
        journal.discardTurn(action.planId)
        edits.delete(action.planId)
        commands.delete(action.planId)
        git.discard(action.planId)
        branches.discard(action.planId)
        remote.discard(action.planId)
        worktrees.discard(action.planId)
        return
      case 'undo':
        return journal.undo(action.id, action.reviewed)
      case 'prepareCommand': {
        const command = await planCommand(root, action.command, action.runId)
        remember(commands, command.plan.id, command)
        return structuredClone(command.plan)
      }
      case 'run': {
        const prepared = commands.get(action.planId)
        if (!prepared) throw new Error('请重新确认命令。')
        commands.delete(action.planId)
        const controller = executions.get(action.requestId)
        if (!controller) throw new Error('命令请求已失效。')
        controller.signal.throwIfAborted()
        return executeCommand(root, prepared, action.requestId, controller.signal, options.emit)
      }
      case 'stop':
        return
      default:
        throw new Error('未知项目操作。')
    }
  }
  const dispatch: WorkspacePort['dispatch'] = async <A extends WorkspaceAction>(
    action: A,
  ): Promise<WorkspaceReply<A>> => {
    if (action.type === 'stop') {
      validate(action.lease)
      executions.get(action.requestId)?.abort()
      return undefined as WorkspaceReply<A>
    }
    if (action.type === 'cloneCancel') {
      requireScope(action.scope)
      clones.cancel(action.scope, action.id)
      return undefined as WorkspaceReply<A>
    }
    if (action.type === 'remoteStop') {
      validate(action.lease).remote.stop(action.id)
      return undefined as WorkspaceReply<A>
    }
    if (action.type === 'close' && current?.root.project.lease === action.lease) {
      // The native picker may still be awaiting a decision when the renderer leaves its scope.
      closing = action.lease
      options.onProjectClosed?.()
      current?.remote.clear()
      clones.clear()
      for (const control of executions.values()) control.abort()
    }
    const request = structuredClone(action)
    if (request.type === 'run') {
      validate(request.lease)
      if (executions.size) throw new Error('已有项目命令正在运行。')
      // Register before queueing so an immediate Stop can also cancel a pending launch.
      executions.set(request.requestId, new AbortController())
    }
    const key =
      request.type === 'read' && typeof request.path === 'string' ? fileReadKey(request.path) : undefined
    const operation = queue
      .schedule(key, () => perform(request))
      .finally(() => {
        if (request.type === 'run') executions.delete(request.requestId)
      })
    return operation as Promise<WorkspaceReply<A>>
  }
  return {
    dispatch,
    // This is a main-process capability, never a dispatcher command.
    terminalProject: (lease) => validate(lease).root,
    dispose() {
      closed = true
      clear()
    },
  }
}

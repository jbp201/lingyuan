import {
  detachCodeDraft,
  flushProjectChat,
  prepareProjectChat,
  recoverCodeDraft,
  showCodeThread,
} from '../core/project-chat'
import { data, go, openThread, patchThread, scope, show, threadById, toast, ui, warn } from '../core/app'
import { ensureFolderReady, folderBusy, getWorkspace } from '../core/workspace'
import { fileAccessName, permissionForLink } from '../core/file-access'
import { isDesktop } from '../platform'
import {
  ensureOwner,
  openFolders,
  refOf,
  requestFor,
  useLibrary,
  type FolderOptions,
  type FolderRef,
  type FolderRequest,
  type FolderRow,
} from './state'

const refocus = () =>
  requestAnimationFrame(() =>
    document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')?.focus(),
  )

export function bindingProblem(request: FolderRequest, clearing = false) {
  const thread = threadById(request.threadId)
  if (thread?.origin) return '配对设备上的对话不获得本机文件权限。请新开本机对话。'
  if (request.threadId && !thread) return '这条对话已不存在。'
  if (!thread && (!request.home || ui().page !== 'home')) return '请先回到要关联的对话。'
  if (thread && (ui().thread !== thread.id || ui().page !== 'thread')) return '当前对话已切换，请重新选择。'
  if (folderBusy(thread)) return '任务正在运行、待审核或排队，结束后可更改关联。'
  if (!clearing && ui().attachments.some((a) => a.analysis))
    return '请先移除本机分析表，或另开一条文件夹对话。'
  const ref = thread ? thread.workspace : ui().nextWorkspace
  if (ref?.id !== request.original) return '文件夹关联已改变，请重新打开面板。'
  return ''
}

function checkSpace(projectId?: string) {
  if (projectId && !data().projects.some((p) => p.id === projectId && !p.done))
    throw new Error('项目空间已结项或已移除，请选择其他空间。')
}

function finish(request: FolderRequest) {
  useLibrary.setState({ request: undefined })
  request.onNavigate?.()
}

let operation = 0
window.addEventListener('lingyuan:scope-leave', () => {
  operation++
})

export async function perform<T>(request: FolderRequest, work: (valid: () => void) => Promise<T>) {
  ensureOwner(request.owner)
  if (useLibrary.getState().pending) throw new Error('文件夹正在切换，请稍后重试。')
  const version = ++operation
  const valid = () => {
    ensureOwner(request.owner)
    if (version !== operation) throw new Error('文件夹操作已取消。')
  }
  useLibrary.setState({ pending: true })
  try {
    return await work(valid)
  } finally {
    if (version === operation) useLibrary.setState({ pending: false })
  }
}

async function access(folder: FolderRow, valid: () => void) {
  const code = await getWorkspace()
  valid()
  if (code.project?.id === folder.id) await code.checkFolder()
  else if (folder.kind === 'sandbox') {
    if (!folder.available) throw new Error('此内置项目不在当前设备。可导入 ZIP 副本，再为对话更换关联。')
    await code.openLocal(folder.id)
  } else {
    if (!folder.available) throw new Error('请重新选择并授权原文件夹。')
    await code.reopenFolder(folder.id)
  }
  valid()
  if (code.project?.id !== folder.id) throw new Error('当前文件夹已切换，请重试。')
  return code.project
}

function attached(request: FolderRequest, selected?: FolderRef) {
  const issue = bindingProblem(request, !selected)
  if (issue) throw new Error(issue)
  const old = request.threadId ? threadById(request.threadId)?.workspace : ui().nextWorkspace
  const ref = selected && permissionForLink(selected.id, selected.name, old)
  const previous = request.original
  const mode = ref && previous !== ref.id ? 'auto' : ui().mode
  if (request.threadId) {
    if (previous && previous !== ref?.id) detachCodeDraft(previous, request.threadId)
    patchThread(request.threadId, () => ({
      workspace: ref,
      ...(ref && previous !== ref.id ? { composerMode: 'auto' as const } : {}),
    }))
    show({ mode, ...(ref ? { web: 'off' as const } : {}) })
  } else {
    show({ nextWorkspace: ref, mode, ...(ref ? { web: 'off' as const } : {}) })
  }
  finish(request)
  if (!ref) toast('已解除关联，消息与草稿已保留。')
  refocus()
}

function fresh(request: FolderRequest, folder: FolderRef) {
  checkSpace(request.projectId)
  go('home', {
    draft: '',
    attachments: [],
    mode: 'auto',
    web: 'off',
    project: request.projectId,
    nextWorkspace: permissionForLink(folder.id, folder.name),
    nextBinding: undefined,
    skillId: undefined,
    localOnly: data().privateByDefault,
    knowledgeIds: undefined,
  })
  finish(request)
  refocus()
}

export async function newTaskChat(source: string, target: string, threadId: string) {
  const owner = scope()
  const request = requestFor({ intent: 'new', projectId: threadById(threadId)?.project })
  await perform(request, async (valid) => {
    const sourceThread = threadById(threadId)
    if (
      !sourceThread ||
      sourceThread.origin ||
      sourceThread.workspace?.id !== source ||
      folderBusy(sourceThread)
    )
      throw Error('请等待原目录的任务结束。')
    checkSpace(request.projectId)
    const code = await getWorkspace()
    valid()
    if (code.project?.id !== source) throw Error('请先从当前对话打开原项目文件夹。')
    const lease = code.project.lease
    const trees = await code.repositoryWorktrees(lease)
    valid()
    if (trees.primary.id !== source || !trees.entries.some((t) => t.id === target && t.status === 'ready'))
      throw Error('工作树已变化，请从仓库页重新选择。')
    const project = await code.openWorktree(target, lease)
    valid()
    if (
      owner !== scope() ||
      !project ||
      project.id !== target ||
      threadById(threadId)?.workspace?.id !== source
    )
      throw Error('工作树状态已变化，请核对当前项目。')
    fresh(request, project)
  })
}

export function unbindFolder(request: FolderRequest) {
  ensureOwner(request.owner)
  if (!useLibrary.getState().pending) attached(request)
}

export function openFolder(
  request: FolderRequest,
  folder: FolderRow,
  action: 'bind' | 'new' | 'editor' | 'open',
  draftKey?: string,
) {
  return perform(request, async (valid) => {
    if (action === 'bind') {
      const issue = bindingProblem(request)
      if (issue) throw new Error(issue)
    }
    if (action === 'new') checkSpace(request.projectId)
    const current = await access(folder, valid)
    if (action === 'bind') attached(request, current)
    if (action === 'new') fresh(request, current)
    if (action === 'editor') {
      await flushProjectChat()
      await prepareProjectChat(current)
      valid()
      const live = await getWorkspace()
      valid()
      live.assertCurrent(current.lease)
      if (draftKey) recoverCodeDraft(current, draftKey)
      else if (request.threadId && threadById(request.threadId)?.workspace?.id === current.id)
        showCodeThread(request.threadId)
      go('code')
      finish(request)
    }
    if (current.sessionOnly) toast('本次可使用此目录，未能保存最近记录。', 'alert')
    return current
  })
}

type FolderDrop = { claim: () => Promise<string>; check: () => void }

export async function pickDesktop(request: FolderRequest, expectedId?: string, drop?: FolderDrop) {
  return perform(request, async (valid) => {
    const ticket = drop ? await drop.claim() : undefined
    if (drop && !ticket) throw Error('请重新拖入一个本机文件夹。')
    valid()
    const code = await getWorkspace()
    valid()
    const result = await code.choose(expectedId, ticket && drop ? { ticket, check: drop.check } : undefined)
    valid()
    if (result?.sessionOnly) toast('目录仅在本次会话中可用，请检查本机存储。', 'alert')
    return result
  })
}

/** Direct system picker for the chat toolbar. Cancellation never binds the previous folder. */
export async function chooseFolder(
  options: Omit<FolderOptions, 'intent'> & { intent?: 'bind' | 'new' } = {},
  drop?: FolderDrop,
) {
  if (!isDesktop) return openFolders(options)
  const request = requestFor(options)
  try {
    const problem = request.intent === 'bind' && bindingProblem(request)
    if (problem) throw new Error(problem)
    const folder = await pickDesktop(request, undefined, drop)
    if (!folder) return
    ensureOwner(request.owner)
    if (drop) {
      drop.check()
      const issue = bindingProblem(request)
      if (issue) throw new Error(issue)
    }
    if (request.intent === 'new') fresh(request, folder)
    else if (
      request.intent === 'bind' &&
      (drop ? !request.threadId && !request.original : !request.original || request.original === folder.id)
    ) {
      attached(request, folder)
      if (drop && !folder.sessionOnly)
        toast(
          '已关联项目文件夹，文件权限为「' +
            fileAccessName(ui().nextWorkspace?.access) +
            '」。未添加附件。',
        )
    } else useLibrary.setState({ request: { ...request, folderId: folder.id } })
  } catch (e) {
    if (request.owner === scope()) warn(e)
  }
}

export function createLocal(request: FolderRequest, name: string) {
  return perform(request, async (valid) => {
    const label = name.trim()
    if (!label || label.length > 100 || /[\\/]/.test(label))
      throw new Error('请输入不含路径分隔符的项目名，最多 100 字。')
    const code = await getWorkspace()
    valid()
    const folder = await code.fromFiles(label, { 'README.md': '# ' + label + '\n' }, 'README.md')
    valid()
    if (!folder) throw new Error('未能创建内置项目。')
    return folder
  })
}

export function importArchive(request: FolderRequest, file: File) {
  return perform(request, async (valid) => {
    const code = await getWorkspace()
    valid()
    const skipped = await code.importZip(file)
    valid()
    if (!code.project) throw new Error('没有可用的项目文件。')
    return { project: code.project, skipped }
  })
}

export function forgetDesktop(request: FolderRequest, id: string) {
  return perform(request, async (valid) => {
    const code = await getWorkspace()
    valid()
    await code.forgetFolder(id)
    valid()
  })
}

export async function visitThread(folder: FolderRow, threadId: string, request: FolderRequest) {
  const original = threadById(threadId)
  ensureOwner(request.owner)
  if (!original || original.origin || original.workspace?.id !== folder.id)
    throw new Error('这条对话的关联已经改变，请重新选择。')
  openThread(threadId)
  finish(request)
  if (!folder.available || original.archived) return
  try {
    await ensureFolderReady(refOf(folder))
  } catch (e) {
    if (request.owner === scope() && ui().thread === threadId) warn(e)
  }
}

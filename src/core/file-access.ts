import type { ChatEntry, FileAccess, Thread } from './types'
import type { Tool } from '../engine'
import { clearThreadEdits } from './turn-edits'
import { data, patchThread, scope, show, threadById, ui } from './app'

export const fileAccessOptions = [
  { id: 'read', name: '只读', tip: '可查看本项目的文件和差异，不改文件或运行项目命令' },
  { id: 'ask', name: '先确认', tip: '写入前查看文件差异，由你决定是否应用' },
  { id: 'write', name: '直接改', tip: '本对话可直接改当前项目文件，运行命令和更改 Git 仍需确认' },
] as const

/** A legacy link never silently inherits a more permissive new default. */
export const fileAccess = (value: unknown): FileAccess =>
  value === 'write' || value === 'read' ? value : 'ask'
export const fileAccessName = (value: unknown) =>
  fileAccessOptions.find((item) => item.id === fileAccess(value))!.name

export function permissionForLink(
  id: string,
  name: string,
  previous?: Thread['workspace'],
): NonNullable<Thread['workspace']> {
  return { id, name, access: fileAccess(id === previous?.id ? previous.access : data().defaultFileAccess) }
}

export function chooseAccess(threadId: string | undefined, folderId: string, access: FileAccess) {
  const thread = threadById(threadId)
  if (threadId) {
    if (!thread || thread.origin || thread.workspace?.id !== folderId) return false
    clearThreadEdits(threadId)
    patchThread(threadId, (current) =>
      current.workspace?.id === folderId ? { workspace: { ...current.workspace, access } } : {},
    )
  } else {
    const draft = ui().nextWorkspace
    if (ui().thread || ui().page !== 'home' || draft?.id !== folderId) return false
    show({ nextWorkspace: { ...draft, access } })
  }
  return true
}

export function projectAccess(owner: string, thread: Thread, turn: ChatEntry, folder: string) {
  // Permission changes are local decisions. A relayed request or an automated step can never
  // inherit a local chat's direct-write grant. Keep the read-only restriction even for those turns.
  const manual = !!(
    turn.sentBy ||
    turn.origin ||
    turn.planStep ||
    turn.windowTask ||
    turn.writing ||
    thread.origin
  )
  const current = () => {
    const active = threadById(thread.id)
    if (scope() !== owner || !active || active.origin || active.workspace?.id !== folder) return 'read'
    const permission = fileAccess(active.workspace.access)
    if (permission === 'read' || turn.mode !== 'execute') return 'read'
    return manual ? 'ask' : permission
  }
  const edit = () => {
    if (current() === 'read') throw Error('当前项目只读，本次没有写入或运行命令。')
  }
  return {
    current,
    mayGrant: () => !manual && current() === 'ask',
    tools(tools: Tool[]): Tool[] {
      // Remove mutations at declaration time. Check again at prepare and execute in case the user
      // changes permission between the request, its approval and the actual workspace operation.
      if (current() === 'read') return tools.filter((t) => t.risk === 'read')
      return tools.map((tool): Tool =>
        tool.risk === 'read'
          ? tool
          : {
              ...tool,
              prepare: tool.prepare
                ? async (args, ctx) => {
                    edit()
                    return tool.prepare!(args, ctx)
                  }
                : undefined,
              async execute(args, ctx) {
                edit()
                return tool.execute(args, ctx)
              },
            },
      )
    },
    instruction() {
      const permission = current()
      if (permission === 'read')
        return '当前项目为只读。可以检查项目和差异，不能更改项目文件、仓库状态或运行项目命令。'
      const choice =
        permission === 'write' ? '已授权 edit_files 直接修改项目文件。' : '项目写入由用户在差异卡中确认。'
      return (
        choice +
        '用户要求创建或修改本项目文件时，调用 edit_files 实际写入。先读取需要修改的旧文件。只有收到保存回执后才能说已写入。运行项目命令或变更仓库须另行确认。'
      )
    },
  }
}

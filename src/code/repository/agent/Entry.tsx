import { useEffect, useState, useSyncExternalStore } from 'react'
import { ChevronRight, Copy, GitBranch, GitCommitHorizontal } from 'lucide-react'
import { go, scope, threadById, toast, ui, warn } from '../../../core/app'
import { copyText } from '../../../core/clipboard'
import { ensureFolderReady, getWorkspace, useCode } from '../../../core/workspace'
import type { ChatEntry, Thread } from '../../../core/types'
import { isDesktop } from '../../../platform'
import { Spinner } from '../../../ui/primitives'
import type { RepositoryTab } from '../../contracts'
import './entry.css'

type Folder = NonNullable<Thread['workspace']>
const noChanges = () => () => {}

export async function openChatRepository(folder: Folder, id?: string, tab: RepositoryTab = 'changes') {
  const owner = scope()
  const start = ui()
  const current = () => {
    const thread = id ? threadById(id) : undefined
    return (
      owner === scope() &&
      ui().page === start.page &&
      ui().thread === start.thread &&
      (id
        ? !!thread && !thread.origin && thread.workspace?.id === folder.id
        : ui().nextWorkspace?.id === folder.id)
    )
  }
  if (!isDesktop || !current()) return
  await ensureFolderReady(folder)
  if (!current()) return
  const code = await getWorkspace()
  const project = code.project
  if (!current() || !project || project.id !== folder.id || project.kind !== 'desktop') return
  if (start.page !== 'code') {
    const { prepareProjectChat, showCodeThread } = await import('../../../core/project-chat')
    if (!current()) return
    await prepareProjectChat(project)
    if (!current()) return
    code.assertCurrent(project.lease)
    if (id) showCodeThread(id)
  }
  code.showRepository(tab)
  if (start.page !== 'code') go('code')
}

export function RepositoryButton({ folder, id }: { folder: Folder; id?: string }) {
  const code = useCode((s) => s.workspace)
  const [loading, wait] = useState(false)
  const state = useSyncExternalStore(code?.subscribe ?? noChanges, () => {
    if (!isDesktop || !code) return
    if (code.project?.id === folder.id)
      return code.project.kind === 'desktop' ? code.getState().repositoryBranch || 'Git' : undefined
    if (code.getState().desktopFolders.some((row) => row.id === folder.id)) return 'Git'
  })
  const open = async () => {
    if (loading || !state) return
    wait(true)
    try {
      await openChatRepository(folder, id)
    } catch (e) {
      warn(e)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (!state) return
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        !event.shiftKey ||
        event.key.toLowerCase() !== 'g' ||
        document.querySelector('dialog[open]')
      )
        return
      event.preventDefault()
      void open()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return state ? (
    <button
      type="button"
      className="ly-chat-repo"
      aria-label="打开项目 Git 仓库"
      title={'Git 仓库 · ' + state + ' · Ctrl+Shift+G'}
      onClick={() => void open()}
      disabled={loading}
    >
      {loading ? <Spinner /> : <GitBranch size={14} />}
      <bdi>{state}</bdi>
    </button>
  ) : null
}

export function CommitLink({ thread, entry }: { thread: Thread; entry: ChatEntry }) {
  const folder = thread.workspace
  if (!isDesktop || !folder || thread.origin) return null
  const prefix = 'git:' + folder.id + ':commit:'
  const refs =
    entry.steps?.flatMap((step) =>
      step.name === 'git_commit' && step.status === 'success' && step.reference?.startsWith(prefix)
        ? [step.reference.slice(prefix.length)]
        : [],
    ) ?? []
  const heads = refs.filter((head) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(head))
  if (!heads.length) return null
  return (
    <div className="ly-commit-receipts" aria-label="本轮本地提交">
      {heads.map((head) => (
        <div key={head}>
          <button
            type="button"
            className="ly-commit-open"
            title="查看本项目提交历史"
            onClick={() => void openChatRepository(folder, thread.id, 'history').catch(warn)}
          >
            <GitCommitHorizontal size={17} />
            <span>已提交到本地</span>
            <code>{head.slice(0, 9)}</code>
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="ly-commit-copy"
            aria-label="复制完整提交编号"
            title={head}
            onClick={() =>
              void copyText(head)
                .then(() => toast('已复制提交编号'))
                .catch(warn)
            }
          >
            <Copy size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

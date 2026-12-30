import { useState } from 'react'
import { ArrowUpRight, GitFork } from 'lucide-react'
import { threadById, warn } from '../../core/app'
import type { Thread, ChatEntry } from '../../core/types'
import { folderBusy } from '../../core/workspace'
import { Spinner } from '../../ui/primitives'
import { isDesktop } from '../../platform'
export function TaskFolderLink({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const [opening, open] = useState('')
  const folder = thread.workspace
  if (!folder || !isDesktop || thread.origin || entry.role !== 'assistant') return null
  const prefix = 'git:' + folder.id + ':worktree:'
  const links =
    entry.steps?.flatMap((item) =>
      item.name === 'git_worktree' && item.status === 'success' && item.reference?.startsWith(prefix)
        ? [
            {
              target: item.reference.slice(prefix.length),
              branch: item.summary.split(' · ').slice(1).join(' · '),
            },
          ]
        : [],
    ) ?? []
  if (!links.length) return null
  async function start(target: string) {
    if (opening || !folder) return
    open(target)
    try {
      const { newTaskChat } = await import('../../folders/actions')
      if (threadById(thread.id)?.workspace?.id !== folder.id) throw Error('对话关联已变化。')
      await newTaskChat(folder.id, target, thread.id)
    } catch (error) {
      warn(error)
    } finally {
      open('')
    }
  }
  return (
    <div className="ly-commit-receipts" aria-label="本轮新工作树">
      {links.map(({ target, branch }) => (
        <div key={target}>
          <button
            className="ly-commit-open"
            disabled={!!opening || folderBusy(thread)}
            type="button"
            title="在任务目录中单独开始一条新对话"
            onClick={() => void start(target)}
          >
            {opening === target ? <Spinner /> : <GitFork size={15} />}
            <bdi>{branch || '任务工作树'}</bdi>
            <span>新对话</span>
            <ArrowUpRight size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

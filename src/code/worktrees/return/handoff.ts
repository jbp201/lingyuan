import type { CodeWorkspace } from '../../workspace'
import type { TaskReview, WorktreeComparison } from './types'

// The task view grants no write. After a deliberate return only a bookmark
// and the displayed revision IDs follow the user. The original project issues
// a new review after its editor layout and drafts have been restored.
const handoffs = new WeakMap<CodeWorkspace, { lease: string; selection: TaskReview }>()
export function takeReview(workspace: CodeWorkspace, lease: string) {
  const pending = handoffs.get(workspace)
  if (pending?.lease !== lease) return
  handoffs.delete(workspace)
  return pending.selection
}
export async function reviewAtHome(workspace: CodeWorkspace, plan: WorktreeComparison) {
  const project = await workspace.openWorktree(plan.primaryId, plan.lease)
  if (!project || project.id !== plan.primaryId) throw Error('无法切回原仓库，请先核对两个目录。')
  workspace.assertCurrent(project.lease)
  handoffs.set(workspace, {
    lease: project.lease,
    selection: {
      folderId: plan.folderId,
      prior: { taskHead: plan.taskHead, targetHead: plan.targetHead, from: plan.from },
    },
  })
  workspace.showRepository('worktrees')
}

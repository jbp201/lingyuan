import type { Thread } from '../../core/types'
import { scope, threadById, ui } from '../../core/app'
import { useCode } from '../../core/workspace'
import { jump } from '../lookup/jump'
import type { Position } from './visibility'
import { permitted } from './visibility'
import type { CheckedFile } from './record'

const changed = () => Error('此位置对应的文件或记录已变化。请查看本轮差异，或重新检查当前文件。')
const dirty = () => Error('当前文件有未保存草稿，已保留。请先核对草稿，不再跳到旧行号。')

/** A receipt does not confer access to any file. Require the original open
 * project and an unchanged, journal-proven write before using its location. */
export async function openIssue(thread: Thread, runId: string, file: CheckedFile, at: Position) {
  const workspace = useCode.getState().workspace
  const project = workspace?.project,
    owner = scope(),
    start = ui()
  const { path, id } = file
  if (!workspace || !project || project.id !== thread.workspace?.id || thread.origin) throw changed()
  const current = () => {
    const live = threadById(thread.id)
    return (
      owner === scope() &&
      useCode.getState().owner === owner &&
      useCode.getState().workspace === workspace &&
      ui().page === start.page &&
      ui().thread === start.thread &&
      workspace.project?.lease === project.lease &&
      !workspace.getState().opening &&
      !workspace.getState().writing &&
      !live?.origin &&
      live?.workspace?.id === project.id &&
      !!live.entries
        .find((entry) => entry.id === runId)
        ?.steps?.some(
          (step) => step.name === 'edit_files' && step.status === 'success' && step.reference === id,
        )
    )
  }
  function check() {
    if (!current()) throw changed()
    if (workspace?.isDirty(path)) throw dirty()
  }
  check()
  const report = await workspace.turnHistory(
    { projectId: project.id, runId, references: [id] },
    project.lease,
    path,
  )
  check()
  const item = report.files.find((row) => row.path === path)
  if (
    report.incomplete ||
    !item ||
    item.returned ||
    item.points[0] !== id ||
    (item.state !== 'ready' && item.state !== 'same') ||
    !item.diff
  )
    throw changed()
  const saved = await workspace.read(path, project.lease)
  check()
  if (saved.path !== path || saved.text !== item.diff.after || !permitted(saved.text, at)) throw changed()
  await jump(
    thread,
    runId,
    { path, line: at.line, column: at.column, version: saved.version, label: '语法提示' },
    {
      workspace,
      current,
      verify: check,
      opened: () => {},
    },
  )
}

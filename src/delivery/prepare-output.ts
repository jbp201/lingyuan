import type { ChangePlan } from '../code/contracts'
import type { CodeWorkspace } from '../code/workspace'
import { scope, threadById, toast } from '../core/app'
import { ensureFolderReady, getWorkspace } from '../core/workspace'
import type { Thread } from '../core/types'
import { checkedFiles, type Source } from './files'

export type ProjectReview = { workspace: CodeWorkspace; plan: ChangePlan }

export async function prepareOutput(
  thread: Thread,
  files: Source[],
  runId: string | undefined,
  active: () => boolean,
): Promise<ProjectReview | undefined> {
  const folder = thread.workspace
  const owner = scope()
  const source = checkedFiles(files)
  if (!folder || thread.origin) throw Error('请先在本机对话选择项目文件夹。')
  const current = () => owner === scope() && active() && threadById(thread.id)?.workspace?.id === folder.id
  if (!current()) return
  await ensureFolderReady(folder)
  if (!current()) return
  const workspace = await getWorkspace()
  if (!current()) return
  const valid = () => current() && workspace.project?.id === folder.id
  if (!valid() || !workspace.project) throw Error('文件夹关联已改变，请重新选择。')
  const lease = workspace.project.lease
  await workspace.refresh()
  workspace.assertCurrent(lease)
  const { files: listed, tabs } = workspace.getState()
  const next = []
  for (const f of source) {
    const old = listed.find((item) => item.path.toLowerCase() === f.path.toLowerCase())
    const tab = tabs.find((t) => t.path.toLowerCase() === f.path.toLowerCase())
    if (tab && (!tab.base || tab.base.text !== tab.text))
      throw Error(f.path + ' 有未保存的修改。请先在编程台处理。')
    if (old && old.path !== f.path) throw Error('与项目现有文件仅大小写不同，请在编程台核对 ' + old.path)
    const prior = old ? await workspace.read(old.path, lease) : null
    if (prior?.text !== f.text) next.push({ ...f, previous: prior?.version ?? null })
  }
  if (!valid()) return
  if (!next.length) {
    toast('内容已与项目文件一致。')
    return
  }
  const plan = await workspace.prepare('写入「' + folder.name + '」', next, runId, lease)
  if (!valid()) {
    await workspace.discard(plan)
    return
  }
  return { workspace, plan }
}

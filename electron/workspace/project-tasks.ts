import {
  classify,
  manifestPath,
  scriptTable,
  stagesFor,
  taskLabels,
  type TaskStamp,
} from '../../src/code/project-tasks/catalog'
import { digest, readDisk, type Root } from './disk'

type Seen = { path: string; version: string }
export async function reviewPackage(root: Root, name: string, expected?: string, runId?: string) {
  if (runId !== undefined && !expected) throw Error('请先核对本次任务的项目清单。')
  const file = await readDisk(root, manifestPath)
  if (!file) throw Error('此项目中没有 package.json。')
  const { text, version } = file.document
  if (expected !== undefined && expected !== version)
    throw Error('package.json 已更新，请刷新项目任务后重新核对。')
  const table = scriptTable(text)
  if (!Object.hasOwn(table, name) || typeof table[name] !== 'string')
    throw Error('当前项目没有这项 npm 脚本。')
  const selection = expected === undefined ? undefined : classify(table, name)
  if (expected !== undefined && !selection) throw Error('这项任务或关联脚本不在支持的单次检查范围内。')
  const task: TaskStamp | undefined = selection
    ? { name, kind: selection.kind, entries: selection.entries, version }
    : undefined
  const stages = selection?.stages ?? stagesFor(table, name)
  const observed: Seen[] = []
  for (const path of task?.entries ?? []) {
    const entry = await readDisk(root, path)
    if (!entry) throw Error('找不到命令直接指定的本地脚本，请核对文件。')
    observed.push({ path, version: entry.document.version })
  }
  const detail = [
    (task ? taskLabels[task.kind] + ' · ' : '') + manifestPath + ' · ' + version.slice(0, 12),
    stages
      .map((stage) => {
        const when = stage.phase === 'pre' ? '前置' : stage.phase === 'post' ? '后置' : '主任务'
        return when + ' · ' + stage.name + '\n' + stage.body
      })
      .join('\n\n'),
    observed.length
      ? '直接指定的入口\n' + observed.map((v) => v.path + ' · ' + v.version.slice(0, 12)).join('\n')
      : '',
    '按 npm 配置和每步退出状态执行。仅复核清单和上列入口的保存版本，未保存草稿不参与。测试发现、配置、插件和间接依赖仍可变化。',
  ]
    .filter(Boolean)
    .join('\n\n')
  // Check the manifest last, immediately before launching npm.
  observed.push({ path: manifestPath, version })
  // This stamp never leaves the local activity entry. A different saved
  // manifest or direct entry means the checks should not be grouped.
  if (task) task.fingerprint = digest(JSON.stringify([root.project.id, task.name, observed]))
  return { detail, observed, task }
}

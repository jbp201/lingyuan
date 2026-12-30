import type { RunInput } from '../../python/contracts'
import { BATCH_BYTES, FILE_BYTES, relativeName, validateText } from '../files'
import type { BufferTab, CodeWorkspace } from '../workspace'
import { importsOf, importLayout } from './imports'
import launcher from './launch.py?raw'

export const moduleLimit = 24
export const sourceLimit = 160000
export const dataLimit = 8
export type Candidate = { path: string; data: boolean; size: number }
export type Unit = Candidate & { text: string; draft: boolean; opened: boolean; reason: string }
export type Inventory = {
  entry: string
  lease: string
  candidates: Map<string, Candidate>
  suggested: Map<string, Unit>
  required: Set<string>
  roots: string[]
  packageName: string
  warnings: string[]
}
export type Review = Pick<Inventory, 'entry' | 'lease' | 'roots' | 'packageName'> & {
  files: Unit[]
  args: string[]
  stdin: string
  warnings: string[]
}
export type ReviewedPython = { entry: string; lease: string; count: number; input: RunInput }

const dataPath = (path: string) => /\.(?:csv|tsv|json)$/i.test(path)
function legal(path: string) {
  if (!/\.py$/i.test(path) && !dataPath(path)) return false
  if (/^output\//i.test(path) || /[\p{Cf}\p{Cs}]/u.test(path)) return false
  try {
    return relativeName(path) === path
  } catch {
    return false
  }
}
function current(workspace: CodeWorkspace, lease: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  workspace.assertCurrent(lease)
  const { opening, running, writing } = workspace.getState()
  if (opening || running || writing) throw Error('请先等待当前项目操作完成。')
}
function ensureOpen(workspace: CodeWorkspace, item: Unit) {
  const tab = workspace.getState().tabs.find((t) => t.path === item.path)
  if (tab ? tab.text !== item.text : item.draft)
    throw Error('「' + item.path + '」的草稿已变化，请重新准备。')
}
async function capture(
  workspace: CodeWorkspace,
  lease: string,
  item: Candidate,
  reason: string,
  signal: AbortSignal,
): Promise<Unit> {
  current(workspace, lease, signal)
  const tab = workspace.getState().tabs.find((t) => t.path === item.path)
  if (!tab && item.size > FILE_BYTES) throw Error(item.path + ' 超过 2 MiB。')
  const source = tab ?? (await workspace.read(item.path, lease))
  current(workspace, lease, signal)
  if (source.path !== item.path || !legal(item.path)) throw Error('文件位置已变化，请重新选择。')
  const { text } = source
  if (/\p{Cs}/u.test(text)) throw Error('文件文字编码不完整，请先核对。')
  const unit = {
    ...item,
    text,
    size: validateText(text),
    reason,
    opened: !!tab,
    draft: !!tab && (!tab.base || tab.base.text !== text),
  }
  ensureOpen(workspace, unit)
  return unit
}

export async function discover(
  workspace: CodeWorkspace,
  active: BufferTab | string,
  signal: AbortSignal,
): Promise<Inventory> {
  const lease = workspace.project?.lease
  const entry = typeof active === 'string' ? active : active.path
  if (!lease || !legal(entry) || !/\.py$/i.test(entry))
    throw Error('请打开项目内的 Python 脚本作为入口。output 目录保留给本次输出。')
  if (/(?:^|\/)__init__\.py$/i.test(entry))
    throw Error('请选择要运行的脚本或 __main__.py，包内的 __init__.py 会列在依赖中。')
  current(workspace, lease, signal)
  await workspace.refresh()
  current(workspace, lease, signal)
  const { tabs, files, truncated } = workspace.getState()
  if (typeof active !== 'string' && workspace.active !== active)
    throw Error('入口已变化，请重新打开运行项目。')
  const candidates = new Map<string, Candidate>()
  function offer(path: string, size: number) {
    if (legal(path)) candidates.set(path, { path, size, data: dataPath(path) })
  }
  for (const file of files) offer(file.path, file.size)
  for (const tab of tabs) offer(tab.path, tab.base?.size ?? 0)
  const names = new Set([...candidates.values()].filter((f) => !f.data).map((f) => f.path))
  if (!names.has(entry)) throw Error('当前项目中找不到这份入口脚本。请核对文件名和大小写。')
  const layout = importLayout(entry, names)
  const required = new Set([entry, ...layout.initializers])
  const queue = new Map(Array.from(required, (path) => [path, path === entry ? '入口' : '入口包初始化']))
  const warnings = new Set<string>()
  const suggested = new Map<string, Unit>()
  if (truncated) warnings.add('项目列表未完整载入，只能选择当前可见文件。')
  let characters = 0
  let inspected = 0
  // Map iteration follows newly discovered imports without following a cycle twice.
  for (const [path, reason] of queue) {
    const candidate = candidates.get(path)
    if (!candidate || candidate.data) throw Error('缺少本地模块 ' + path)
    if (++inspected > moduleLimit) {
      if (required.has(path)) throw Error('入口包超过 24 个文件，请改用较小的入口。')
      warnings.add('入口和依赖超过 24 个，本次只检查前 24 个。请核对后调整。')
      break
    }
    let file: Unit
    try {
      file = await capture(workspace, lease, candidate, reason, signal)
      if (characters + file.text.length > sourceLimit) throw Error('入口与依赖合计最多 160,000 字符。')
    } catch (error) {
      current(workspace, lease, signal)
      if (required.has(path)) throw error
      warnings.add(path + ' 未能加入，可能过大或已变更。')
      continue
    }
    characters += file.text.length
    suggested.set(path, file)
    const imports = importsOf(file.text)
    if (path === entry && !layout.packageName && imports.dependencies.some((d) => d.spec.startsWith('.')))
      warnings.add(
        '入口使用了相对导入，请确认它在带 __init__.py 的包内。普通脚本可以直接 import 同目录模块。',
      )
    if (imports.dynamic) warnings.add('存在动态导入，请手动勾选需要的模块。')
    if (imports.incomplete) warnings.add('有语句无法完整解析，请核对模块列表及语法。')
    for (const dependency of imports.dependencies) {
      const local = layout.local(dependency, path)
      if (local.warning && warnings.size < 12) warnings.add(path + ' · ' + local.warning)
      for (const ref of local.paths) {
        if (!queue.has(ref)) queue.set(ref, '由 ' + path + ' 引用')
      }
    }
  }
  current(workspace, lease, signal)
  for (const file of suggested.values()) ensureOpen(workspace, file)
  return {
    lease,
    entry,
    candidates,
    required,
    suggested,
    warnings: [...warnings],
    packageName: layout.packageName,
    roots: layout.roots,
  }
}

export async function prepare(
  workspace: CodeWorkspace,
  inventory: Inventory,
  selection: ReadonlySet<string>,
  stdin: string,
  argumentsText: string,
  signal: AbortSignal,
): Promise<Review> {
  const { lease, entry, candidates, suggested, roots, packageName, required } = inventory
  current(workspace, lease, signal)
  if ([...required].some((path) => !selection.has(path))) throw Error('请保留入口和入口包的初始化文件。')
  const paths = [...selection].map((path) => candidates.get(path))
  if (paths.some((file) => !file)) throw Error('请选择当前项目列出的文件。')
  const data = paths.filter((file) => file?.data).length
  if (data > dataLimit || paths.length - data > moduleLimit)
    throw Error('一次最多运行 24 个 Python 文件和 8 个数据文件。')
  const args = argumentsText.split(/\r?\n/).filter((x) => x.length)
  if (
    stdin.length > 32000 ||
    argumentsText.length > 8000 ||
    args.length > 100 ||
    /[\0\p{Cs}]/u.test(stdin + argumentsText)
  )
    throw Error('输入太长或包含无效字符，请精简输入。')
  let chars = 0,
    bytes = 0
  const files: Unit[] = []
  const used = new Set<string>()
  for (const path of selection) {
    const item = candidates.get(path)!
    if (!legal(path) || dataPath(path) !== item.data) throw Error('文件类型或范围已变化。')
    const key = path.normalize('NFC').toLowerCase()
    if ([...used].some((p) => p === key || p.startsWith(key + '/') || key.startsWith(p + '/')))
      throw Error('文件名或目录冲突，请核对 ' + path)
    used.add(key)
    const source =
      suggested.get(path) ??
      (await capture(workspace, lease, item, item.data ? '手动选择的数据' : '手动选择的模块', signal))
    if (source.data) {
      bytes += source.size
      if (bytes > BATCH_BYTES) throw Error('所选数据合计超过 6 MiB，请减少文件。')
    } else {
      chars += source.text.length
      if (chars > sourceLimit) throw Error('Python 代码合计最多 160,000 字符，请减少模块。')
    }
    files.push(source)
  }
  current(workspace, lease, signal)
  for (const file of files) ensureOpen(workspace, file)
  const warnings = [...inventory.warnings]
  if ([...suggested.keys()].some((path) => !selection.has(path)))
    warnings.unshift('你移除了建议的模块，相关导入可能失败。')
  if (files.some((f) => !f.data && !suggested.has(f.path)))
    warnings.push('手选模块的额外依赖也需手动选择。')
  return { entry, lease, roots, packageName, files, args, stdin, warnings }
}

export function confirmProject(workspace: CodeWorkspace, review: Review): ReviewedPython {
  const { entry, lease, files, roots, packageName, args, stdin } = review
  current(workspace, lease)
  for (const file of files) ensureOpen(workspace, file)
  // No host calls, paths to a workspace folder or unselected data follow the
  // approval. The fixed launcher receives only these reviewed in-memory values.
  const snapshot = JSON.stringify({
    entry,
    packageName,
    roots,
    args,
    files: files.map(({ path, text }) => ({ path, text })),
  })
  return {
    entry,
    lease,
    count: files.length,
    input: {
      source: launcher,
      filename: '灵元项目启动器.py',
      params: { project_snapshot: snapshot },
      datasets: [],
      stdin,
    },
  }
}

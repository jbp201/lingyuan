import { lstat, readdir, realpath, statfs } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { WorktreeIntent } from '../../../src/code/worktrees/contracts'
import { protectedGitName } from '../../../src/code/files'
import { digest, inside, selectRoot, verifyRoot, type Root } from '../disk'
import { ensureState, gitState } from '../git-index'
import { gitSummary, validOid } from '../git'
import { repository, type Repository } from '../git-policy'
import { branchName, localTarget } from '../repository/write'
import { checkPool, linked } from './layout'

export const drift = () => Error('原仓库、起点或目标文件夹发生变化。请刷新并重新核对。')
export const reserved = () =>
  Error('请在当前项目之外选择一个空文件夹，且不能是链接、共享目录或 Git 管理目录。')
export function request(value: WorktreeIntent) {
  if (!value) throw Error('请选择起点分支和新分支名。')
  return { branch: branchName(value.branch), base: branchName(value.base) }
}
export async function empty(source: Root, target: Root) {
  await verifyRoot(source)
  await verifyRoot(target)
  if (
    inside(source, target.base) ||
    inside(target, source.base) ||
    target.project.name.length > 240 ||
    /[\p{Cc}\p{Cf}\p{Cs}]/u.test(source.base + target.base) ||
    target.base.split(/[/\\]/).some((v) => v.toLowerCase() === '.git') ||
    (await readdir(target.base)).length
  )
    throw reserved()
}
export async function destination(source: Root, choice: string, owner: string) {
  const raw = await lstat(choice)
  if (
    !raw.isDirectory() ||
    raw.isSymbolicLink() ||
    resolve(choice).toLowerCase() !== (await realpath(choice)).toLowerCase()
  )
    throw reserved()
  const target = await selectRoot(choice, owner)
  await empty(source, target)
  return target
}
async function paths(repo: Repository, start: string) {
  const raw = await repo.run(['ls-tree', '-r', '--long', '--full-tree', '-z', start], {
    limit: 12 * 1024 * 1024,
  })
  const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw).split('\0')
  if (decoded.pop() !== '') throw drift()
  const seen = new Set<string>()
  let bytes = 0
  const files = decoded.map((entry) => {
    const match = /^100(?:644|755) blob ([a-f0-9]{40}(?:[a-f0-9]{24})?) +([0-9]+)\t(.+)$/u.exec(entry)
    if (!match) throw Error('此提交含链接、子模块或无法核对的路径。请在原有 Git 工具中创建工作树。')
    bytes += Number(match[2])
    if (!Number.isSafeInteger(bytes)) throw drift()
    const name = match[3]
    const lower = name.normalize('NFC').toLowerCase()
    if (
      seen.has(lower) ||
      name.length > 1024 ||
      name
        .split('/')
        .some(
          (p) =>
            !p || p.length > 240 || protectedGitName(p) || /[ .]$|[\p{Cc}\p{Cf}\p{Cs}\\:*?"<>|]/u.test(p),
        )
    )
      throw Error('此提交含私密文件名、同名路径或不支持的名称，不能直接检出。请先在原 Git 工具中核对。')
    seen.add(lower)
    return name
  })
  return { files, bytes }
}
export async function checkAttributes(repo: Repository, start: string, files: string[]) {
  // Resolve attributes from the pinned tree, never from the active editor
  // buffer. No filter command is run, either for discovery or checkout.
  for (let offset = 0; offset < files.length; offset += 1400) {
    const batch = files.slice(offset, offset + 1400)
    const options = { input: batch.join('\0') + '\0', limit: 12 * 1024 * 1024 }
    const attrs = ['filter', 'working-tree-encoding', 'ident', 'text', 'eol']
    const args = ['check-attr', '--source=' + start, '-z', '--stdin', ...attrs]
    const plain = await repo.run(args, options)
    const active = await repo.run(args, { ...options, effective: true })
    if (!plain.equals(active)) throw Error('本机与提交中的属性规则不同，请在原 Git 工具中处理。')
    const values = plain.toString('utf8').split('\0')
    if (values.pop() !== '' || values.length !== batch.length * attrs.length * 3) throw drift()
    for (let i = 0; i < values.length; i += 3) {
      const index = i / 3
      if (
        batch[Math.floor(index / attrs.length)] !== values[i] ||
        attrs[index % attrs.length] !== values[i + 1]
      )
        throw drift()
      if (index % attrs.length < 3 && !['unspecified', 'unset'].includes(values[i + 2]))
        throw Error('该提交需要外部过滤器、LFS 或特殊编码转换。请在原有 Git 工具中创建。')
    }
  }
}
export async function startPoint(repo: Repository, intent: WorktreeIntent) {
  await localTarget(repo, intent.branch, true)
  const start = repo.branch === intent.base ? repo.head : await localTarget(repo, intent.base, false)
  if (!start || !validOid(start)) throw drift()
  return start
}
export async function snapshot(source: Root, target: Root, intent: WorktreeIntent) {
  if (linked(source)) throw Error('请从原仓库创建工作树。')
  await empty(source, target)
  const repo = await repository(source, 'checkout')
  if (!repo.head || !repo.ref) throw Error('请先在一个本地分支完成首次提交。')
  if (inside(target, repo.reader.binary)) throw reserved()
  const before = await gitState(repo)
  const start = await startPoint(repo, intent)
  const poolNode = await checkPool(source, intent.branch, target)
  if (
    (
      await repo.run(['config', '--includes', '--get-all', 'core.hooksPath', '!^/dev/null$'], {
        effective: true,
        optional: true,
        presenceOnly: true,
      })
    ).length
  )
    throw Error('此仓库配置了自定义钩子路径，请用原有 Git 工具创建工作树。')
  const tree = await repo.line(['rev-parse', '--verify', start + '^{tree}'])
  if (!validOid(tree)) throw drift()
  const { files, bytes } = await paths(repo, start)
  const room = await statfs(target.base, { bigint: true })
  if (room.bavail * room.bsize < BigInt(bytes)) throw Error('目标磁盘空间不足，请重新选择位置。')
  await checkAttributes(repo, start, files)
  const status = await gitSummary(source, repo.reader)
  const localChanges = !!(status.files.length || status.skipped || status.truncated)
  ensureState(before, await gitState(repo, true))
  if ((await startPoint(repo, intent)) !== start) throw drift()
  await empty(source, target)
  const proof = digest(
    JSON.stringify([
      source.project.id,
      target.project.id,
      before,
      start,
      tree,
      poolNode,
      repo.reader.binary,
      repo.reader.flags,
      localChanges,
    ]),
  )
  return { repo, start, tree, files, bytes, localChanges, proof, before, poolNode }
}

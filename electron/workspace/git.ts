import { execFile } from 'node:child_process'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type {
  GitFile,
  GitFileHistory,
  GitLayer,
  GitPatch,
  GitSummary,
  SourceFile,
} from '../../src/code/contracts'
import { decodeFile, FILE_BYTES, relativeName } from '../../src/code/files'
import { fileDiff } from '../../src/code/patch'
import { childEnvironment, executable } from './commands'
import { readDisk, verifyRoot, type Root } from './disk'

const run = promisify(execFile)
// Git for Windows recognizes the portable spelling, not Node's device namespace.
const devNull = '/dev/null'

// Read-only queries never invoke a shell, refresh the index or use the
// caller's authenticated session. Approved index writes are isolated in
// git-review.ts, which also checks the user's effective Git policies.
export async function gitReader(root: Root) {
  const meta = await lstat(join(root.base, '.git')).catch(() => null)
  if (!meta || meta.isSymbolicLink() || !(meta.isDirectory() || meta.isFile())) {
    throw new Error('请打开含 .git 的项目根目录。普通文件仍可编辑和撤销。')
  }
  const git = await executable('git', root)
  const base = [
    '--no-pager',
    '--no-optional-locks',
    '--literal-pathspecs',
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.untrackedCache=false',
    // Porcelain diff can refresh stat-only changes even with optional locks
    // disabled. A preview must leave every byte of the user's index intact.
    '-c',
    'diff.autoRefreshIndex=false',
    '-c',
    'core.hooksPath=' + devNull,
    '-c',
    'maintenance.auto=false',
    '-c',
    'gc.auto=0',
    '-c',
    'core.quotepath=false',
  ]
  const env = {
    ...childEnvironment(root),
    GIT_WORK_TREE: root.base,
    GIT_ALLOW_PROTOCOL: '',
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull,
  }
  async function bytes(args: string[], optional = false) {
    await verifyRoot(root)
    try {
      const result = await run(git, [...base, ...args], {
        cwd: root.base,
        env,
        windowsHide: true,
        shell: false,
        maxBuffer: FILE_BYTES,
        encoding: 'buffer',
        timeout: 15000,
      })
      await verifyRoot(root)
      return result.stdout
    } catch (error) {
      const code = (error as { code?: number | string }).code
      if (optional && code === 1) return Buffer.alloc(0)
      if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        throw new Error('差异或变更列表超过 2 MiB，请缩小检查范围。')
      throw new Error('无法只读访问当前 Git 仓库。请确认工作区有效、属于当前用户且本机 Git 可用。')
    }
  }
  async function execute(args: string[], optional = false) {
    return (await bytes(args, optional)).toString('utf8')
  }
  // Git can invoke a custom clean/process filter even while merely comparing files.
  // Ignore system and global configuration and neutralize local filter commands as well.
  const names = await execute(
    [
      'config',
      '--local',
      '--includes',
      '--null',
      '--name-only',
      '--get-regexp',
      '^filter\\..*\\.(clean|smudge|process)$',
    ],
    true,
  )
  const filters = new Set(
    names
      .split('\0')
      .filter(Boolean)
      .map((name) => name.slice(0, name.lastIndexOf('.'))),
  )
  for (const filter of filters) {
    if (!/^filter\.[\w.-]{1,100}$/i.test(filter) || filters.size > 32)
      throw new Error('此仓库配置了无法安全停用的自定义过滤器。')
    for (const entry of ['clean=', 'smudge=', 'process=', 'required=false'])
      base.push('-c', filter + '.' + entry)
  }
  return Object.assign(execute, { bytes, binary: git, flags: base, env })
}

export async function gitSummary(root: Root, existing?: ReadGit): Promise<GitSummary> {
  const read = existing ?? (await gitReader(root))
  const raw = await read([
    'status',
    '--porcelain=v2',
    '--branch',
    '--no-renames',
    '--ignore-submodules=all',
    '--untracked-files=all',
    '-z',
  ])
  const files: GitFile[] = []
  let branch = '',
    commit = '',
    ahead = 0,
    behind = 0,
    skipped = 0,
    truncated = false
  for (const row of raw.split('\0')) {
    if (!row) continue
    if (row.startsWith('# branch.head ')) branch = row.slice(14)
    else if (row.startsWith('# branch.oid ')) commit = row.slice(13, 21)
    else if (row.startsWith('# branch.ab ')) {
      const pair = row.match(/\+(\d+) -(\d+)/)
      if (pair) {
        ahead = Number(pair[1])
        behind = Number(pair[2])
      }
    } else if (!row.startsWith('#')) {
      const tracked = /^1 (..) (?:\S+ ){6}(.+)$/s.exec(row)
      const conflict = /^u (..) (?:\S+ ){8}(.+)$/s.exec(row)
      const hit = tracked ?? conflict
      const name = hit?.[2] ?? (row.startsWith('? ') ? row.slice(2) : '')
      try {
        const path = relativeName(name)
        if (files.length === 1200) {
          truncated = true
          break
        }
        files.push({ path, index: hit?.[1][0] ?? '.', work: hit?.[1][1] ?? '?' })
      } catch {
        skipped++
      }
    }
  }
  if (branch === '(detached)') branch = '游离 · ' + commit
  return { branch: branch || '当前分支', ahead, behind, skipped, truncated, files }
}

export async function gitPatch(root: Root, input: string, layer: GitLayer): Promise<GitPatch> {
  const path = relativeName(input)
  if (!['working', 'staged', 'untracked'].includes(layer)) throw new Error('请选择工作区或暂存区。')
  const disk = await readDisk(root, path)
  if (layer === 'untracked') {
    if (!disk) throw new Error('文件已移除，请刷新 Git 状态。')
    return {
      path,
      layer,
      deleted: false,
      patch: fileDiff({ path, before: null, previous: null, text: disk.document.text }),
    }
  }
  const read = await gitReader(root)
  const patch = await read([
    'diff',
    ...(layer === 'staged' ? ['--cached'] : []),
    '--no-color',
    '--no-renames',
    '--no-ext-diff',
    '--no-textconv',
    '--ignore-submodules=all',
    '--unified=3',
    '--',
    path,
  ])
  return { path, layer, patch, deleted: !disk }
}

export const validOid = (value: string) => /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(value)
const historyLimit = 100
type ReadGit = Awaited<ReturnType<typeof gitReader>>

// Query the exact path in a tree, then read the regular blob by object ID.
// Never pass a user-supplied revision expression to Git, and never materialize
// historical files, follow a historical symlink or invoke a checkout filter.
async function regularBlob(read: ReadGit, commit: string, path: string) {
  if (!validOid(commit)) throw new Error('Git 版本标识无效。')
  const entry = await read(['ls-tree', '--full-tree', '-z', commit, '--', path])
  if (!entry) return null
  const hit = /^100(?:644|755) blob ([0-9a-f]+)\t([^\0]+)\0$/.exec(entry)
  if (!hit || hit[2] !== path || !validOid(hit[1]))
    throw new Error('此版本不是同一路径的普通文件，无法读取链接、目录或子模块。')
  return hit[1]
}

export async function gitFileHistory(root: Root, input: string) {
  const path = relativeName(input)
  const current = await readDisk(root, path)
  const read = await gitReader(root)
  const head = (await read(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], true)).trim()
  const versions: GitFileHistory['versions'] = []
  const commits: string[] = []
  if (!head) return { path, versions, commits, truncated: false }
  if (!validOid(head)) throw new Error('无法确定本地 Git 版本。')
  if (!current && !(await regularBlob(read, head, path)))
    throw new Error('当前目录和本地 HEAD 中都没有此文件。')
  const raw = await read([
    'log',
    '--no-decorate',
    '--no-notes',
    '--no-show-signature',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--ignore-submodules=all',
    '--diff-filter=AM',
    '--encoding=UTF-8',
    '--max-count=' + (historyLimit + 1),
    '--format=%H%x00%ct%x00%s',
    '-z',
    head,
    '--',
    path,
  ])
  const fields = raw.split('\0')
  if (fields.at(-1) === '') fields.pop()
  if (fields.length % 3) throw new Error('本地 Git 记录格式不可用。')
  for (let i = 0; i < fields.length && versions.length < historyLimit; i += 3) {
    const commit = fields[i]
    const at = Number(fields[i + 1]) * 1000
    if (!validOid(commit) || !Number.isSafeInteger(at) || !Number.isFinite(new Date(at).valueOf()))
      throw new Error('本地 Git 记录格式不可用。')
    const title = fields[i + 2]
      .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
      .trim()
      .slice(0, 180)
    versions.push({ short: commit.slice(0, 10), at, title: title || '未命名提交' })
    commits.push(commit)
  }
  return { path, versions, commits, truncated: fields.length > historyLimit * 3 }
}

export async function gitFileSnapshot(root: Root, input: string, commit: string): Promise<SourceFile> {
  const path = relativeName(input)
  await readDisk(root, path)
  const read = await gitReader(root)
  const blob = await regularBlob(read, commit, path)
  if (!blob) throw new Error('该版本中没有这个文件。')
  const size = Number((await read(['cat-file', '-s', blob])).trim())
  if (!Number.isSafeInteger(size) || size < 0 || size > FILE_BYTES)
    throw new Error('历史文件超过 2 MiB，无法在工作台中恢复。')
  const bytes = await read.bytes(['cat-file', 'blob', blob])
  if (bytes.length !== size) throw new Error('历史内容不完整，请重新读取。')
  const { text } = decodeFile(bytes)
  if (text.startsWith('version https://git-lfs.github.com/spec/v1\n'))
    throw new Error('这个版本只有 Git LFS 指针，未下载外部文件。')
  return { path, text }
}

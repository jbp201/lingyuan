import { execFile } from 'node:child_process'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { GitFile, GitLayer, GitPatch, GitSummary } from '../../src/code/contracts'
import { relativeName } from '../../src/code/files'
import { fileDiff } from '../../src/code/patch'
import { childEnvironment, executable } from './commands'
import { readDisk, verifyRoot, type Root } from './disk'

const run = promisify(execFile)
// Git for Windows recognizes the portable spelling, not Node's device namespace.
const devNull = '/dev/null'

// This path never invokes a shell, touches the index, or uses the caller's authenticated Git session.
async function reader(root: Root) {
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
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull,
  }
  async function execute(args: string[], optional = false) {
    await verifyRoot(root)
    try {
      const result = await run(git, [...base, ...args], {
        cwd: root.base,
        env,
        windowsHide: true,
        shell: false,
        maxBuffer: 2 * 1024 * 1024,
        encoding: 'utf8',
        timeout: 15000,
      })
      await verifyRoot(root)
      return result.stdout
    } catch (error) {
      const code = (error as { code?: number | string }).code
      if (optional && code === 1) return ''
      if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        throw new Error('差异或变更列表超过 2 MiB，请缩小检查范围。')
      throw new Error('无法只读访问当前 Git 仓库。请确认工作区有效、属于当前用户且本机 Git 可用。')
    }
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
  return execute
}

export async function gitSummary(root: Root): Promise<GitSummary> {
  const read = await reader(root)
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
  const read = await reader(root)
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

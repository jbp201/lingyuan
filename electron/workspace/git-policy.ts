import { spawn } from 'node:child_process'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { childEnvironment } from './commands'
import { inside, type Root } from './disk'
import {
  boundEnvironment,
  checkPool,
  commonDirectory,
  commonRoot,
  linked,
  privateDirectory,
  verifyGitRoot,
} from './worktrees/layout'
import { gitReader, validOid } from './git'
import type { GitIdentity, GitIntent } from '../../src/code/contracts'

export const noOid = (oid: string) => /^0+$/.test(oid)
export const changed = () => new Error('分支、暂存区或所选文件已变化。请刷新 Git 状态并重新审阅。')
const unsupported = () =>
  new Error('此仓库的 Git 元数据不在项目内的普通目录中。请使用原有 Git 工具处理，仍可只读查看变更。')
export const metadata = (root: Root) => join(root.base, '.git')
export async function stat(path: string) {
  try {
    return await lstat(path, { bigint: true })
  } catch (reason) {
    if ((reason as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw reason
  }
}

// Walk only under the explicitly granted owner of each metadata directory.
async function safeDirectory(root: Root, path: string) {
  if (!inside(root, path)) throw unsupported()
  let current = root.base
  const rel = relative(root.base, path)
  if (!rel) return true
  for (const segment of rel.split(sep)) {
    current = join(current, segment)
    const info = await stat(current)
    if (!info) return false
    if (!info.isDirectory() || info.isSymbolicLink() || !inside(root, await realpath(current)))
      throw unsupported()
  }
  return true
}

async function ordinary(path: string) {
  const info = await stat(path)
  if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n)) throw unsupported()
}

export async function verifyLayout(tree: Root) {
  await verifyGitRoot(tree)
  const root = commonRoot(tree)
  const base = metadata(root)
  const admin = privateDirectory(tree)
  if (
    !(await safeDirectory(root, base)) ||
    !(await safeDirectory(root, join(base, 'objects'))) ||
    !(await safeDirectory(root, join(base, 'refs'))) ||
    (await stat(join(base, 'commondir')))
  )
    throw unsupported()
  for (const name of ['config', 'config.worktree', 'packed-refs', 'shallow'])
    await ordinary(join(base, name))
  for (const name of ['HEAD', 'index', 'config.worktree']) await ordinary(join(admin, name))
  await safeDirectory(root, join(admin, 'logs'))
  for (const name of ['logs', 'objects/info', 'objects/pack', 'refs/heads'])
    await safeDirectory(root, join(base, name))
  if (await stat(join(base, 'objects/info/alternates'))) throw unsupported()
  for (const dir of await readdir(join(base, 'objects'), { withFileTypes: true })) {
    if (dir.isSymbolicLink()) throw unsupported()
  }
  for (const marker of [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'REBASE_HEAD',
    'rebase-apply',
    'rebase-merge',
    'sequencer',
    'BISECT_START',
    'SQUASH_MSG',
  ]) {
    if (await stat(join(admin, marker)))
      throw new Error('检测到未完成的合并、变基或其他 Git 操作。请先在原工具中完成或取消。')
  }
  const info = await stat(admin)
  if (!info) throw unsupported()
  return info.dev + ':' + info.ino
}

export type GitInvocation = {
  /** Revalidate local authorization after asynchronous root checks. */
  beforeSpawn?: () => void
  input?: string | Buffer
  /** For configuration policy checks, expose only a match, never the value. */
  presenceOnly?: boolean
  optional?: boolean
  index?: string
  identity?: GitIdentity
  limit?: number
  effective?: boolean
}

type Reader = Awaited<ReturnType<typeof gitReader>>

function hasTemporaryPolicy() {
  // Ignore unrelated launcher settings. Inspect policy key names only and
  // never read or forward GIT_CONFIG_VALUE_* or opaque parameter contents.
  if (Object.hasOwn(process.env, 'GIT_CONFIG_PARAMETERS') || Object.hasOwn(process.env, 'GIT_CONFIG'))
    return true
  const count = Number(process.env.GIT_CONFIG_COUNT ?? 0)
  if (!Number.isSafeInteger(count) || count < 0 || count > 1024) return true
  const policy =
    /^(?:commit\.gpgsign$|gpg\.|user\.signingkey$|hook\.|include(?:if)?\.|filter\.|extensions\.|i18n\.commitencoding$|core\.(?:hookspath|worktree|autocrlf|eol|safecrlf|attributesfile|filemode|sparsecheckout|splitindex)$)/i
  for (let i = 0; i < count; i++) {
    const key = process.env['GIT_CONFIG_KEY_' + i]
    if (!key || policy.test(key)) return true
  }
  return false
}

/** All verbs and switches here come from the desktop service. Neither the
 * renderer nor a project tool can supply a command or environment. */
async function execute(root: Root, reader: Reader, args: string[], options: GitInvocation = {}) {
  await verifyGitRoot(root)
  // Consult effective configuration solely for policy and identity. Commands
  // that can write use the isolated environment shared with the Git viewer.
  const effective = !!options.effective
  if (options.presenceOnly && args[0] !== 'config') throw unsupported()
  if (effective && args[0] !== 'config' && args[0] !== 'check-attr') throw unsupported()
  const flags = effective
    ? ['--no-pager', '--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false']
    : reader.flags
  const env: NodeJS.ProcessEnv = effective
    ? {
        ...childEnvironment(root),
        ...boundEnvironment(root),
        GIT_WORK_TREE: root.base,
        GIT_ALLOW_PROTOCOL: '',
        GIT_NO_LAZY_FETCH: '1',
        GIT_NO_REPLACE_OBJECTS: '1',
      }
    : { ...reader.env }
  if (effective) {
    // Respect custom policy locations only for these read-only probes. Never
    // copy arbitrary injected config entries (they may include authentication).
    if (hasTemporaryPolicy())
      throw new Error('当前环境注入了临时 Git 配置，无法可靠核对项目策略。请使用原有 Git 工具。')
    for (const key of [
      'XDG_CONFIG_HOME',
      'GIT_CONFIG_GLOBAL',
      'GIT_CONFIG_SYSTEM',
      'GIT_CONFIG_NOSYSTEM',
    ]) {
      if (process.env[key] !== undefined) env[key] = process.env[key]
    }
  }
  if (options.index) env.GIT_INDEX_FILE = options.index
  if (options.identity) {
    env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = options.identity.name
    env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = options.identity.email
  }
  const result = await new Promise<Buffer>((resolve, reject) => {
    options.beforeSpawn?.()
    const child = spawn(reader.binary, [...flags, ...args], {
      cwd: root.base,
      env,
      windowsHide: true,
      shell: false,
      stdio: ['pipe', options.presenceOnly ? 'ignore' : 'pipe', 'pipe'],
    })
    const chunks: Buffer[] = []
    let size = 0,
      failure: Error | undefined
    const stop = (reason: Error) => {
      if (failure) return
      failure = reason
      child.kill('SIGKILL')
    }
    const timer = setTimeout(
      () => stop(new Error('本地 Git 操作超时。请刷新状态，核对暂存区和提交记录。')),
      20_000,
    )
    child.on('error', () => stop(new Error('无法启动本机 Git，请确认安装后重试。')))
    child.stdout?.on('data', (chunk: Buffer) => {
      if (failure) return
      size += chunk.length
      if (size > (options.limit ?? 2 * 1024 * 1024)) stop(new Error('Git 输出超过审阅容量，请分批操作。'))
      else chunks.push(chunk)
    })
    // Do not echo paths, local configuration or arbitrary Git output into UI.
    child.stderr?.resume()
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') stop(new Error('无法向本机 Git 传递审阅内容。'))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (failure) {
        reject(failure)
        return
      }
      if (code === 0) resolve(options.presenceOnly ? Buffer.from([1]) : Buffer.concat(chunks))
      else if (code === 1 && options.optional) resolve(Buffer.alloc(0))
      else reject(new Error('Git 未能完成本地操作，请核对仓库、行尾设置和文件权限后刷新。'))
    })
    if (options.input === undefined) child.stdin?.end()
    else child.stdin?.end(options.input)
  })
  await verifyGitRoot(root)
  return result
}

const commitHooks = [
  'pre-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'reference-transaction',
]
type GitOperation = GitIntent['kind'] | 'branch' | 'checkout' | 'remote' | 'push' | 'advance' | 'populate'
async function verifyHooks(root: Root, custom: string | undefined, kind: GitOperation, events: string[]) {
  const watched =
    kind === 'commit'
      ? [...commitHooks, 'post-index-change']
      : kind === 'push'
        ? ['reference-transaction', 'pre-push']
        : kind === 'advance'
          ? ['post-index-change', 'reference-transaction', 'post-merge']
          : kind === 'remote'
            ? ['reference-transaction']
            : kind === 'branch'
              ? ['reference-transaction']
              : kind === 'checkout' || kind === 'populate'
                ? ['post-index-change', 'reference-transaction', 'post-checkout']
                : ['post-index-change']
  if (events.some((event) => watched.includes(event.toLowerCase())))
    throw new Error('Git 配置了相关钩子。为保留项目检查，请用原有 Git 工具执行。')
  if (custom === '/dev/null') return
  if (linked(root) && custom !== undefined)
    throw Error('此工作树使用自定义钩子目录，请在原 Git 工具中操作。')
  const owner = commonRoot(root)
  if (custom !== undefined && (!custom || custom.startsWith('~') || custom.includes('%(')))
    throw new Error('Git 使用动态钩子目录，灵元无法核对相关钩子。请用原有 Git 工具完成操作。')
  const dir = custom
    ? isAbsolute(custom)
      ? custom
      : resolve(root.base, custom)
    : join(metadata(owner), 'hooks')
  if (!inside(owner, dir))
    throw new Error(
      '仓库使用项目外的 Git 钩子目录。灵元不会读取、执行或跳过这些钩子，请使用原有 Git 工具。',
    )
  if (!(await safeDirectory(owner, dir))) return
  for (const hook of watched) {
    if (await stat(join(dir, hook)))
      throw new Error('检测到 ' + hook + ' 钩子。灵元不会自动执行或跳过它，请用原有 Git 工具完成操作。')
  }
}

const disabled = (value: string | undefined) => value === undefined || /^(?:no|false|off|0)$/i.test(value)
async function scopedConfiguration(root: Root) {
  const shared = commonDirectory(root)
  if (await stat(join(shared, 'config.worktree'))) return true
  const local = privateDirectory(root)
  return local !== shared && !!(await stat(join(local, 'config.worktree')))
}
async function policies(root: Root, reader: Reader, kind: GitOperation) {
  const commit = kind === 'commit'
  const keys =
    '^(core\\.(hookspath|autocrlf|safecrlf|eol|filemode|bare|worktree|splitindex|sparsecheckout)|extensions\\.(worktreeconfig|refstorage)|hook\\..+\\.event' +
    (commit ? '|commit\\.gpgsign|user\\.(name|email)|i18n\\.commitencoding' : '') +
    ')$'
  const raw = await execute(root, reader, ['config', '--includes', '--null', '--get-regexp', keys], {
    effective: true,
    optional: true,
  })
  const values = new Map<string, string>(),
    events: string[] = []
  for (const pair of raw.toString('utf8').split('\0')) {
    if (!pair) continue
    const newline = pair.indexOf('\n')
    const key = (newline < 0 ? pair : pair.slice(0, newline)).toLowerCase()
    const value = newline < 0 ? 'true' : pair.slice(newline + 1)
    if (key.startsWith('hook.')) events.push(value)
    else values.set(key, value)
  }
  const get = (name: string) => values.get(name)
  if (!disabled(get('commit.gpgsign')))
    throw new Error('本机 Git 要求签名提交。请保留签名设置，在支持签名和密钥确认的 Git 工具中完成提交。')
  if (get('i18n.commitencoding') && !/^utf-?8$/i.test(get('i18n.commitencoding')!))
    throw new Error('此仓库使用其他提交编码，请在原有 Git 工具中提交。')
  if (
    !disabled(get('core.bare')) ||
    get('core.worktree') !== undefined ||
    (get('extensions.refstorage') ?? 'files') !== 'files'
  )
    throw unsupported()
  if (!disabled(get('core.splitindex')) || !disabled(get('core.sparsecheckout')))
    throw new Error('当前仓库使用分拆索引或稀疏检出。请在原 Git 工具中操作，避免遗漏文件。')
  // Sparse checkouts in a *different* linked tree can enable this flag on
  // the common repository. It does not redirect a regular main checkout.
  const perTree = get('extensions.worktreeconfig')
  if (!disabled(perTree)) {
    if (!/^(?:true|yes|on|1)$/i.test(perTree!)) throw unsupported()
    if (await scopedConfiguration(root))
      throw new Error('当前工作目录使用独立的 Git 配置。请在原 Git 工具中核对配置后操作。')
  }
  await verifyHooks(root, get('core.hookspath'), kind, events)
  for (const key of ['core.autocrlf', 'core.safecrlf', 'core.eol', 'core.filemode']) {
    const value = get(key)
    if (value === undefined) continue
    if (!/^(?:true|false|yes|no|on|off|0|1|input|lf|crlf|native|warn)$/i.test(value)) throw unsupported()
    reader.flags.push('-c', key + '=' + value)
  }
  return commit ? { name: get('user.name') ?? '', email: get('user.email') ?? '' } : undefined
}

export async function ordinaryRef(root: Root, ref: string) {
  if (
    (!ref.startsWith('refs/heads/') && !ref.startsWith('refs/remotes/')) ||
    ref.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw unsupported()
  for (const name of [ref, 'logs/' + ref, 'logs/HEAD']) {
    const target = join(name === 'logs/HEAD' ? privateDirectory(root) : commonDirectory(root), name)
    await safeDirectory(commonRoot(root), join(target, '..'))
    await ordinary(target)
  }
}

export async function repository(root: Root, kind: GitOperation) {
  if (linked(root) && !['stage', 'unstage', 'commit', 'undoIndex', 'populate'].includes(kind))
    throw Error('工作树固定在任务分支，仅支持查看和本地提交。分支和远程操作请返回原仓库。')
  const location = await verifyLayout(root)
  const reader = await gitReader(root)
  const identity = await policies(root, reader, kind)
  const run = (args: string[], opts?: GitInvocation) => execute(root, reader, args, opts)
  const line = async (args: string[], opts?: GitInvocation) =>
    (await run(args, opts)).toString('utf8').trim()
  const ref = await line(['symbolic-ref', '--quiet', '--no-recurse', 'HEAD'], { optional: true })
  const detached = !ref && (kind === 'branch' || kind === 'checkout')
  if (!detached && (!ref.startsWith('refs/heads/') || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(ref)))
    throw new Error('当前 HEAD 未指向本地分支。请先在原有 Git 工具中切换到有效分支。')
  if (!detached) {
    await run(['check-ref-format', ref])
    if (await line(['symbolic-ref', '--quiet', '--no-recurse', ref], { optional: true }))
      throw unsupported()
    await ordinaryRef(root, ref)
  }
  const head =
    (await line(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { optional: true })) || null
  if (head !== null && !validOid(head)) throw unsupported()
  const branch = detached ? '游离 · ' + head?.slice(0, 8) : ref.slice(11)
  if (kind === 'commit' && linked(root)) await checkPool(root, branch)
  if ((await run(['ls-files', '--unmerged', '-z'], { limit: 1024 * 1024 })).length)
    throw new Error('暂存区中还有未解决的冲突，请先处理。')
  return { root, location, ref, branch, head, run, line, identity, reader }
}
export type Repository = Awaited<ReturnType<typeof repository>>

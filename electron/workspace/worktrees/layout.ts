import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { inside, verifyRoot, type Root } from '../disk'

/** Only a registration written after this client created both ends can
 * populate this map. A .git pointer on its own is never a permission. */
export type LinkProof = {
  admin: string
  commonNode: string
  poolNode: string
  privateNode: string
  linkNode: string
}
export type Binding = { primary: Root; branch: string; proof: LinkProof }
const known = new WeakMap<Root, Binding>()
const denied = new WeakSet<Root>()
export const expired = () =>
  Error('工作树授权或 Git 目录关系已变化。请核对原仓库和任务目录，普通文件仍可编辑。')
export const unknownLink = () =>
  Error('仅能在由灵元创建并同时授权两个目录的工作树中使用 Git。普通文件仍可编辑。')
export const linked = (root: Root) => known.get(root)
export const managed = (root: Root) => known.has(root) || denied.has(root)
export const commonRoot = (root: Root) => linked(root)?.primary ?? root
export const commonDirectory = (root: Root) => join(commonRoot(root).base, '.git')
export const privateDirectory = (root: Root) => {
  const info = linked(root)
  return info ? join(commonDirectory(root), 'worktrees', info.proof.admin) : join(root.base, '.git')
}
export function boundEnvironment(root: Root) {
  return linked(root)
    ? { GIT_DIR: privateDirectory(root), GIT_COMMON_DIR: commonDirectory(root), GIT_WORK_TREE: root.base }
    : {}
}
export function denyLink(root: Root) {
  known.delete(root)
  denied.add(root)
}
const node = (v: { dev: bigint; ino: bigint }) => String(v.dev) + ':' + v.ino
const same = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
export async function realDirectory(dir: string) {
  const entry = await lstat(dir, { bigint: true })
  if (!entry.isDirectory() || entry.isSymbolicLink() || !same(await realpath(dir), dir)) throw expired()
  return node(entry)
}
async function file(path: string) {
  const stat = await lstat(path, { bigint: true })
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1n || stat.size > 8192n || stat.size === 0n)
    throw expired()
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const check = await handle.stat({ bigint: true })
    if (node(check) !== node(stat) || check.size !== stat.size || check.nlink !== 1n) throw expired()
    const data = Buffer.alloc(Number(check.size))
    if ((await handle.read(data, 0, data.length, 0)).bytesRead !== data.length) throw expired()
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
      .decode(data)
      .replace(/\r?\n$/, '')
    if (!text || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(text)) throw expired()
    return { text, node: node(check) }
  } finally {
    await handle.close()
  }
}
function pointer(base: string, text: string) {
  if (/^[/\\]{2}/.test(text) || /^[a-zA-Z]:[^/\\]/.test(text)) throw expired()
  return isAbsolute(text) ? resolve(text) : resolve(base, text)
}
const validId = (name: string) =>
  !/[ .]$|^\.git$|[\p{Cc}\p{Cf}\p{Cs}<>:"/\\|?*]/iu.test(name) && !!name && name.length <= 240
export async function inspectLink(
  primary: Root,
  root: Root,
  branch: string,
  expected?: LinkProof,
): Promise<LinkProof> {
  try {
    await verifyRoot(primary)
    await verifyRoot(root)
    if (inside(primary, root.base) || inside(root, primary.base)) throw expired()
    const common = join(primary.base, '.git')
    const commonNode = await realDirectory(common)
    const pool = join(common, 'worktrees')
    const poolNode = await realDirectory(pool)
    const marker = join(root.base, '.git')
    const link = await file(marker)
    if (!link.text.startsWith('gitdir: ')) throw expired()
    // Resolve the client's authorized names lexically before any FS operation
    // on the alleged admin directory. Never realpath an untrusted destination.
    const hint = pointer(root.base, link.text.slice(8))
    const admin = basename(hint)
    if (
      !validId(admin) ||
      !same(dirname(hint), pool) ||
      (expected &&
        (admin !== expected.admin ||
          expected.linkNode !== link.node ||
          expected.commonNode !== commonNode ||
          expected.poolNode !== poolNode))
    )
      throw expired()
    const privateDir = join(pool, admin)
    const privateNode = await realDirectory(privateDir)
    if (expected && privateNode !== expected.privateNode) throw expired()
    for (const fn of [
      join(common, 'config.worktree'),
      join(privateDir, 'config.worktree'),
      join(common, 'commondir'),
    ]) {
      const extra = await lstat(fn).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw expired()
        return null
      })
      if (extra) throw expired()
    }
    const parents = await file(join(privateDir, 'commondir'))
    const back = await file(join(privateDir, 'gitdir'))
    const head = await file(join(privateDir, 'HEAD'))
    if (
      !same(pointer(privateDir, parents.text), common) ||
      !same(pointer(privateDir, back.text), marker) ||
      head.text !== 'ref: refs/heads/' + branch ||
      same((await file(join(common, 'HEAD'))).text, head.text)
    )
      throw expired()
    return { admin, commonNode, poolNode, privateNode, linkNode: link.node }
  } catch {
    throw expired()
  }
}
export async function bind(root: Root, info: Binding) {
  await inspectLink(info.primary, root, info.branch, info.proof)
  denied.delete(root)
  known.set(root, info)
}
/** Examine registrations inside the already granted .git only. A foreign
 * worktree's gitdir line is text to compare, never a path we open. */
export async function checkPool(root: Root, branch: string, target?: Root) {
  const pool = join(commonDirectory(root), 'worktrees')
  const info = await lstat(pool).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw expired()
    return null
  })
  if (!info) return null
  const stamp = await realDirectory(pool)
  const skip = linked(root)?.proof.admin
  for (const entry of await readdir(pool, { withFileTypes: true })) {
    if (entry.name === skip) continue
    if (!validId(entry.name) || !entry.isDirectory() || entry.isSymbolicLink()) throw expired()
    const admin = join(pool, entry.name)
    await realDirectory(admin)
    const head = await file(join(admin, 'HEAD'))
    if (
      head.text.normalize('NFC').toLowerCase() ===
      ('ref: refs/heads/' + branch).normalize('NFC').toLowerCase()
    )
      throw Error('该分支正被另一个工作树占用，请使用其他分支。')
    if (target) {
      const address = await file(join(admin, 'gitdir'))
      const existing = pointer(admin, address.text)
      const nested = relative(dirname(existing), target.base)
      if (
        same(existing, join(target.base, '.git')) ||
        (!isAbsolute(nested) && nested !== '..' && !nested.startsWith('..' + sep))
      )
        throw Error('目标目录已有 Git 工作树登记，请换一个全新空文件夹。')
    }
  }
  return stamp
}
export async function verifyGitRoot(root: Root) {
  await verifyRoot(root)
  if (denied.has(root)) throw expired()
  const link = linked(root)
  if (link) {
    await inspectLink(link.primary, root, link.branch, link.proof)
    return
  }
  const meta = join(root.base, '.git')
  const entry = await lstat(meta).catch(() => undefined)
  if (entry?.isFile() || entry?.isSymbolicLink()) throw unknownLink()
  if (!entry?.isDirectory()) throw Error('请打开含 .git 的项目根目录。普通文件仍可编辑和撤销。')
  const redirected = await lstat(join(meta, 'commondir')).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw expired()
    return null
  })
  if (redirected) throw unknownLink()
}

/** A passive branch label is not a repository scan. Reuse the checked
 * metadata reader, never resolve a ref from HEAD or invoke Git here. */
export async function repositoryHead(root: Root): Promise<string | null> {
  await verifyRoot(root)
  if (!managed(root)) {
    const entry = await lstat(join(root.base, '.git')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw expired()
      return null
    })
    if (!entry) return null
  }
  await verifyGitRoot(root)
  const common = commonDirectory(root)
  await realDirectory(join(common, 'refs'))
  await realDirectory(join(common, 'objects'))
  const { text } = await file(join(privateDirectory(root), 'HEAD'))
  await verifyGitRoot(root)
  if (/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(text)) return '游离 · ' + text.slice(0, 8)
  const prefix = 'ref: refs/heads/'
  if (!text.startsWith(prefix)) throw expired()
  const name = text.slice(prefix.length)
  if (
    name.length > 1024 ||
    /[\s~^:?*[\]\\]|\.\.|@\{|\.$/u.test(name) ||
    name.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock'))
  )
    throw expired()
  return name
}

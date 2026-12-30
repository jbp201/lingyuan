import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { open, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { digest } from './disk'
import { changed, stat, type Repository } from './git-policy'
import { privateDirectory, verifyGitRoot } from './worktrees/layout'

export interface GitState {
  location: string
  ref: string
  head: string | null
  index: string | null
}

async function readIndex(file: string) {
  const info = await stat(file)
  if (!info) return null
  if (info.isSymbolicLink() || !info.isFile() || info.nlink !== 1n || info.size > 32n * 1024n * 1024n)
    throw new Error('此 Git 索引不是普通文件或超过 32 MiB，请使用原有 Git 工具。')
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const opened = await handle.stat({ bigint: true })
    if (
      opened.ino !== info.ino ||
      opened.dev !== info.dev ||
      opened.nlink !== 1n ||
      opened.size !== info.size
    )
      throw changed()
    const data = Buffer.alloc(Number(info.size))
    let offset = 0
    while (offset < data.length) {
      const part = await handle.read(data, offset, data.length - offset, offset)
      if (!part.bytesRead) throw changed()
      offset += part.bytesRead
    }
    const after = await handle.stat({ bigint: true })
    if (after.size !== info.size || after.mtimeNs !== info.mtimeNs) throw changed()
    return { data, version: digest(data), mode: Number(info.mode & 0o777n) }
  } finally {
    await handle.close()
  }
}

async function sameRoot(repo: Repository) {
  await verifyGitRoot(repo.root)
  const entry = await stat(privateDirectory(repo.root))
  if (
    !entry ||
    !entry.isDirectory() ||
    entry.isSymbolicLink() ||
    entry.dev + ':' + entry.ino !== repo.location
  )
    throw changed()
}

export async function gitState(repo: Repository, live = false): Promise<GitState> {
  await sameRoot(repo)
  const base = privateDirectory(repo.root)
  const ref = live
    ? await repo.line(['symbolic-ref', '--quiet', '--no-recurse', 'HEAD'], { optional: true })
    : repo.ref
  const head = live
    ? (await repo.line(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { optional: true })) || null
    : repo.head
  const stored = await readIndex(join(base, 'index'))
  return { location: repo.location, ref, head, index: stored?.version ?? null }
}

export function ensureState(left: GitState, right: GitState) {
  if (
    left.location !== right.location ||
    left.ref !== right.ref ||
    left.head !== right.head ||
    left.index !== right.index
  )
    throw changed()
}

interface IndexTransaction {
  file: string
  verify: () => Promise<void>
  publish: () => Promise<string>
}

/**
 * Hold Git's ordinary index lock only after confirmation. All transformations
 * use a separate index. Install a fully checked index by atomic rename, or
 * for a commit keep the original index byte-for-byte unchanged.
 */
export async function withLockedIndex<T>(
  repo: Repository,
  expected: GitState,
  action: (transaction: IndexTransaction) => Promise<T>,
): Promise<T> {
  const base = privateDirectory(repo.root)
  const index = join(base, 'index')
  const lock = join(base, 'index.lock')
  const file = join(base, '.ly-write-index-' + randomUUID())
  await sameRoot(repo)
  if (await stat(file)) throw changed()
  const original = await readIndex(index)
  if ((original?.version ?? null) !== expected.index) throw changed()
  const handle = await open(lock, 'wx', original?.mode ?? 0o600).catch(() => {
    throw new Error(
      '无法取得 Git 暂存区锁。请等待其他 Git 操作结束，核对仓库权限后刷新。灵元不会删除已有的锁。',
    )
  })
  let closed = false,
    installed = false,
    temporary = false
  const owned = await handle.stat({ bigint: true })
  const checkLock = async () => {
    await sameRoot(repo)
    const entry = await stat(lock)
    if (
      !entry ||
      entry.ino !== owned.ino ||
      entry.dev !== owned.dev ||
      entry.nlink !== 1n ||
      entry.isSymbolicLink()
    )
      throw changed()
  }
  const verify = async () => {
    await checkLock()
    ensureState(expected, await gitState(repo, true))
  }
  const publish = async () => {
    const prepared = await readIndex(file)
    if (!prepared?.data.length) throw changed()
    await handle.writeFile(prepared.data)
    await handle.sync()
    await handle.close()
    closed = true
    await verify()
    if ((await readIndex(lock))?.version !== prepared.version) throw changed()
    await rename(lock, index)
    installed = true
    return prepared.version
  }
  try {
    await verify()
    if (original) await writeFile(file, original.data, { flag: 'wx', mode: 0o600 })
    temporary = true
    return await action({ file, verify, publish })
  } finally {
    if (!closed) await handle.close().catch(() => undefined)
    // A replaced root or lock belongs to somebody else. Never clean it up.
    if (!installed)
      await checkLock()
        .then(() => unlink(lock))
        .catch(() => undefined)
    if (temporary)
      await sameRoot(repo)
        .then(() => unlink(file))
        .catch(() => undefined)
  }
}

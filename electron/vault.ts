import { safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export interface Secrets {
  read(key: string): Promise<string | null>
  write(key: string, value: string | null): Promise<void>
}

export function createVault(dir: string, onSetup?: (pending: boolean) => void): Secrets {
  const pending = new Map<string, Promise<void>>()
  let ready: Promise<void> | undefined
  // Chromium can use a freshly generated Windows profile key several seconds
  // before flushing Local State. Never acknowledge a credential in that window.
  async function firstWrite() {
    if (process.platform !== 'win32') return
    const file = join(dirname(dir), 'Local State')
    const persisted = async () =>
      (
        await stat(file).catch((e: NodeJS.ErrnoException) => {
          if (e.code !== 'ENOENT') throw e
          return undefined
        })
      )?.size
    if (await persisted()) return
    const timeout = Date.now() + 20000
    onSetup?.(true)
    try {
      while (!(await persisted())) {
        if (Date.now() >= timeout) throw new Error('首次保存未完成，请检查系统资料目录的写入权限。')
        await delay(200)
      }
    } finally {
      onSetup?.(false)
    }
  }
  function fileFor(key: string) {
    if (!key || key.length > 1600) throw new Error('存储名不正确')
    return join(dir, createHash('sha256').update(key).digest('hex') + '.bin')
  }
  async function available() {
    if (
      !(await safeStorage.isAsyncEncryptionAvailable()) ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    ) {
      throw new Error('系统密钥服务不可用，请解锁系统密钥环后再试。')
    }
  }
  return {
    async read(key) {
      await pending.get(key)
      const raw = await readFile(fileFor(key)).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return null
        throw e
      })
      if (!raw) return null
      await available()
      try {
        return (await safeStorage.decryptStringAsync(raw)).result
      } catch {
        throw new Error('无法解锁本机保存的数据。请使用保存它的系统账号。')
      }
    },
    async write(key, value) {
      if (value != null && Buffer.byteLength(value) > 64 * 1024 * 1024)
        throw new Error('本地安全存储内容过大')
      const to = fileFor(key)
      const apply = async () => {
        if (value === null) {
          await rm(to, { force: true })
          return
        }
        await available()
        const data = await safeStorage.encryptStringAsync(value)
        await (ready ??= firstWrite().catch((e) => {
          ready = undefined
          throw e
        }))
        await mkdir(dir, { recursive: true })
        const tmp = to + '.' + randomUUID() + '.tmp'
        try {
          await writeFile(tmp, data, { mode: 0o600, flag: 'wx', flush: true })
          await rename(tmp, to)
        } finally {
          await rm(tmp, { force: true }).catch(() => {})
        }
      }
      const op = (pending.get(key) ?? Promise.resolve()).then(apply, apply)
      pending.set(key, op)
      try {
        await op
      } finally {
        if (pending.get(key) === op) pending.delete(key)
      }
    },
  }
}

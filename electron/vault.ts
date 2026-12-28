import { safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface Secrets {
  read(key: string): Promise<string | null>
  write(key: string, value: string | null): Promise<void>
}

export function createVault(dir: string): Secrets {
  const pending = new Map<string, Promise<void>>()
  function fileFor(key: string) {
    if (!key || key.length > 1600) throw new Error('存储名不正确')
    return join(dir, createHash('sha256').update(key).digest('hex') + '.bin')
  }
  function available() {
    if (
      !safeStorage.isEncryptionAvailable() ||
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
      available()
      try {
        return safeStorage.decryptString(raw)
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
        available()
        const data = safeStorage.encryptString(value)
        await mkdir(dir, { recursive: true })
        const tmp = to + '.' + randomUUID() + '.tmp'
        try {
          await writeFile(tmp, data, { mode: 0o600, flag: 'wx' })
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

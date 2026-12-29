import { basename, dirname, isAbsolute } from 'node:path'
import type { DesktopFolder } from '../../src/code/contracts'
import { selectRoot, verifyRoot, type Root } from './disk'
import type { WorkspaceVault } from './journal'

// A short local label distinguishes same-name folders. Full paths stay in the main process.
export function presentFolder<T extends { name: string; location?: string }>(value: T): T {
  const parent = value.location && basename(dirname(value.location))
  return { ...value, location: parent ? '…/' + parent + '/' + value.name : value.name }
}

/** Bookmarks are local to the desktop vault. A picker is the only way to introduce a path. */
export class DesktopFolders {
  constructor(
    private readonly vault: WorkspaceVault,
    private readonly scope: string,
    private readonly assertActive: () => void,
  ) {}

  private get key() {
    return 'workspace/' + this.scope + '/folders-v1'
  }

  async list(): Promise<DesktopFolder[]> {
    this.assertActive()
    const value = await this.vault.read(this.key)
    this.assertActive()
    if (!value) return []
    let rows: unknown
    try {
      rows = JSON.parse(value)
    } catch {
      throw new Error('最近的文件夹记录无法读取，请重新选择文件夹。')
    }
    if (!Array.isArray(rows)) throw new Error('最近的文件夹记录不可用，请重新选择文件夹。')
    return rows.flatMap((row): DesktopFolder[] => {
      if (
        !row || typeof row.id !== 'string' || !/^[0-9a-f]{64}$/.test(row.id) ||
        typeof row.location !== 'string' || !isAbsolute(row.location) ||
        !Number.isSafeInteger(row.updated)
      ) return []
      return [{ id: row.id, name: basename(row.location), location: row.location, updated: row.updated }]
    })
  }

  async store(root: Root) {
    const { id, name } = root.project
    const next = { id, name, location: root.base, updated: Date.now() }
    const previous = await this.list()
    this.assertActive()
    await this.vault.write(this.key, JSON.stringify([
      next,
      ...previous.filter((row) => row.id !== id && row.location !== root.base),
    ].slice(0, 40)))
    this.assertActive()
  }

  async forget(id: string) {
    const rows = await this.list()
    const next = rows.filter((row) => row.id !== id)
    if (next.length === rows.length) return
    this.assertActive()
    await this.vault.write(this.key, next.length ? JSON.stringify(next) : null)
    this.assertActive()
  }

  async reopen(id: string) {
    const row = (await this.list()).find((item) => item.id === id)
    if (!row) throw new Error('此文件夹尚未授权或已从最近记录移除。请重新选择原文件夹。')
    this.assertActive()
    try {
      const root = await selectRoot(row.location, this.scope)
      if (root.base === row.location && root.project.id === id) {
        await verifyRoot(root)
        this.assertActive()
        return root
      }
    } catch {
      this.assertActive()
    }
    throw new Error('原文件夹已移动、被替换或无法访问。请重新选择并核对目录。')
  }
}

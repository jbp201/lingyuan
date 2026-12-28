import { randomUUID } from 'node:crypto'
import type { BackupView, ChangePlan, Checkpoint, WriteResult } from '../../src/code/contracts'
import { conflict, decodeFile, relativeName, selectChanges, sourceBytes } from '../../src/code/files'
import { digest, readDisk, replaceDisk, type Root } from './disk'

export type WorkspaceVault = {
  read(key: string): Promise<string | null>
  write(key: string, value: string | null): Promise<void>
}
type Backup = { path: string; mode: number; data: string | null; written: string; after?: string }
type RecordEntry = { info: Checkpoint; copies: Backup[]; pending?: boolean }
type Mutation = { path: string; mode: number; from: Uint8Array | null; to: Uint8Array | null }

function version(bytes: Uint8Array | null) {
  return bytes === null ? null : digest(bytes)
}

async function transact(root: Root, operations: Mutation[]): Promise<void> {
  const applied: Mutation[] = []
  try {
    for (const operation of operations) {
      await replaceDisk(root, operation.path, version(operation.from), operation.to, operation.mode)
      applied.push(operation)
    }
  } catch (error) {
    const blocked: string[] = []
    for (const changed of applied.reverse()) {
      try {
        await replaceDisk(root, changed.path, version(changed.to), changed.from, changed.mode)
      } catch {
        blocked.push(changed.path)
      }
    }
    if (blocked.length)
      throw new Error('外部改动阻止部分回滚，已保留撤销记录。请核对 ' + blocked.join('、'))
    throw error
  }
}

export class Journal {
  private readonly key: string
  constructor(
    private readonly vault: WorkspaceVault,
    private readonly root: Root,
  ) {
    this.key = 'workspace/' + root.project.id + '/undo'
  }
  private async load(): Promise<RecordEntry[]> {
    const data = await this.vault.read(this.key)
    return data ? JSON.parse(data) : []
  }
  private async store(rows: RecordEntry[]) {
    const bounded = rows.slice(0, 32)
    while (bounded.length > 1 && Buffer.byteLength(JSON.stringify(bounded)) > 40 * 1024 * 1024)
      bounded.pop()
    await this.vault.write(this.key, JSON.stringify(bounded))
  }
  async history(): Promise<Checkpoint[]> {
    return (await this.load()).map((row) => (row.pending ? { ...row.info, pending: true } : row.info))
  }
  async backup(id: string, input: string): Promise<BackupView> {
    const path = relativeName(input)
    const item = (await this.load()).find((row) => row.info.id === id)
    const saved = item?.copies.find((row) => row.path === path)
    if (!saved) throw new Error('这条早期记录没有保留可查看的备份。')
    const file = await readDisk(this.root, path)
    const current = file?.document.version === saved.written
    const before = saved.data === null ? null : decodeFile(Buffer.from(saved.data, 'base64')).text
    const text =
      saved.after !== undefined
        ? decodeFile(Buffer.from(saved.after, 'base64')).text
        : (file?.document.text ?? '')
    return { path, before, text, current, exact: saved.after !== undefined || current }
  }

  async apply(plan: ChangePlan, paths?: string[]): Promise<WriteResult> {
    const selected = selectChanges(plan, paths)
    const copies: Backup[] = []
    const operations: Mutation[] = []
    for (const file of selected) {
      const current = await readDisk(this.root, file.path)
      if ((current?.document.version ?? null) !== file.previous) throw conflict(file.path)
      const mode = current?.mode ?? 0o644
      const to = sourceBytes(file.text, current?.document)
      copies.push({
        path: file.path,
        mode,
        data: current?.bytes.toString('base64') ?? null,
        written: digest(to),
        after: Buffer.from(to).toString('base64'),
      })
      operations.push({ path: file.path, mode, from: current?.bytes ?? null, to })
    }
    const info: Checkpoint = {
      id: randomUUID(),
      title: plan.title,
      at: Date.now(),
      runId: plan.runId,
      paths: selected.map((f) => f.path),
    }
    const rows = await this.load()
    const pending: RecordEntry = { info, copies, pending: true }
    // Backups land in the platform vault before any destination is modified.
    await this.store([pending, ...rows])
    await transact(this.root, operations)
    delete pending.pending
    await this.store([pending, ...rows]).catch(() => undefined)
    return this.result(info, operations)
  }

  async undo(id: string): Promise<WriteResult> {
    const rows = await this.load()
    const item = rows.find((row) => row.info.id === id)
    if (!item || item.info.undone) throw new Error('此撤销记录不可用。')
    const changes: Mutation[] = []
    for (const backup of item.copies) {
      const path = relativeName(backup.path)
      const current = await readDisk(this.root, path)
      const to = backup.data === null ? null : Buffer.from(backup.data, 'base64')
      if (item.pending && (current?.document.version ?? null) === version(to)) continue
      if (!current || current.document.version !== backup.written) throw conflict(path)
      changes.push({ path, mode: backup.mode, from: current.bytes, to })
    }
    await transact(this.root, changes)
    item.info.undone = Date.now()
    delete item.pending
    await this.store(rows)
    return this.result(item.info, changes)
  }

  private async result(info: Checkpoint, entries: Mutation[]): Promise<WriteResult> {
    const result: WriteResult = { checkpoint: info, files: [], removed: [] }
    for (const { path, to } of entries) {
      if (to === null) result.removed.push(path)
      else {
        const current = await readDisk(this.root, path)
        if (!current || current.document.version !== digest(to)) throw conflict(path)
        result.files.push(current.document)
      }
    }
    return result
  }
}

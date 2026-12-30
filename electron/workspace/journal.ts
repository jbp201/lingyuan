import { changedLines } from '../../src/code/turns/summary'
import { randomUUID } from 'node:crypto'
import type {
  BackupView,
  ChangePlan,
  Checkpoint,
  FileSnapshot,
  WriteResult,
} from '../../src/code/contracts'
import type { TurnQuery, TurnSelection } from '../../src/code/turns/contracts'
import {
  inspectTurn,
  priorInRun,
  returnedPath,
  verifyRemaining,
  TurnPlans,
  type TurnArchive,
} from '../../src/code/turns/history'
import { conflict, decodeFile, relativeName, selectChanges, sourceBytes } from '../../src/code/files'
import { digest, readDisk, replaceDisk, type Root } from './disk'

export type WorkspaceVault = {
  read(key: string): Promise<string | null>
  write(key: string, value: string | null): Promise<void>
}
type Backup = {
  path: string
  mode: number
  data: string | null
  written: string
  after?: string
  proof?: string
  unconfirmed?: boolean
}
type RecordEntry = { info: Checkpoint; copies: Backup[]; pending?: boolean }
type Mutation = {
  path: string
  mode: number
  from: Uint8Array | null
  to: Uint8Array | null
  proof?: string
}
type Captured = FileSnapshot & { bytes: Buffer; mode: number; proof?: string }

function version(bytes: Uint8Array | null) {
  return bytes === null ? null : digest(bytes)
}

type Transaction = {
  valid: () => void
  finalize: () => Promise<void>
  reverted: (restored: Mutation[]) => Promise<void>
}
async function transact(root: Root, operations: Mutation[], transaction?: Transaction): Promise<void> {
  const applied: Mutation[] = []
  try {
    for (const operation of operations) {
      await replaceDisk(
        root,
        operation.path,
        version(operation.from),
        operation.to,
        operation.mode,
        operation.proof,
        transaction?.valid,
      )
      applied.push(operation)
    }
    await transaction?.finalize()
  } catch (error) {
    const blocked: string[] = []
    const restored: Mutation[] = []
    for (const changed of applied.reverse()) {
      try {
        await replaceDisk(root, changed.path, version(changed.to), changed.from, changed.mode)
        restored.push({ ...changed, from: changed.to, to: changed.from })
      } catch {
        blocked.push(changed.path)
      }
    }
    if (restored.length) await transaction?.reverted(restored).catch(() => undefined)
    if (blocked.length)
      throw new Error('外部改动阻止部分回滚，已保留撤销记录。请核对 ' + blocked.join('、'))
    throw error
  }
}

export class Journal {
  private readonly key: string
  private readonly turns = new TurnPlans()
  constructor(
    private readonly vault: WorkspaceVault,
    private readonly root: Root,
    private readonly valid: () => void = () => {},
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

  private archive(rows: RecordEntry[]): TurnArchive<Captured> {
    const byId = new Map(rows.map((row) => [row.info.id, row]))
    const unpack = (path: string, mode: number, data: string): Captured => {
      const bytes = Buffer.from(data, 'base64')
      return {
        path,
        mode,
        bytes,
        ...decodeFile(bytes),
        version: digest(bytes),
        size: bytes.byteLength,
        modified: 0,
      }
    }
    return {
      project: this.root.project,
      history: rows.map((row) => (row.pending ? { ...row.info, pending: true } : row.info)),
      valid: this.valid,
      copy: (id, path) => {
        const saved = byId.get(id)?.copies.find((copy) => copy.path === path)
        if (!saved) return
        return {
          before: saved.data === null ? null : unpack(path, saved.mode, saved.data),
          after:
            saved.unconfirmed || saved.after === undefined
              ? undefined
              : unpack(path, saved.mode, saved.after),
          written: saved.written,
          proof: saved.proof,
        }
      },
      read: async (path) => {
        const file = await readDisk(this.root, path)
        return file ? { ...file.document, bytes: file.bytes, mode: file.mode, proof: file.proof } : null
      },
    }
  }
  async turnHistory(query: TurnQuery, focus?: string, compare?: boolean) {
    return inspectTurn(this.archive(await this.load()), query, focus, compare)
  }
  async turnPreview(selection: TurnSelection) {
    return this.turns.prepare(this.archive(await this.load()), selection, randomUUID())
  }
  discardTurn(id: string) {
    this.turns.discard(id)
  }
  async turnCommit(id: string): Promise<WriteResult> {
    const rows = await this.load()
    const plan = await this.turns.consume(this.archive(rows), id)
    const updates: Mutation[] = plan.changes.map(({ path, from, to }) => ({
      path,
      from: from?.bytes ?? null,
      to: to?.bytes ?? null,
      proof: from?.proof,
      mode: to?.mode ?? from?.mode ?? 0o644,
    }))
    const next = rows.map((row) => ({
      ...row,
      info: plan.stamps.get(row.info.id) ?? row.info,
      copies: row.copies.map((copy) => ({ ...copy })),
    }))
    // Both endpoints (including the bytes of new files) were durably stored
    // before the original write. Preserve those rows when updating markers.
    // If the vault cannot record this change, restore all verified originals.
    let result: WriteResult | undefined
    await transact(this.root, updates, {
      valid: this.valid,
      finalize: async () => {
        const changed = await this.result(plan.checkpoint, updates, next)
        for (const path of changed.removed) if (await readDisk(this.root, path)) throw conflict(path)
        this.valid()
        await this.vault.write(this.key, JSON.stringify(next))
        result = changed
      },
      reverted: async (restored) => {
        // A rollback recreates files under fresh file IDs. Keep markers
        // unchanged and update only the identity of verified restorations.
        this.valid()
        await this.result(plan.checkpoint, restored, rows)
        this.valid()
        await this.vault.write(this.key, JSON.stringify(rows))
      },
    })
    return result!
  }

  async backup(id: string, input: string): Promise<BackupView> {
    const path = relativeName(input)
    const item = (await this.load()).find((row) => row.info.id === id)
    const saved = item?.copies.find((row) => row.path === path)
    if (!saved) throw new Error('这条早期记录没有保留可查看的备份。')
    const file = await readDisk(this.root, path)
    const current = file?.document.version === saved.written && (!saved.proof || file.proof === saved.proof)
    const before = saved.data === null ? null : decodeFile(Buffer.from(saved.data, 'base64')).text
    const text =
      saved.after !== undefined
        ? decodeFile(Buffer.from(saved.after, 'base64')).text
        : (file?.document.text ?? '')
    return {
      path,
      before,
      text,
      current,
      exact: !saved.unconfirmed && (saved.after !== undefined || current),
    }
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
      stats: plan.runId ? changedLines(selected) : undefined,
    }
    const rows = await this.load()
    info.priorInRun = priorInRun(
      rows.map((row) => row.info),
      plan.runId,
    )
    const pending: RecordEntry = { info, copies, pending: true }
    // Backups land in the platform vault before any destination is modified.
    await this.store([pending, ...rows])
    await transact(this.root, operations)
    const written = await this.result(info, operations, [pending])
    delete pending.pending
    await this.store([pending, ...rows]).catch(() => undefined)
    return written
  }

  async undo(id: string, reviewed?: string[]): Promise<WriteResult> {
    const rows = await this.load()
    const item = rows.find((row) => row.info.id === id)
    if (!item || item.info.undone) throw new Error('此撤销记录不可用。')
    verifyRemaining(item.info, reviewed)
    const changes: Mutation[] = []
    for (const backup of item.copies) {
      const path = relativeName(backup.path)
      if (returnedPath(item.info, path)) continue
      const current = await readDisk(this.root, path)
      const to = backup.data === null ? null : Buffer.from(backup.data, 'base64')
      if (item.pending && (current?.document.version ?? null) === version(to)) {
        backup.unconfirmed = true
        continue
      }
      if (
        !current ||
        current.document.version !== backup.written ||
        (backup.proof && current.proof !== backup.proof)
      )
        throw conflict(path)
      changes.push({ path, mode: backup.mode, from: current.bytes, to, proof: current.proof })
    }
    await transact(this.root, changes)
    item.info.undone = Date.now()
    delete item.info.undonePaths
    delete item.pending
    const result = await this.result(item.info, changes, rows)
    await this.store(rows)
    return result
  }

  private async result(info: Checkpoint, entries: Mutation[], rows: RecordEntry[]): Promise<WriteResult> {
    const result: WriteResult = { checkpoint: info, files: [], removed: [] }
    for (const { path, to } of entries) {
      if (to === null) result.removed.push(path)
      else {
        const current = await readDisk(this.root, path)
        if (!current || current.document.version !== digest(to)) throw conflict(path)
        for (const row of rows) {
          const copy = row.copies.find((c) => c.path === path)
          if (!copy) continue
          const expected = returnedPath(row.info, path)
            ? copy.data === null
              ? null
              : digest(Buffer.from(copy.data, 'base64'))
            : copy.written
          if (expected === current.document.version) copy.proof = current.proof
        }
        result.files.push(current.document)
      }
    }
    return result
  }
}

import type { Checkpoint, FileSnapshot, WorkspaceProject } from '../contracts'
import { BATCH_BYTES, MAX_EDITS, relativeName } from '../files'
import {
  turnLifetime,
  type TurnDiff,
  type TurnFile,
  type TurnPlan,
  type TurnQuery,
  type TurnReport,
  type TurnSelection,
} from './contracts'

export const returnedPath = (row: Checkpoint, path: string) =>
  !!row.undone || !!row.undonePaths?.includes(path)
export function priorInRun(rows: Checkpoint[], runId?: string) {
  if (runId) return rows.find((row) => row.runId === runId)?.id
}

type Version = FileSnapshot & { proof?: string; bytes?: Uint8Array }
type Pair<T extends Version> = { before: T | null; written: string; after?: T; proof?: string }
export type TurnArchive<T extends Version> = {
  project: WorkspaceProject
  history: Checkpoint[]
  copy: (id: string, path: string) => Pair<T> | undefined
  read: (path: string) => Promise<T | null> | T | null
  valid: () => void
}
type Sequence = { path: string; checkpoints: Checkpoint[]; later: boolean; mixedCase: boolean }
type Columns<T extends Version> = {
  item: TurnFile
  start?: T | null
  end?: T
  live?: T | null
  proof?: string
}
type Change<T extends Version> = { path: string; from: T | null; to: T | null; checkpoints: string[] }
type Ticket = { lease: string; input: TurnSelection; proofs: string[]; expires: number; end: number }

const expired = () => new Error('这次退回或恢复的审阅已失效，请重新预览。')
const invalid = () => new Error('本轮记录与当前项目不一致，请检查原对话和文件夹。')
const retained = '部分写入记录已过期。只能查看保留的差异，不能据此推断本轮起点。'
const key = (path: string) => path.toLowerCase()
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(v)
const eq = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])
/** A legacy "undo remaining" dialog must not broaden its scope when another
 * view restores a previously returned file before confirmation. */
export function verifyRemaining(row: Checkpoint, reviewed?: string[]) {
  const active = row.paths.filter((path) => !returnedPath(row, path))
  if (reviewed !== undefined && (!Array.isArray(reviewed) || !eq(active, reviewed)))
    throw Error('待撤销的文件已变化，请刷新项目后重新核对。')
}
const version = (v: Version | null) => v?.version ?? null
const sameFile = (a: Version, b: Version) =>
  a.version === b.version && a.size === b.size && a.text === b.text && a.bom === b.bom && a.eol === b.eol

/** Group only paths attested by this project's journal. The caller cannot
 * introduce a filename through a model's proposed arguments or chat text. */
function group<T extends Version>(archive: TurnArchive<T>, query: TurnQuery) {
  archive.valid()
  if (
    !query ||
    query.projectId !== archive.project.id ||
    !validId(query.runId) ||
    !Array.isArray(query.references) ||
    query.references.length > 96 ||
    !query.references.every(validId)
  )
    throw invalid()
  const records = archive.history.filter((c) => c.runId === query.runId)
  const ids = records.map((c) => c.id)
  const missing =
    query.references.some((id) => !ids.includes(id)) ||
    records.some((c, i) => c.priorInRun && c.priorInRun !== ids[i + 1])
  const sequences = new Map<string, Sequence>()
  const touched = new Set<string>()
  for (const c of archive.history) {
    const local = c.runId === query.runId
    for (const candidate of c.paths) {
      const path = relativeName(candidate),
        name = key(path)
      if (!local) {
        if (c.pending || !returnedPath(c, path)) touched.add(name)
        continue
      }
      let file = sequences.get(name)
      if (!file) {
        file = { path, checkpoints: [], later: false, mixedCase: false }
        sequences.set(name, file)
      }
      if (file.path !== path) file.mixedCase = true
      if (touched.has(name)) file.later = true
      file.checkpoints.push(c)
    }
  }
  return { records, ids, sequences, missing }
}

async function inspect<T extends Version>(
  archive: TurnArchive<T>,
  chain: Sequence,
  missing: boolean,
): Promise<Columns<T>> {
  const { path, checkpoints } = chain
  const item: TurnFile = {
    path,
    points: checkpoints.map((c) => c.id),
    created: false,
    returned: false,
    separate: true,
    bytes: 0,
    state: 'blocked',
  }
  const result: Columns<T> = { item }
  const blocked = (reason: string) => {
    item.reason = reason
    return result
  }
  if (chain.mixedCase) return blocked('记录含仅大小写不同的路径，请在文件时间线分别核对。')
  const reversed = checkpoints.map((c) => returnedPath(c, path))
  const returned = reversed.every(Boolean)
  item.returned = returned
  const proofs: (string | null)[] = []
  let proven: string | undefined
  let next: T | null | undefined
  let broken = false
  for (const checkpoint of checkpoints) {
    const saved = archive.copy(checkpoint.id, path)
    if (!saved) return blocked('此文件的历史备份不可用。')
    const { before, after, written } = saved
    if (returned || !result.end) proven = saved.proof
    if (!after || written !== after.version || after.path !== path || (before && before.path !== path))
      return blocked('早期记录未保留完整的写入内容，请在文件时间线查看已有版本。')
    if (next !== undefined && (!next || !sameFile(next, after))) broken = true
    if (!result.end) result.end = after
    result.start = before
    next = before
    proofs.push(checkpoint.id, version(before), written)
  }
  const { start, end } = result
  if (start === undefined || !end) return blocked('未找到完整记录。')
  item.created = start === null
  item.bytes = (start?.size ?? 0) + end.size
  if (missing) return blocked(retained)
  if (checkpoints.some((c) => c.pending)) return blocked('有一次写入未确认完成，请先在编程台核对。')
  if (broken) return blocked('本轮多次写入之间还有其他更改，不能整轮退回。')
  item.separate = false
  if (!returned && reversed.some(Boolean)) return blocked('此文件仅撤销过部分批次，请在文件时间线核对。')
  let live: T | null
  try {
    live = await archive.read(path)
  } catch {
    return blocked('无法核对当前文件，请检查路径、文件类型或访问权限。')
  }
  archive.valid()
  result.live = live
  item.canCompare = true
  if (chain.later) return blocked('其他批次也改过这个文件，请在文件时间线核对后续修改。')
  const expected = returned ? start : end
  if (!expected && live) return blocked('原路径已有文件，不能覆盖。')
  if (expected && !live) return blocked('当前文件已移除，无法核对原版本。')
  if (expected && live && !sameFile(expected, live))
    return blocked(returned ? '退回后文件已有更改，不能覆盖。' : '写入后文件已有更改，不能覆盖。')
  if (expected && live && proven && proven !== live.proof)
    return blocked('文件的身份或修改时间已变化，不能覆盖或收回。')
  if (
    start &&
    (sameFile(start, end) ||
      (archive.project.kind === 'sandbox' &&
        start.text === end.text &&
        start.size === end.size &&
        start.bom === end.bom &&
        start.eol === end.eol))
  ) {
    item.state = 'same'
    return result
  }
  item.state = returned ? 'returned' : 'ready'
  result.proof = JSON.stringify([path, ...proofs, version(live), live?.proof ?? null])
  return result
}

function format(v: Version) {
  let crlf = false,
    lf = false,
    cr = false
  if (v.bytes) {
    for (let i = 0; i < v.bytes.length; i++) {
      if (v.bytes[i] === 13) {
        if (v.bytes[i + 1] === 10) {
          crlf = true
          i++
        } else cr = true
      } else if (v.bytes[i] === 10) lf = true
    }
  } else if (v.text.includes('\n')) {
    crlf = v.eol === 'crlf'
    lf = !crlf
  }
  const endings = [crlf ? 'CRLF' : '', lf ? 'LF' : '', cr ? 'CR' : ''].filter(Boolean)
  return (v.bom ? 'UTF-8 BOM' : 'UTF-8') + ' · ' + (endings.join(' + ') || '无换行')
}

function detail<T extends Version>(file: Columns<T>, current = false): TurnDiff | undefined {
  if (file.item.separate || file.start === undefined || !file.end) return
  const actual = current ? file.live : undefined
  const before = file.start ? format(file.start) : undefined
  const after = format(file.end)
  const now = actual ? format(actual) : undefined
  const changed = (before && before !== after) || (now && now !== after)
  return {
    path: file.item.path,
    before: file.start?.text ?? null,
    after: file.end.text,
    ...(current && file.live !== undefined ? { current: file.live?.text ?? null } : {}),
    ...(changed ? { formats: { before, after, current: now } } : {}),
  }
}

export async function inspectTurn<T extends Version>(
  archive: TurnArchive<T>,
  query: TurnQuery,
  focus?: string,
  compare = false,
): Promise<TurnReport> {
  const { records, sequences, missing } = group(archive, query)
  if (focus !== undefined && sequences.get(key(relativeName(focus)))?.path !== focus) throw invalid()
  const files: TurnFile[] = []
  // Most turns fit in one small response. Large historical texts are fetched
  // only for the focused item, not for every path in a large conversation.
  let inline = 384 * 1024
  for (const chain of sequences.values()) {
    if (focus !== undefined && chain.path !== focus) continue
    archive.valid()
    const value = await inspect(archive, chain, missing)
    if (focus !== undefined || value.item.bytes <= inline) {
      value.item.diff = detail(
        value,
        focus !== undefined && compare === true && value.item.state === 'blocked',
      )
      if (value.item.diff) inline -= value.item.bytes
    }
    files.push(value.item)
  }
  archive.valid()
  return {
    projectId: query.projectId,
    runId: query.runId,
    incomplete: !!missing,
    records: records.map(({ id, title, at, pending }) => ({ id, title, at, pending })),
    files,
  }
}

async function selected<T extends Version>(archive: TurnArchive<T>, selection: TurnSelection) {
  if (
    !selection ||
    !Array.isArray(selection.paths) ||
    !selection.paths.length ||
    selection.paths.length > MAX_EDITS
  )
    throw new Error('一次请选择 1 到 30 个文件。')
  const { query, records, paths, mode } = selection
  const { ids, sequences, missing } = group(archive, query)
  if (missing) throw new Error(retained)
  if (!Array.isArray(records) || !eq(ids, records) || !['revert', 'recover'].includes(mode)) throw expired()
  const changes: Change<T>[] = []
  const proofs: string[] = []
  const previews: TurnDiff[] = []
  const seen = new Set<string>()
  let bytes = 0
  for (const candidate of paths) {
    archive.valid()
    const path = relativeName(candidate)
    const chain = sequences.get(key(path))
    if (!chain || chain.path !== path || seen.has(path)) throw invalid()
    seen.add(path)
    const entry = await inspect(archive, chain, false)
    const file = entry.item
    if (
      file.state !== (mode === 'revert' ? 'ready' : 'returned') ||
      entry.live === undefined ||
      entry.start === undefined ||
      !entry.end ||
      !entry.proof
    )
      throw Error(path + ' · ' + (file.reason || '当前状态已变化，请重新核对。'))
    bytes += file.bytes
    if (bytes > BATCH_BYTES) throw Error('所选文件的两个版本合计超过 6 MiB，请分批处理。')
    changes.push({
      path,
      checkpoints: file.points,
      from: entry.live,
      to: mode === 'recover' ? entry.end : entry.start,
    })
    proofs.push(entry.proof)
    previews.push(detail(entry)!)
  }
  archive.valid()
  return { changes, proofs, previews }
}

/** One-use plans never accept bytes from the renderer. Reconstruct both
 * endpoints and check the live version again at the time of confirmation. */
export class TurnPlans {
  private readonly tokens = new Map<string, Ticket>()
  clear() {
    this.tokens.clear()
  }
  discard(id: string) {
    this.tokens.delete(id)
  }
  async prepare<T extends Version>(
    archive: TurnArchive<T>,
    input: TurnSelection,
    id: string,
  ): Promise<TurnPlan> {
    const selection = structuredClone(input)
    const { previews, proofs } = await selected(archive, selection)
    const expires = Date.now() + turnLifetime
    const lease = archive.project.lease
    if (this.tokens.size >= 4) this.tokens.delete(this.tokens.keys().next().value!)
    this.tokens.set(id, { lease, input: selection, proofs, expires, end: performance.now() + turnLifetime })
    return { id, lease, expires, mode: selection.mode, files: previews }
  }
  async consume<T extends Version>(archive: TurnArchive<T>, id: string) {
    const token = this.tokens.get(id)
    this.tokens.delete(id)
    if (
      !token ||
      token.lease !== archive.project.lease ||
      Date.now() >= token.expires ||
      performance.now() >= token.end
    )
      throw expired()
    const { changes, proofs } = await selected(archive, token.input)
    if (!eq(token.proofs, proofs) || Date.now() >= token.expires || performance.now() >= token.end)
      throw expired()
    const touched = new Map<string, Set<string>>()
    for (const change of changes)
      for (const point of change.checkpoints) {
        let names = touched.get(point)
        if (!names) touched.set(point, (names = new Set()))
        names.add(change.path)
      }
    const stamps = new Map<string, Checkpoint>()
    const now = Date.now()
    for (const row of archive.history) {
      const changed = touched.get(row.id)
      if (!changed) continue
      const undone = row.paths.filter((path) =>
        changed.has(path) ? token.input.mode === 'revert' : returnedPath(row, path),
      )
      const all = undone.length === row.paths.length
      stamps.set(row.id, {
        ...row,
        undone: all ? now : undefined,
        undonePaths: !all && undone.length ? undone : undefined,
      })
    }
    const checkpoint = stamps.values().next().value
    if (!checkpoint || stamps.size !== touched.size) throw expired()
    this.clear()
    return { changes, stamps, checkpoint }
  }
}

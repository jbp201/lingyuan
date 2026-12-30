import { createHash } from 'node:crypto'
import type { GitReviewFile } from '../../src/code/contracts'
import { BATCH_BYTES, decodeFile, FILE_BYTES, MAX_EDITS, relativeName } from '../../src/code/files'
import { readDisk } from './disk'
import { changed, noOid, type Repository } from './git-policy'
import { validOid } from './git'

type Entry = { mode: string; oid: string }
export type IndexEdit = {
  path: string
  before: Entry | null
  after: Entry | null
  mixed: boolean
  // Only staging consults the working file. Committing or restoring the
  // index must never depend on, or overwrite, an unrelated unsaved draft.
  version?: string | null
}

const invalid = () => new Error('暂存区含无法完整审阅的路径、特殊文件或冲突。请先在原有 Git 工具中处理。')
const tooLarge = () => new Error('审阅文件前后合计超过 6 MiB 或单个版本超过 2 MiB，请分批操作。')
const hidden = /[\u202a-\u202e\u2066-\u2069]/
const rawFlags = [
  '--no-commit-id',
  '--no-color',
  '--no-abbrev',
  '--raw',
  '-z',
  '--no-renames',
  '--no-ext-diff',
  '--no-textconv',
  '--ignore-submodules=none',
]
function pathOf(value: string) {
  if (hidden.test(value)) throw invalid()
  const path = relativeName(value)
  if (path !== value) throw invalid()
  return path
}
function records(data: Buffer) {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
  } catch {
    throw new Error('Git 记录包含无法按 UTF-8 读取的文件名，请在原有 Git 工具中处理。')
  }
  if (!text) return []
  if (!text.endsWith('\0')) throw invalid()
  return text.slice(0, -1).split('\0')
}

function entry(mode: string, oid: string): Entry | null {
  if (!validOid(oid)) throw invalid()
  if (mode === '000000' && noOid(oid)) return null
  if (noOid(oid) || !/^100(?:644|755)$/.test(mode)) throw invalid()
  return { mode, oid }
}
function key(value: Entry | null) {
  return value ? value.mode + ' ' + value.oid : '-'
}
export function sameEdits(a: IndexEdit[], b: IndexEdit[]) {
  return (
    a.length === b.length &&
    a.every(
      (item, i) =>
        item.path === b[i].path &&
        key(item.before) === key(b[i].before) &&
        key(item.after) === key(b[i].after) &&
        item.version === b[i].version,
    )
  )
}

// Use the complete staged delta, never the display-limited change list. In
// particular do not silently omit protected, binary or non-regular entries.
export async function stagedEntries(
  repo: Repository,
  commit?: string,
  index?: string,
): Promise<IndexEdit[]> {
  if (commit && !validOid(commit)) throw invalid()
  const args = commit
    ? ['diff-tree', '--root', '-r', ...rawFlags, commit, '--']
    : ['diff', '--cached', ...rawFlags, ...(repo.head ? [repo.head] : []), '--']
  const parts = records(await repo.run(args, { index }))
  if (!parts.length) throw new Error('暂存区没有可提交的更改。请先暂存文件。')
  if (parts.length % 2) throw invalid()
  if (parts.length > 240) throw new Error('已暂存超过 120 个文件，无法逐项审阅。请先分批整理暂存区。')
  const entries: IndexEdit[] = []
  const seen = new Set<string>()
  for (let i = 0; i < parts.length; i += 2) {
    const match = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([ADM])$/.exec(parts[i])
    if (!match) throw invalid()
    const path = pathOf(parts[i + 1])
    if (seen.has(path.toLowerCase())) throw invalid()
    seen.add(path.toLowerCase())
    const before = entry(match[1], match[3])
    const after = entry(match[2], match[4])
    if (!before && !after) throw invalid()
    entries.push({ path, before, after, mixed: false })
  }
  return entries
}

type Status = {
  base: Entry | null
  index: Entry | null
  mode: string
  staged: boolean
  working: boolean
}

// Query only the specifically selected paths. A missing path never means
// "all", and an ignored file cannot be introduced by forging a UI request.
async function selectedStatus(repo: Repository, paths: string[]) {
  const args = [
    'status',
    '--porcelain=v2',
    '--no-renames',
    '--ignore-submodules=none',
    '--untracked-files=all',
    '-z',
    '--',
    ...paths,
  ]
  const rows = records(await repo.run(args))
  const result = new Map<string, Status>()
  for (const row of rows) {
    if (row.startsWith('? ')) {
      const path = pathOf(row.slice(2))
      if (!paths.includes(path)) throw invalid()
      const previous = result.get(path)
      result.set(path, {
        base: previous?.base ?? null,
        index: null,
        mode: '100644',
        staged: !!previous?.staged,
        working: true,
      })
      continue
    }
    const m = /^1 ([.AMD])([.AMD]) N\.\.\. (\d{6}) (\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) (.+)$/s.exec(row)
    if (!m) throw invalid()
    const path = pathOf(m[8])
    if (!paths.includes(path)) throw invalid()
    if (m[2] === 'A' && m[4] === '000000')
      throw new Error('此文件仅标记为意向添加，请先用原 Git 工具整理该索引项。')
    const untracked = result.get(path)?.working
    result.set(path, {
      base: entry(m[3], m[6]),
      index: entry(m[4], m[7]),
      mode: untracked ? '100644' : m[5],
      staged: m[1] !== '.',
      working: !!untracked || m[2] !== '.',
    })
  }
  return result
}

export async function checkAttributes(repo: Repository, paths: string[], cached: boolean) {
  // Keep each literal argument list under the Windows process command line
  // limit. Check system/global policy without running a filter or textconv.
  for (let i = 0; i < paths.length; i += MAX_EDITS) {
    const selected = paths.slice(i, i + MAX_EDITS)
    const args = [
      'check-attr',
      '-z',
      ...(cached ? ['--cached'] : []),
      'filter',
      'working-tree-encoding',
      'ident',
      'diff',
      'text',
      'eol',
      '--',
      ...selected,
    ]
    const effective = await repo.run(args, { effective: true })
    const parts = records(effective)
    if (parts.length !== selected.length * 18) throw invalid()
    for (let j = 0; j < parts.length; j += 3) {
      const [path, attribute, value] = parts.slice(j, j + 3)
      if (!selected.includes(path)) throw invalid()
      if (attribute === 'diff' && value === 'unset')
        throw new Error('所选版本包含标记为二进制的文件，无法完整展示。')
      if (
        ['filter', 'working-tree-encoding', 'ident'].includes(attribute) &&
        value !== 'unspecified' &&
        value !== 'unset'
      )
        throw new Error('文件需要自定义过滤、编码转换或标识符处理。请用项目原有 Git 工具，避免跳过转换。')
    }
    if (!cached && !effective.equals(await repo.run(args)))
      throw new Error('全局与项目的文件属性不同，无法保证暂存结果一致，请使用原有 Git 工具。')
  }
}

// Git applies native EOL rules before calculating the blob ID. Only accept
// reviewed UTF-8 bytes or their CRLF-to-LF normalization. The final object is
// independently checked by Git again when the user approves the operation.
export function canonical(bytes: Buffer, oid: string) {
  const match = (data: Buffer) =>
    createHash(oid.length === 64 ? 'sha256' : 'sha1')
      .update('blob ' + data.length + '\0')
      .update(data)
      .digest('hex') === oid
  if (match(bytes)) return bytes
  const normalized = Buffer.from(bytes.toString('utf8').replaceAll('\r\n', '\n'))
  if (match(normalized)) return normalized
  throw new Error('工作区内容与 Git 将要保存的版本不一致，请核对文件属性。')
}

export async function indexChanges(repo: Repository, kind: 'stage' | 'unstage', input: string[]) {
  if (!Array.isArray(input) || !input.length || input.length > MAX_EDITS)
    throw new Error('每次请选择 1 至 ' + MAX_EDITS + ' 个文件。')
  const paths = input.map(pathOf)
  if (new Set(paths.map((path) => path.toLowerCase())).size !== paths.length) throw invalid()
  if (kind === 'stage') await checkAttributes(repo, paths, false)
  const status = await selectedStatus(repo, paths)
  const edits: IndexEdit[] = []
  const blobs = new Map<string, Buffer>()
  let size = 0
  for (const path of paths) {
    const row = status.get(path)
    if (!row) throw changed()
    const before = row.index
    if (kind === 'unstage') {
      if (!row.staged) throw changed()
      edits.push({ path, before, after: row.base, mixed: row.working })
      continue
    }
    if (!row.working) throw changed()
    const disk = await readDisk(repo.root, path)
    let after: Entry | null = null
    if (disk) {
      if (!/^100(?:644|755)$/.test(row.mode)) throw invalid()
      size += disk.bytes.length
      if (size > BATCH_BYTES) throw tooLarge()
      const oid = await repo.line(['hash-object', '--path=' + path, '--stdin'], { input: disk.bytes })
      after = entry(row.mode, oid)
      const approved = canonical(disk.bytes, oid)
      blobs.set(oid, approved)
    } else if (row.mode !== '000000') throw changed()
    if (key(before) === key(after)) throw changed()
    edits.push({ path, before, after, version: disk?.document.version ?? null, mixed: row.staged })
  }
  return { edits, blobs }
}

export async function writeBlobs(repo: Repository, blobs: Map<string, Buffer>) {
  for (const [oid, bytes] of blobs) {
    const written = await repo.line(['hash-object', '--no-filters', '-w', '--stdin'], { input: bytes })
    if (written !== oid) throw changed()
  }
}

export async function markWorkingChanges(repo: Repository, edits: IndexEdit[]) {
  for (let i = 0; i < edits.length; i += MAX_EDITS) {
    const slice = edits.slice(i, i + MAX_EDITS)
    const paths = slice.map((edit) => edit.path)
    const statuses = await selectedStatus(repo, paths)
    for (const edit of slice) edit.mixed = !!statuses.get(edit.path)?.working
  }
}

async function readBlobs(repo: Repository, edits: IndexEdit[], blobs: Map<string, Buffer>) {
  const all = edits.flatMap((e) => [e.before, e.after]).flatMap((value) => (value ? [value.oid] : []))
  const ids = [...new Set(all.filter((id) => !blobs.has(id)))]
  const lengths = new Map<string, number>([...blobs].map(([id, bytes]) => [id, bytes.length]))
  const input = ids.join('\n') + '\n'
  if (ids.length) {
    const meta = await repo.line(['cat-file', '--batch-check'], { input })
    const rows = meta.split('\n')
    for (const [i, oid] of ids.entries()) {
      const match = /^([0-9a-f]+) blob (\d+)$/.exec(rows[i])
      if (!match || match[1] !== oid) throw invalid()
      const size = Number(match[2])
      if (size > FILE_BYTES || !Number.isSafeInteger(size)) throw tooLarge()
      lengths.set(oid, size)
    }
  }
  if (all.reduce((sum, id) => sum + (lengths.get(id) ?? BATCH_BYTES + 1), 0) > BATCH_BYTES) throw tooLarge()
  if (!ids.length) return
  const output = await repo.run(['cat-file', '--batch'], { input, limit: BATCH_BYTES + ids.length * 100 })
  let offset = 0
  for (const id of ids) {
    const size = lengths.get(id)!
    const header = Buffer.from(id + ' blob ' + size + '\n')
    if (!output.subarray(offset, offset + header.length).equals(header)) throw changed()
    offset += header.length
    if (output[offset + size] !== 10) throw changed()
    blobs.set(id, output.subarray(offset, offset + size))
    offset += size + 1
  }
  if (offset !== output.length) throw changed()
}

function preview(value: Entry | null, blobs: Map<string, Buffer>) {
  if (!value) return { text: null, label: '不存在', raw: null, format: '' }
  const bytes = blobs.get(value.oid)
  if (!bytes) throw changed()
  const document = decodeFile(bytes)
  if (document.text.startsWith('version https://git-lfs.github.com/spec/v1\n'))
    throw new Error('暂存内容包含 LFS 指针。请在项目的 Git LFS 流程中处理。')
  const raw = bytes.toString('utf8')
  const eol =
    /\r(?!\n)/.test(raw) || (/\r\n/.test(raw) && /(^|[^\r])\n/.test(raw))
      ? '混合行尾'
      : document.eol.toUpperCase()
  // Invisible direction controls or binary control bytes cannot be safely
  // reviewed as ordinary lines in the text diff.
  if (hidden.test(raw) || /[\x01-\x08\x0b\x0e-\x1f\x7f]/.test(raw))
    throw new Error('文件含有无法可靠展示的控制字符，请使用支持检查原始字节的 Git 工具。')
  const format = eol + (document.bom ? ' · BOM' : '')
  const label = value.oid.slice(0, 10) + ' · ' + value.mode + ' · ' + format
  return { text: document.text, label, raw, format }
}
const displayRaw = (text: string) => text.replaceAll('\r', '␍').replaceAll('\uFEFF', '⟦BOM⟧')
export async function reviewFiles(
  repo: Repository,
  edits: IndexEdit[],
  blobs = new Map<string, Buffer>(),
): Promise<GitReviewFile[]> {
  await readBlobs(repo, edits, blobs)
  return edits.map((edit) => {
    const old = preview(edit.before, blobs)
    const next = preview(edit.after, blobs)
    const showFormat =
      old.format.includes('混合') ||
      next.format.includes('混合') ||
      (old.raw !== null && next.raw !== null && old.format !== next.format)
    return {
      path: edit.path,
      before: showFormat && old.raw !== null ? displayRaw(old.raw) : old.text,
      after: showFormat && next.raw !== null ? displayRaw(next.raw) : next.text,
      from: old.label,
      to: next.label,
      mixed: edit.mixed,
    }
  })
}

// Verify the literal edits and the untouched entries before publishing the
// candidate index. A file/directory collision cannot silently drop a sibling.
async function verifyEntries(repo: Repository, file: string, edits: IndexEdit[], side: 'before' | 'after') {
  const data = await repo.run(['ls-files', '--stage', '-z'], { index: file, limit: 24 * 1024 * 1024 })
  const expected = new Map(edits.map((edit) => [edit.path, edit[side]]))
  const untouched = createHash('sha256')
  let start = 0
  while (start < data.length) {
    const end = data.indexOf(0, start)
    if (end < 0) throw invalid()
    const split = data.indexOf(9, start)
    if (split < 0 || split >= end) throw invalid()
    const path = data.toString('utf8', split + 1, end)
    if (!expected.has(path)) untouched.update(data.subarray(start, end + 1))
    else {
      const value = expected.get(path)
      if (!value || data.toString('ascii', start, split) !== key(value) + ' 0') throw changed()
      expected.delete(path)
    }
    start = end + 1
  }
  if ([...expected.values()].some(Boolean)) throw changed()
  return untouched.digest('hex')
}

export async function editIndex(repo: Repository, file: string, edits: IndexEdit[]) {
  const old = await verifyEntries(repo, file, edits, 'before')
  const input = edits
    .map(({ path, before, after }) => {
      const entry = after ? key(after) : '0 ' + '0'.repeat(before!.oid.length)
      return entry + '\t' + path + '\0'
    })
    .join('')
  await repo.run(['update-index', '-z', '--index-info'], { index: file, input })
  if ((await verifyEntries(repo, file, edits, 'after')) !== old) throw changed()
}

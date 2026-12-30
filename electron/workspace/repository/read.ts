import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type {
  CommitRow,
  RepositoryCommit,
  RepositoryHistory,
  RepositoryOverview,
  RepositoryPath,
} from '../../../src/code/contracts'
import { relativeName } from '../../../src/code/files'
import { gitExecutable } from '../commands'
import { verifyRoot, type Root } from '../disk'
import { gitReader, gitSummary, validOid } from '../git'
import type { IndexEdit } from '../git-files'
import { changed, metadata, stat } from '../git-policy'
import { linked, managed, verifyGitRoot } from '../worktrees/layout'

type Reader = Awaited<ReturnType<typeof gitReader>>
const pageSize = 40
const branchLimit = 500
export const maxPaths = 1200
const hidden = /[\p{Cc}\p{Cf}\p{Cs}]/u
const unsafeHistory = () => Error('无法完整读取这段提交记录，请刷新或在原 Git 工具中查看。')
export function safeText(input: string, limit = 240) {
  const clean = input
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]|[\p{Cf}\p{Cs}]/gu, '')
    .trim()
  return clean.length > limit ? clean.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '') + '…' : clean
}
export async function currentHead(read: Reader) {
  const value = (await read(['rev-parse', '--quiet', '--verify', 'HEAD^{commit}'], true)).trim()
  if (value && !validOid(value)) throw unsafeHistory()
  return value || null
}

export async function overview(root: Root): Promise<RepositoryOverview> {
  await verifyRoot(root)
  const task = linked(root)
  if (managed(root)) await verifyGitRoot(root)
  const runtime = (await gitExecutable(root))?.runtime ?? 'missing'
  const info = await stat(metadata(root))
  if (!info || runtime === 'missing')
    return {
      runtime,
      initialized: !!info,
      branch: '',
      head: null,
      detached: false,
      ahead: 0,
      behind: 0,
      skipped: 0,
      files: [],
      truncated: false,
      branches: [],
      branchesTruncated: false,
    }
  const read = await gitReader(root)
  const summary = await gitSummary(root, read)
  const head = await currentHead(read)
  const ref = (await read(['symbolic-ref', '--quiet', '--no-recurse', 'HEAD'], true)).trim()
  const occupiedFormat =
    task || (await stat(join(metadata(root), 'worktrees')))
      ? '%00%(if)%(worktreepath)%(then)busy%(end)'
      : ''
  const records = (
    await read([
      'for-each-ref',
      '--sort=refname',
      '--count=' + (branchLimit + 1),
      '--format=%(refname)%00%(objectname)%00%(upstream:short)' + occupiedFormat,
      'refs/heads/',
    ])
  )
    .split('\n')
    .filter(Boolean)
  const branches = records.slice(0, branchLimit).map((record) => {
    const [full, commit, tracking, occupied] = record.split('\0')
    if (!full.startsWith('refs/heads/') || hidden.test(full) || !validOid(commit)) throw unsafeHistory()
    return {
      name: full.slice(11),
      head: commit,
      active: full === ref,
      occupied: full !== ref && occupied === 'busy',
      upstream: tracking ? safeText(tracking, 180) : undefined,
    }
  })
  const active = branches.find((b) => b.active)
  if (active && (active.head !== head || active.name !== summary.branch)) throw changed()
  return {
    ...summary,
    runtime,
    initialized: true,
    worktree: task
      ? { primaryName: task.primary.project.name, primaryId: task.primary.project.id }
      : undefined,
    head,
    detached: !ref,
    upstream: active?.upstream,
    branches,
    branchesTruncated: records.length > branchLimit,
  }
}

function historyRows(raw: string): CommitRow[] {
  const parts = raw.split('\0')
  if (!parts.at(-1)) parts.pop()
  if (parts.length % 5) throw unsafeHistory()
  const result: CommitRow[] = []
  for (let i = 0; i < parts.length; i += 5) {
    const [head, ancestry, stamp, author, subject] = parts.slice(i, i + 5)
    const parents = ancestry.split(' ').filter(Boolean)
    const at = Number(stamp) * 1000
    if (!validOid(head) || !parents.every(validOid) || !Number.isSafeInteger(at)) throw unsafeHistory()
    result.push({
      head,
      parents,
      at,
      short: head.slice(0, 10),
      author: safeText(author, 120),
      subject: safeText(subject) || '未填写提交标题',
    })
  }
  return result
}

export function deltaArgs(before: string | undefined, after: string, path?: string) {
  if ((before && !validOid(before)) || !validOid(after)) throw unsafeHistory()
  return [
    'diff-tree',
    '-r',
    '--no-commit-id',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--ignore-submodules=none',
    ...(path ? ['--patch', '--unified=3'] : ['--raw', '--no-abbrev', '-z']),
    ...(before ? [before, after] : ['--root', after]),
    '--',
    ...(path ? [relativeName(path)] : []),
  ]
}

export function deltaFiles(raw: Buffer, edits?: IndexEdit[]) {
  const fields = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw).split('\0')
  if (!fields.at(-1)) fields.pop()
  if (fields.length % 2) throw unsafeHistory()
  const files: RepositoryPath[] = []
  let skipped = 0
  const used = new Set<string>()
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1]
    const match = /^:(000000|100644|100755) (000000|100644|100755) ([0-9a-f]+) ([0-9a-f]+) ([AMD])$/.exec(
      fields[i],
    )
    try {
      const key = path.normalize('NFC').toLowerCase()
      if (
        !match ||
        !validOid(match[3]) ||
        !validOid(match[4]) ||
        hidden.test(path) ||
        path !== relativeName(path) ||
        used.has(key)
      )
        throw unsafeHistory()
      used.add(key)
      if (files.length < maxPaths) {
        files.push({ path, status: match[5] as RepositoryPath['status'] })
        edits?.push({
          path,
          before: match[1] === '000000' ? null : { mode: match[1], oid: match[3] },
          after: match[2] === '000000' ? null : { mode: match[2], oid: match[4] },
          mixed: false,
        })
      }
    } catch {
      skipped++
    }
  }
  return { files, skipped, truncated: used.size > maxPaths }
}

type Page = { id: string; head: string; offset: number; rows: CommitRow[]; more: boolean }

// Bound pagination and detail lookups to native IDs. The renderer supplies no
// revision expression, Git pathspec, executable switch or command string.
export class RepositoryLog {
  private readonly pages = new Map<string, Page>()
  constructor(private readonly root: Root) {}
  clear() {
    this.pages.clear()
  }

  async list(cursor?: string): Promise<RepositoryHistory> {
    const previous = cursor === undefined ? undefined : this.pages.get(cursor)
    if (cursor !== undefined && !previous?.more) throw unsafeHistory()
    const read = await gitReader(this.root)
    const head = await currentHead(read)
    const id = randomUUID()
    if (previous && previous.head !== head) throw changed()
    if (!head) return { id, commits: [] }
    const offset = previous ? previous.offset + previous.rows.length : 0
    const rows = historyRows(
      await read([
        'log',
        '--no-notes',
        '--no-show-signature',
        '--no-decorate',
        '--no-color',
        '--date-order',
        '--format=%H%x00%P%x00%ct%x00%an%x00%s',
        '-z',
        '--skip=' + offset,
        '--max-count=' + (pageSize + 1),
        head,
        '--',
      ]),
    )
    const page = { id, head, offset, rows: rows.slice(0, pageSize), more: rows.length > pageSize }
    this.pages.set(id, page)
    if (this.pages.size > 64) this.pages.delete(this.pages.keys().next().value!)
    return { id, commits: structuredClone(page.rows), cursor: page.more ? id : undefined }
  }

  private row(id: string, index: number) {
    const row = Number.isSafeInteger(index) && index >= 0 ? this.pages.get(id)?.rows[index] : undefined
    if (!row) throw unsafeHistory()
    return row
  }

  async detail(id: string, index: number): Promise<RepositoryCommit> {
    const row = this.row(id, index)
    const read = await gitReader(this.root)
    const details = await read.bytes(deltaArgs(row.parents[0], row.head))
    const body = await read([
      'log',
      '--no-notes',
      '--no-show-signature',
      '-1',
      '--format=%b',
      row.head,
      '--',
    ])
    return { ...structuredClone(row), body: safeText(body, 14000), ...deltaFiles(details) }
  }

  async patch(id: string, index: number, path: string) {
    const row = this.row(id, index)
    const read = await gitReader(this.root)
    const details = deltaFiles(await read.bytes(deltaArgs(row.parents[0], row.head)))
    if (!details.files.some((f) => f.path === path)) throw unsafeHistory()
    return read(deltaArgs(row.parents[0], row.head, path))
  }
}

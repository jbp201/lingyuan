import type { GitReviewFile } from '../../../src/code/contracts'
import { decodeFile, sourceBytes } from '../../../src/code/files'
import { compareRevision, type RestoreBlock } from '../../../src/code/timeline'
import { pickedResult } from '../../../src/code/hunks/choice'
import { digest, readDisk } from '../disk'
import { changed, type Repository } from '../git-policy'
import { canonical, checkAttributes, reviewFiles, type IndexEdit } from '../git-files'
import { validOid } from '../git'

export type FrozenHunks = { blocks: RestoreBlock[]; proof: string }
const whole = () => Error('此文件涉及新增、删除、文件模式或行尾格式变化。请返回后勾选整个文件审阅。')
const invalid = () => Error('请选择本次审阅中的改动块，或重新读取版本。')

function revisions(edit: IndexEdit, file: GitReviewFile, blobs: Map<string, Buffer>) {
  if (
    !edit.before ||
    !edit.after ||
    edit.before.mode !== edit.after.mode ||
    file.before === null ||
    file.after === null ||
    file.path !== edit.path
  )
    throw whole()
  const a = blobs.get(edit.before.oid),
    b = blobs.get(edit.after.oid)
  if (!a || !b) throw changed()
  const { bom, eol } = decodeFile(a)
  const format = { bom, eol }
  // Both sides must round-trip through the same representation. In particular
  // mixed EOLs and BOM changes must never silently normalize an unpicked line.
  if (!a.equals(sourceBytes(file.before, format)) || !b.equals(sourceBytes(file.after, format)))
    throw whole()
  return { before: file.before, after: file.after, format }
}

async function observation(repo: Repository, edit: IndexEdit) {
  const path = edit.path
  const flags = await repo.run(['ls-files', '-v', '-z', '--', path])
  if (!flags.equals(Buffer.from('H ' + path + '\0', 'utf8')))
    throw Error('此索引项使用特殊标记，请先在原 Git 工具中核对。')
  await checkAttributes(repo, [path], true)
  if (edit.version === undefined) await checkAttributes(repo, [path], false)
  const disk = await readDisk(repo.root, path)
  if (edit.version !== undefined && edit.version !== (disk?.document.version ?? null)) throw changed()
  return digest(
    JSON.stringify([repo.reader.binary, repo.reader.flags, disk?.proof, disk?.document.version]),
  )
}
export async function freezeHunks(
  repo: Repository,
  edit: IndexEdit,
  file: GitReviewFile,
  blobs: Map<string, Buffer>,
): Promise<FrozenHunks> {
  const { before, after } = revisions(edit, file, blobs)
  const proof = await observation(repo, edit)
  const diff = compareRevision(before, after)
  if (diff.whole || !diff.blocks.length) throw Error('无法在本次审阅中可靠分块，请返回后勾选整个文件。')
  // A partial operation is allowed only if combining every block reproduces
  // the exact approved full result, including a missing final newline.
  const all = new Set(diff.blocks.map((block) => block.id))
  if (pickedResult(file, diff.blocks, all).source !== after) throw changed()
  return { blocks: diff.blocks, proof }
}
export async function recheckHunks(repo: Repository, edit: IndexEdit, hunks: FrozenHunks) {
  if ((await observation(repo, edit)) !== hunks.proof) throw changed()
}
export async function makeHunks(
  repo: Repository,
  edit: IndexEdit,
  hunks: FrozenHunks,
  raw: Map<string, Buffer>,
  ids: number[] | undefined,
) {
  if (!Array.isArray(ids) || !ids.length || ids.length > hunks.blocks.length) throw invalid()
  const picked = new Set<number>()
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || id < 0 || hunks.blocks[id]?.id !== id || picked.has(id))
      throw invalid()
    picked.add(id)
  }
  await recheckHunks(repo, edit, hunks)
  const [file] = await reviewFiles(repo, [edit], raw)
  const { format } = revisions(edit, file, raw)
  const bytes = Buffer.from(sourceBytes(pickedResult(file, hunks.blocks, picked).source, format))
  const oid = await repo.line(['hash-object', '--no-filters', '--stdin'], { input: bytes })
  if (!validOid(oid) || oid === edit.before!.oid || !bytes.equals(canonical(bytes, oid))) throw changed()
  if (picked.size === hunks.blocks.length && oid !== edit.after!.oid) throw changed()
  const applied: IndexEdit = { ...edit, after: { mode: edit.before!.mode, oid } }
  // The unselected worktree version never becomes a stored object.
  return { edits: [applied], blobs: new Map([[oid, bytes]]), count: picked.size }
}

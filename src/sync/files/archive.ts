import { utf8 } from '../../code/files'
import type { Source } from '../../delivery/files'
import { digest } from '../../transfer/shared'
import { ZIP_LIMIT, type FileClaim } from './protocol'
import { describe, verifiedFiles } from './source'

// One ordinary ZIP containing exactly the reviewed UTF-8 files. Stable
// metadata lets a manual resume use the same chunks after an app restart.
// Stored entries keep both the wire and extraction budgets predictable.
export async function makeArchive(files: Source[]) {
  const { zipSync } = await import('fflate')
  const entries: Record<string, Uint8Array> = Object.create(null)
  for (const file of verifiedFiles(files)) entries[file.path] = utf8.encode(file.text)
  const bytes = zipSync(entries, { level: 0, mtime: new Date(1980, 0, 1) })
  if (!bytes.length || bytes.length > ZIP_LIMIT) throw Error('文件包超过本次接力的大小限制。')
  return bytes
}
export async function archiveProof(request: string, claim: FileClaim, bytes: Uint8Array) {
  const { thread, entry, offer } = claim
  return digest(
    utf8.encode(
      JSON.stringify([
        'ly-files-1',
        request,
        thread,
        entry,
        offer.id,
        offer.ticket,
        offer.count,
        offer.kind,
        offer.size,
        offer.until,
        await digest(bytes),
      ]),
    ),
  )
}
export async function inspectArchive(request: string, claim: FileClaim, proof: string, bytes: Uint8Array) {
  const { offer } = claim
  const invalid = () => Error('副本与所申请的版本不一致或传输不完整，请重新申请。')
  if (!bytes.length || bytes.length > ZIP_LIMIT || proof !== (await archiveProof(request, claim, bytes)))
    throw invalid()
  const { unzipSync } = await import('fflate')
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const names: string[] = []
  let size = 0
  try {
    const entries = unzipSync(bytes, {
      filter(item) {
        size += item.originalSize
        if (
          item.compression !== 0 ||
          item.attrs !== 0 ||
          item.originalSize !== item.size ||
          size > offer.size ||
          names.length >= offer.count ||
          item.name.endsWith('/')
        )
          throw invalid()
        names.push(item.name)
        return true
      },
    })
    if (size !== offer.size || names.length !== offer.count || Object.keys(entries).length !== names.length)
      throw invalid()
    const files = verifiedFiles(names.map((path) => ({ path, text: decoder.decode(entries[path]) })))
    const summary = describe(files)
    if (summary.size !== offer.size || summary.count !== offer.count || summary.kind !== offer.kind)
      throw invalid()
    // Reject extra data and ambiguous file records before offering this ZIP
    // for local export. No extraction to a directory is performed.
    const repacked = await makeArchive(files)
    if (repacked.length !== bytes.length || !bytes.every((v, i) => v === repacked[i])) throw invalid()
    return { files, bytes }
  } catch {
    throw invalid()
  }
}

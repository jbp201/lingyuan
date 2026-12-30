/** Inspect the top-level item metadata only. Never walk a directory or read
 * a dragged string, and never convert a directory into an attachment. */
export type DropKind = 'files' | 'folder' | 'mixed' | 'uncertain'
export function folderDropKind(transfer: DataTransfer): DropKind {
  const files = transfer.files
  const items = Array.from(transfer.items ?? []).filter((item) => item.kind === 'file')
  if (!items.length && !files.length) return 'files'
  let folders = 0
  let uncertain = false
  for (let i = 0; i < Math.max(files.length, items.length); i++) {
    const file = files[i]
    if (file?.webkitRelativePath) return 'mixed'
    try {
      const entry = items[i]?.webkitGetAsEntry?.()
      if (entry?.isDirectory) folders++
      else if (!entry?.isFile && (!file || !file.size)) uncertain = true
    } catch {
      uncertain = true
    }
  }
  if (folders) return folders === 1 && items.length === 1 && files.length === 1 ? 'folder' : 'mixed'
  return uncertain ? 'uncertain' : 'files'
}

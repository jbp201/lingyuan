import type { CodeState } from '../code/workspace'
import type { ProjectFile, WorkspaceProject } from '../code/contracts'
import { imageLimit, imageType, projectImage } from '../project-images/paths'
import { DOCUMENT_BYTES } from '../code/project-documents'
import {
  fileChoices,
  fileMatches,
  type FileChoice,
  type FileQuery,
  type Lines,
} from '../materials/mentions/project'
import type { Source } from '../materials/mentions/catalog'
import { parseLocation } from './lines'

export type Item = {
  image?: ProjectFile
  name: string
  path: string
  choice: FileChoice
  source: Source
  written?: { at: number; undone: boolean }
}
export type Folder = {
  path: string
  name: string
  folders: Map<string, Folder>
  files: Item[]
  count: number
  unsaved: number
}
export type Listing = ReturnType<typeof directory>
export type Filter = 'files' | 'images' | 'written' | 'draft'
export type Node = {
  entry?: Item
  folder?: Folder
  name: string
  path: string
  level: number
  open?: boolean
}
const order = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const branch = (name: string, path: string): Folder => ({
  name,
  path,
  folders: new Map(),
  files: [],
  count: 0,
  unsaved: 0,
})

// Image rows use the existing non-editable document search shape only
// inside the local browser. They never enter @ suggestions or text tools.
function imageRow(file: ProjectFile, project: WorkspaceProject): Source {
  const { path, size, modified } = file
  const basename = path.slice(path.lastIndexOf('/') + 1)
  return {
    key: 'image-' + path,
    name: path,
    group: '代码',
    content: '',
    time: modified,
    label: imageType(path).toUpperCase(),
    file: {
      path,
      basename,
      size,
      projectId: project.id,
      lease: project.lease,
      kind: 'document',
      filename: basename.normalize('NFKC').toLowerCase(),
      normalized: path.normalize('NFKC').toLowerCase(),
      rank: 1,
    },
  }
}

/** Use exactly the workspace picker metadata. No reads, automatic previews,
 * project-wide text search, or candidate paths synthesized from chat text. */
export function directory(state: CodeState, project: WorkspaceProject) {
  const root = branch('', '')
  const folders = new Map<string, Folder>()
  const files = new Map<string, Item>()
  const sources = fileChoices(state, project)
  const rasters = new Map<string, ProjectFile>()
  if (
    !state.opening &&
    project.kind === 'desktop' &&
    state.project?.id === project.id &&
    state.project.lease === project.lease
  )
    for (const file of state.images ?? []) {
      if (!projectImage(file.path) || file.size <= 0 || file.size > imageLimit) continue
      rasters.set(file.path, file)
      sources.push(imageRow(file, project))
    }
  for (const source of sources) {
    const choice = source.file
    if (
      !choice ||
      choice.kind === 'selection' ||
      files.has(choice.path) ||
      /[\p{Cf}\p{Cs}]/u.test(choice.path)
    )
      continue
    if (choice.kind === 'document' && (choice.size ?? 0) > DOCUMENT_BYTES) continue
    const name = choice.basename,
      path = choice.path
    const item: Item = { path, name, choice, source, image: rasters.get(path) }
    files.set(path, item)
    let parent = root
    const parts = path.split('/')
    const draft = Number(choice.kind === 'draft')
    for (const part of parts.slice(0, -1)) {
      const full = parent.path ? parent.path + '/' + part : part
      let child = parent.folders.get(part)
      if (!child) {
        child = branch(part, full)
        parent.folders.set(part, child)
        folders.set(full, child)
      }
      child.count++
      child.unsaved += draft
      parent = child
    }
    parent.files.push(item)
    root.unsaved += draft
    root.count++
  }
  // Titles may include prompts or files that are no longer in the picker.
  // Only retain history timestamps and undo markers for visible paths.
  for (const checkpoint of state.history) {
    if (checkpoint.pending || !Number.isFinite(checkpoint.at)) continue
    const undone = new Set(checkpoint.undonePaths)
    for (const path of checkpoint.paths) {
      const file = files.get(path)
      if (file && (!file.written || file.written.at < checkpoint.at))
        file.written = { at: checkpoint.at, undone: !!checkpoint.undone || undone.has(path) }
    }
  }
  const all = [...files.values()]
  const written = all
    .filter((f) => f.written)
    .sort((a, b) => b.written!.at - a.written!.at || order.compare(a.path, b.path))
  const draft = all.filter((f) => f.choice.kind === 'draft').sort((a, b) => order.compare(a.path, b.path))
  return {
    root,
    files,
    folders,
    all,
    images: all.filter((item) => item.image).sort((a, b) => order.compare(a.path, b.path)),
    written,
    draft,
    truncated: state.truncated || state.documentsTruncated || state.imagesTruncated,
  }
}

export function parents(path: string) {
  const parts = path.split('/')
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'))
}
export function listing(tree: Listing, filter: Filter, expanded: Set<string>, query: FileQuery): Node[] {
  if (query.invalid) return []
  if (filter !== 'files' || query.term) {
    const base = filter === 'files' ? tree.all : tree[filter]
    const rows = query.term
      ? fileMatches(
          base.filter((f) => !query.lines || !f.image).map((f) => f.source),
          query,
        ).map((s) => tree.files.get(s.file!.path)!)
      : base
    return rows.map((entry) => ({ entry, path: entry.path, name: entry.name, level: 0 }))
  }
  const nodes: Node[] = []
  function visit(folder: Folder, level: number) {
    const groups = [...folder.folders.values()].sort((a, b) => order.compare(a.name, b.name))
    for (const dir of groups) {
      const open = expanded.has(dir.path)
      nodes.push({ folder: dir, path: dir.path, name: dir.name, level, open })
      if (open) visit(dir, level + 1)
    }
    for (const entry of [...folder.files].sort((a, b) => order.compare(a.name, b.name)))
      nodes.push({ entry, path: entry.path, name: entry.name, level })
  }
  visit(tree.root, 0)
  return nodes
}

/** A caller may supply a relative path with an optional source range.
 * It is a request to focus an exact existing item, never a path grant. */
export function initialTarget(
  request: string,
  tree: Listing,
): { entry?: Item; folder?: Folder; lines?: Lines } | undefined {
  if (!request || request.length > 628 || /^[\\/]/.test(request)) return
  const raw = request.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
  if (tree.files.has(raw)) return { entry: tree.files.get(raw) }
  const folder = tree.folders.get(raw.replace(/\/$/, ''))
  if (folder) return { folder }
  const m = /^(.+)[#:]([Ll]?\d+(?:[-–][Ll]?\d+)?)$/u.exec(raw)
  if (!m) return
  const entry = tree.files.get(m[1])
  const lines = parseLocation(m[2])
  if (entry && !entry.image && lines) return { entry, lines }
}

import type { Attachment } from '../../core/types'
import { documentKind, projectDocument } from '../../code/project-documents'
import type { CodeSelection, WorkspaceProject } from '../../code/contracts'
import type { BufferTab, CodeState, CodeWorkspace } from '../../code/workspace'
import { FILE_BYTES, relativeName, validateText } from '../../code/files'
import {
  indexSource,
  lineTag,
  MAX_CONTEXT_CHARS,
  MAX_CONTEXT_PARTS,
  matchesEditor,
} from '../../code/context-parts'
import { snapshotText } from '../text'
import type { Source } from './catalog'

export type FileChoice = {
  projectId: string
  lease: string
  path: string
  basename: string
  normalized: string
  filename: string
  rank: number
  size?: number
  kind: 'saved' | 'draft' | 'selection' | 'document'
  tabOnly?: boolean
  position?: string
}
export type Lines = { from: number; to: number }
export type FileQuery = { term: string; lines?: Lines; invalid?: boolean }
export type ProjectQuote = {
  document?: import('./document').DocumentSource
  path: string
  source: string
  lines: number
  first: Lines
  file: Attachment
  note?: string
  limited?: boolean
  portion?: (from: number, to: number) => Attachment
  verify: () => Promise<void>
  projectId: string
}
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)+/, '')
const changed = () => new Error('项目、路径或文件内容已变化，请重新选择并核对。')
const tooLarge = () => new Error('一次代码引用最多 24,000 字符。请缩小行号范围或在编程台选择片段。')
const dirty = (tab?: BufferTab) => !!tab && (!tab.base || tab.text !== tab.base.text)
const blocked =
  /(?:^|\/)(?:\.envrc|\.gitconfig|\.pgpass|\.curlrc|\.dockercfg|\.kubeconfig|\.secrets?(?:\..*)?|(?:passwords?|passwd|tokens?|private[-_]?key|api[-_]?key)(?:\..*)?|[^/]+\.(?:p8|ppk|jceks|kdb|gpg|asc|crt|der|p7b|p7c))($|\/)/i

/** Metadata is not authorization. The workspace bridge verifies the root,
 * file type, size and link constraints again on an explicit read. */
export function allowedPath(path: string) {
  try {
    return relativeName(path) === path && !blocked.test(path)
  } catch {
    return false
  }
}
const position = (s: CodeSelection) => [s.fromLine, s.fromColumn, s.toLine, s.toColumn].join('.')

export function fileQuery(input: string): FileQuery {
  const term = normalize(input)
    .trim()
    .replace(/^["“]/, '')
    .replace(/["”](?=$|[:#])/, '')
  const hit = /(?:#l?|:l?)(\d{0,9})(?:[-–](?:l)?(\d{0,9}))?$/i.exec(term)
  if (!hit || !hit.index || (!hit[1] && hit[0] === '#')) return { term }
  const from = Number(hit[1]),
    to = Number(hit[2] ?? hit[1])
  return {
    term: term.slice(0, hit.index),
    ...(from >= 1 && to >= from ? { lines: { from, to } } : { invalid: true }),
  }
}

export function fileChoices(
  state: CodeState,
  project: WorkspaceProject,
  selection?: CodeSelection,
  tabOnly = false,
): Source[] {
  if (state.opening || state.project?.lease !== project.lease || state.project.id !== project.id) return []
  const rows: Source[] = []
  const tabs = new Map(state.tabs.map((tab) => [tab.path, tab]))
  const drafts = new Set(state.tabs.filter(dirty).map((tab) => tab.path.toLowerCase()))
  const seen = new Set<string>()
  function add(path: string, time: number, size?: number, pick?: CodeSelection) {
    if (!allowedPath(path) || (size !== undefined && size > FILE_BYTES)) return
    const tab = tabs.get(path)
    const draft = dirty(tab)
    const kind = pick ? 'selection' : draft ? 'draft' : 'saved'
    const label = pick
      ? draft
        ? '未保存选段'
        : '编辑器选段'
      : draft
        ? '未保存草稿'
        : tabOnly
          ? '编程台标签'
          : project.kind === 'desktop'
            ? '磁盘文件'
            : '内置项目'
    const basename = path.slice(path.lastIndexOf('/') + 1)
    const file: FileChoice = {
      projectId: project.id,
      lease: project.lease,
      path,
      basename,
      kind,
      tabOnly,
      normalized: normalize(path),
      filename: normalize(basename),
      rank: pick ? 9 : path === state.active ? 7 : draft ? 6 : tab ? 4 : 0,
      size: draft || pick ? undefined : size,
      position: pick ? position(pick) : undefined,
    }
    // No snippets or body matching here, even for an already-open tab.
    rows.push({
      key: 'project-' + kind + '-' + path,
      name: path,
      group: '代码',
      content: '',
      time,
      label: pick ? label + ' · ' + lineTag(pick) : label,
      file,
    })
  }
  if (selection && selection.text.length && tabs.has(selection.path))
    add(selection.path, 0, undefined, selection)
  if (tabOnly) {
    for (const tab of tabs.values()) add(tab.path, 0, tab.base?.size)
    return rows
  }
  if (project.kind === 'desktop') {
    for (const f of state.documents ?? []) {
      const path = f.path
      if (!projectDocument(path) || blocked.test(path)) continue
      const basename = path.slice(path.lastIndexOf('/') + 1)
      rows.push({
        key: 'document-' + path,
        name: path,
        group: '代码',
        content: '',
        time: f.modified,
        label: documentKind(path),
        file: {
          path,
          basename,
          kind: 'document',
          projectId: project.id,
          lease: project.lease,
          size: f.size,
          normalized: normalize(path),
          filename: normalize(basename),
          rank: 1,
        },
      })
    }
  }
  for (const f of state.files) {
    if (seen.has(f.path)) continue
    if (drafts.has(f.path.toLowerCase()) && !dirty(tabs.get(f.path))) continue
    seen.add(f.path)
    add(f.path, f.modified, f.size)
  }
  for (const tab of tabs.values()) if (dirty(tab) && !seen.has(tab.path)) add(tab.path, 0)
  return rows
}

export function fileMatches(rows: Source[], query: FileQuery) {
  const words = query.term.split(/\s+/u).filter(Boolean)
  const matches: Array<{ item: Source; weight: number }> = []
  for (const item of rows) {
    const f = item.file
    if (!f || ((query.lines || query.invalid) && f.kind === 'selection')) continue
    let weight = f.rank
    for (const word of words) {
      if (f.normalized === word) weight += 128
      else if (f.filename === word) weight += 110
      else if (f.filename.startsWith(word)) weight += 86
      else if (f.normalized.startsWith(word)) weight += 74
      else if (f.normalized.includes('/' + word)) weight += 65
      else if (f.filename.includes(word)) weight += 58
      else if (f.normalized.includes(word)) weight += 45
      else {
        weight = -1
        break
      }
    }
    if (weight >= 0) matches.push({ item, weight })
  }
  return matches
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        a.item.name.length - b.item.name.length ||
        a.item.name.localeCompare(b.item.name),
    )
    .map((v) => v.item)
}

const clipped = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/u, '')
function material(choice: FileChoice, text: string, tag: string, source: string, excerpt: boolean) {
  if (!text.trim()) throw Error('这一范围内只有空白，请重新选择行号。')
  if (text.length > MAX_CONTEXT_CHARS) throw tooLarge()
  const { path } = choice
  const short =
    path.length > 128 ? clipped(path, 38) + '…' + path.slice(-85).replace(/^[\uDC00-\uDFFF]/u, '') : path
  const name = [short, tag, source].filter(Boolean).join(' · ')
  return {
    ...snapshotText({ id: 'project-text', name, text, size: 0, kind: 'file', excerpt }),
    reuse: false,
    source: tag || 'full',
  }
}

/** A receipt contains one selected snapshot, never a project-wide read grant. */
export async function readChoice(
  work: CodeWorkspace,
  choice: FileChoice,
  query: FileQuery,
  check: () => void,
): Promise<ProjectQuote> {
  if (query.invalid) throw Error('请补全有效行号，例如 app.ts:8-16。')
  if (choice.kind === 'document') {
    if (blocked.test(choice.path)) throw changed()
    const { documentQuote } = await import('./document')
    return documentQuote(work, choice, query, check)
  }
  const { lease, path, projectId } = choice
  const valid = () => {
    check()
    if (work.getState().opening || work.assertCurrent(lease).id !== projectId || !allowedPath(path))
      throw changed()
  }
  const active = () => work.getState().tabs.find((tab) => tab.path === path)
  const hasDraft = () =>
    work.getState().tabs.some((tab) => tab.path.toLowerCase() === path.toLowerCase() && dirty(tab))
  valid()
  const current = active()
  if (choice.kind === 'selection') {
    const pick = work.codeSelection
    if (
      !current ||
      !pick ||
      pick.path !== path ||
      position(pick) !== choice.position ||
      query.lines ||
      !matchesEditor({ ...pick, kind: 'code' }, current)
    )
      throw changed()
    const source = pick.dirty ? '未保存选段' : '编辑器选段'
    const file = material(choice, pick.text, lineTag(pick), source, true)
    return {
      path,
      projectId,
      source,
      file,
      first: { from: pick.fromLine, to: pick.toLine },
      lines: 0,
      note: '只使用编辑器中选中的文字。需要整行时请改选同名项目文件。',
      verify: async () => {
        valid()
        const next = work.codeSelection
        if (
          !next ||
          next.path !== path ||
          position(next) !== choice.position ||
          next.text !== pick.text ||
          active()?.text !== current.text ||
          next.dirty !== pick.dirty
        )
          throw changed()
      },
    }
  }
  const draft = choice.kind === 'draft'
  const editor = draft || choice.tabOnly
  if (editor && !current) throw changed()
  if (dirty(current) !== draft || (!draft && hasDraft())) throw changed()
  const disk = editor ? undefined : await work.read(path, lease)
  valid()
  if (dirty(active()) !== draft || (!draft && hasDraft()) || (disk && disk.path !== path)) throw changed()
  const text = editor ? current!.text : disk!.text
  validateText(text)
  if (!text.trim()) throw Error('这个文件没有可引用的文字。')
  const source = draft
    ? '未保存草稿'
    : choice.tabOnly
      ? '编程台标签'
      : work.project?.kind === 'desktop'
        ? '磁盘文件'
        : '内置项目'
  const index = indexSource({ path, text }, draft)
  const lines = index.count - (text.endsWith('\n') ? 1 : 0)
  const portion = (from: number, to: number) => {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > lines)
      throw Error('请输入 1 到 ' + lines + ' 之间的行号，结束行不能小于起始行。')
    const all = from === 1 && to === lines
    const part = index.lines(from, all ? index.count : to)
    return material(
      choice,
      part.text,
      all ? '全文' : 'L' + from + (from === to ? '' : '–' + to),
      source,
      !all,
    )
  }
  const limited = !query.lines && text.length > MAX_CONTEXT_CHARS
  let first = query.lines ?? { from: 1, to: lines }
  let file: Attachment
  if (limited) {
    const start = text.search(/\S/u)
    const before = text.lastIndexOf('\n', start)
    let from = 1
    for (let i = text.indexOf('\n'); i >= 0 && i < start; i = text.indexOf('\n', i + 1)) from++
    let end = before + 1,
      to = from - 1
    while (to < Math.min(lines, from + 119)) {
      const next = text.indexOf('\n', end)
      if ((next < 0 ? text.length : next) - before - 1 > MAX_CONTEXT_CHARS) break
      to++
      if (next < 0) break
      end = next + 1
    }
    first = { from, to: Math.max(from, to) }
    file =
      to < from
        ? material(
            choice,
            clipped(text.slice(before + 1), MAX_CONTEXT_CHARS),
            'L' + from + ' 前段',
            source,
            true,
          )
        : portion(first.from, first.to)
  } else file = portion(first.from, first.to)
  const note = [
    draft
      ? '取自编辑器中尚未保存的内容，不会改动项目文件。'
      : choice.tabOnly
        ? '使用已打开的编辑器内容，不另读磁盘。'
        : current?.base && current.base.version !== disk?.version
          ? '文件在编辑器外有更新，下面是当前已保存的内容。'
          : '',
    limited ? '文件较长，已选取开头一段。可按原文件行号调整。' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    path,
    projectId,
    source,
    lines,
    first,
    file,
    note,
    limited,
    portion,
    verify: async () => {
      valid()
      if (editor) {
        const next = active()
        if (
          !next ||
          dirty(next) !== draft ||
          next.base?.version !== current?.base?.version ||
          next.text !== text
        )
          throw changed()
      } else {
        const next = await work.read(path, lease)
        valid()
        if (next.version !== disk?.version || next.text !== text || hasDraft()) throw changed()
      }
    },
  }
}

/** A stable opaque source ID lets the existing attachment list deduplicate
 * repeated selections. Never place a project lease or absolute path in chat. */
export async function codeMaterial(
  quote: ProjectQuote,
  view: Attachment,
  value: Attachment,
  inline: boolean,
  attachments: () => Attachment[],
) {
  const text = value.text || ''
  if (!text.trim() || text.length > MAX_CONTEXT_CHARS) throw tooLarge()
  const seed = JSON.stringify([quote.projectId, quote.path, view.source, view.text === text ? '' : text])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed))
  const id =
    'lyc_' +
    Array.from(new Uint8Array(digest).slice(0, 16), (c) => c.toString(16).padStart(2, '0')).join('')
  await quote.verify()
  const name =
    view.text !== text && view.name === value.name
      ? value.name.replace(' · 全文 · ', ' · 摘录 · ')
      : value.name
  if (!inline) {
    const other = attachments().filter((a) => a.id.startsWith('lyc_') && a.id !== id)
    if (other.length >= MAX_CONTEXT_PARTS) throw Error('一次最多引用 8 份项目摘录。')
    const available = MAX_CONTEXT_CHARS - other.reduce((n, f) => n + (f.text?.length ?? 0), 0)
    if (text.length > available)
      throw Error('项目摘录还可加入 ' + Math.max(0, available) + ' 字符，请缩小选段或移除已有摘录。')
    const old = attachments().find((a) => a.id === id)
    if (old && (old.text !== value.text || old.name !== name))
      throw Error('草稿中已有同一范围的不同副本，请核对并移除旧版后再加入。')
  }
  return { ...value, id, name }
}

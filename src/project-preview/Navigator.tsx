import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  LoaderCircle,
  Presentation,
  Search,
  X,
} from 'lucide-react'
import { fileQuery, type Lines } from '../materials/mentions/project'
import { formatBytes } from '../shared/lan'
import { IconButton } from '../ui/primitives'
import { listing, parents, type Filter, type Item, type Listing, type Node } from './directory'
import { numbered } from './lines'

const sections: Record<Filter, string> = {
  files: '目录',
  images: '图片',
  written: '最近写入',
  draft: '未保存',
}
const batch = 120
function when(at: number) {
  const time = new Date(at)
  if (!Number.isFinite(time.getTime())) return ''
  return time.toDateString() === new Date().toDateString()
    ? time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : time.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
function glyph(item: Item) {
  if (item.image) return FileImage
  if (/\.xlsx$/i.test(item.path)) return FileSpreadsheet
  if (/\.pptx$/i.test(item.path)) return Presentation
  if (item.choice.kind === 'document' || /\.(?:md|markdown|txt|csv|log|tsv)$/i.test(item.path))
    return FileText
  return FileCode2
}
export type Focus = { path: string; folder?: boolean }
export default function Navigator({
  tree,
  active,
  pending,
  reveal,
  open,
  hidden,
  busy,
}: {
  tree: Listing
  active?: string
  pending?: string
  reveal?: Focus
  open: (entry: Item, lines?: Lines) => void
  hidden: boolean
  busy: boolean
}) {
  const [mode, select] = useState<Filter>('files')
  const [term, query] = useState('')
  const [expanded, setExpanded] = useState(new Set<string>())
  const [path, locate] = useState('')
  const region = useRef<HTMLDivElement>(null)
  const previous = useRef(active)
  const search = useRef<HTMLInputElement>(null)
  const target = useMemo(() => fileQuery(term), [term])
  const nodes = useMemo(() => listing(tree, mode, expanded, target), [tree, mode, expanded, target])
  const index = Math.max(
    0,
    nodes.findIndex((item) => item.path === path),
  )
  const offset = Math.floor(index / batch) * batch
  const flat = !!target.term || mode !== 'files'
  const counts = {
    files: tree.all.length,
    images: tree.images.length,
    written: tree.written.length,
    draft: tree.draft.length,
  }
  function reset(text: string, section: Filter) {
    locate('')
    query(text)
    select(section)
    if (region.current) region.current.scrollTop = 0
  }
  function focus(row: number, move = true) {
    const node = nodes[row]
    if (!node) return
    locate(node.path)
    if (!move) return
    requestAnimationFrame(() => {
      const el = region.current?.querySelector<HTMLButtonElement>('[data-ref="' + row + '"]')
      el?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'nearest' })
    })
  }
  useLayoutEffect(() => {
    if (!reveal) return
    reset('', 'files')
    const branch = parents(reveal.path)
    if (reveal.folder) branch.push(reveal.path)
    setExpanded((before) => new Set([...before, ...branch]))
    locate(reveal.path)
  }, [reveal])
  useLayoutEffect(() => {
    if (previous.current === active) return
    previous.current = active
    if (!active) return
    // Switching a preview should reveal it in the tree without erasing
    // the user's current directory filter or navigation search.
    if (flat) {
      if (nodes.some((item) => item.path === active)) locate(active)
      return
    }
    const folders = parents(active)
    setExpanded((before) =>
      folders.every((name) => before.has(name)) ? before : new Set([...before, ...folders]),
    )
    locate(active)
  }, [active, flat, nodes])
  useLayoutEffect(() => {
    if (hidden) return
    const row = region.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')
    if (row && (reveal?.path === path || path === active)) row.scrollIntoView({ block: 'nearest' })
  }, [hidden, path, reveal, offset, active, nodes])
  function toggle(item: Node, state = !item.open) {
    locate(item.path)
    if (!item.folder) return
    const fresh = new Set(expanded)
    if (state) fresh.add(item.path)
    else fresh.delete(item.path)
    setExpanded(fresh)
  }
  function activate(item: Node) {
    locate(item.path)
    if (item.folder) toggle(item)
    else if (item.entry && !busy) open(item.entry, target.lines)
  }
  function move(event: KeyboardEvent, node: Node, n: number) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    switch (event.key) {
      case 'ArrowDown':
        focus(n + 1)
        break
      case 'ArrowUp':
        focus(n - 1)
        break
      case 'Home':
        focus(0)
        break
      case 'End':
        focus(nodes.length - 1)
        break
      case 'ArrowRight':
        if (node.folder && !node.open) toggle(node, true)
        else if (node.folder) focus(n + 1)
        break
      case 'ArrowLeft': {
        if (node.open) toggle(node, false)
        else if (!flat) focus(nodes.findIndex((v) => v.path === parents(node.path).at(-1)))
        break
      }
      case 'Escape':
        search.current?.focus()
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
  }
  const empty = target.invalid
    ? '请补全有效的行号范围。'
    : term
      ? '没有匹配的路径。'
      : mode === 'draft'
        ? '没有未保存的文件。'
        : mode === 'written'
          ? '没有仍可查看的写入记录。'
          : '没有可预览的文件。'
  return (
    <section className="lypf-nav" aria-label="项目目录" hidden={hidden}>
      <div className="lypf-search">
        <Search size={15} aria-hidden />
        <input
          type="search"
          ref={search}
          maxLength={638}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="查找项目文件"
          placeholder="查找文件或路径"
          value={term}
          onChange={(e) => reset(e.currentTarget.value, mode)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Enter' && term && nodes.length === 1) activate(nodes[0])
              else focus(0)
            } else if (e.key === 'Escape' && term) {
              e.preventDefault()
              e.stopPropagation()
              reset('', mode)
            }
          }}
        />
        {!!term && (
          <IconButton
            label="清除文件搜索"
            icon={X}
            size={14}
            onClick={() => {
              reset('', mode)
              search.current?.focus()
            }}
          />
        )}
      </div>
      <div className="lypf-sections" role="group" aria-label="文件列表">
        {(Object.keys(sections) as Filter[])
          .filter((id) => id !== 'images' || counts.images || mode === 'images')
          .map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === mode}
              title={sections[id] + ' · ' + counts[id]}
              aria-label={sections[id]}
              onClick={() => reset(term, id)}
            >
              {sections[id]}
              {id === 'draft' && !!counts.draft && <i aria-hidden />}
            </button>
          ))}
      </div>
      {target.lines && <small className="lypf-hint">定位 {numbered(target.lines)}</small>}
      <div className="lypf-list" role="tree" aria-label={sections[mode]} ref={region}>
        {nodes.slice(offset, offset + batch).map((node, n) => {
          const i = offset + n
          const item = node.entry,
            folder = node.folder
          const file = item?.choice
          const badge = folder?.unsaved || file?.kind === 'draft'
          const recent = mode === 'written' && item?.written
          const selected = !!item && active === node.path
          const Icon = item ? glyph(item) : node.open ? FolderOpen : Folder
          const info = recent
            ? (recent.undone ? '已撤销 · ' : '') + when(recent.at)
            : folder
              ? String(folder.count)
              : badge
                ? '草稿'
                : file?.kind === 'document'
                  ? item?.source.label
                  : undefined
          const size = file?.size !== undefined ? formatBytes(file.size) : ''
          const full = [
            node.path,
            item?.source.label,
            size,
            recent && new Date(recent.at).toLocaleString('zh-CN'),
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <button
              key={(item ? 'file:' : 'dir:') + node.path}
              className="lypf-item"
              role="treeitem"
              type="button"
              data-ref={i}
              data-kind={file?.kind ?? 'folder'}
              style={{ paddingInlineStart: 9 + Math.min(node.level, 6) * 12 }}
              title={full}
              aria-level={node.level + 1}
              aria-label={node.path + (badge ? '，有未保存内容' : '')}
              tabIndex={index === i ? 0 : -1}
              aria-expanded={folder ? !!node.open : undefined}
              aria-selected={selected}
              onFocus={() => locate(node.path)}
              onClick={() => activate(node)}
              onKeyDown={(e) => move(e, node, i)}
            >
              {!flat && (
                <span className="lypf-arrow">
                  {folder && (node.open ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
                </span>
              )}
              {item && node.path === pending ? (
                <LoaderCircle size={16} className="lypf-spin" />
              ) : (
                <Icon size={16} strokeWidth={1.8} />
              )}
              <span className="lypf-filename">
                <b dir="auto">{node.name}</b>
                {flat && item && (
                  <small dir="ltr">
                    {node.path.includes('/')
                      ? node.path.slice(0, node.path.lastIndexOf('/'))
                      : '项目根目录'}
                  </small>
                )}
              </span>
              {!!badge && <i className="lypf-dirty" aria-hidden />}
              {info && <small>{info}</small>}
              {selected && !info && <Check size={13} />}
            </button>
          )
        })}
        {!nodes.length && (
          <div className="lypf-empty" role="status">
            <span>{empty}</span>
            {!!term && (
              <button className="text-btn" onClick={() => reset('', mode)}>
                清除搜索
              </button>
            )}
          </div>
        )}
      </div>
      <footer className="lypf-nav-foot">
        {!flat && expanded.size > 0 && (
          <button
            className="text-btn"
            onClick={() => {
              setExpanded(new Set())
              locate('')
            }}
          >
            折叠
          </button>
        )}
        <span>
          {nodes.length > batch
            ? offset + 1 + '–' + Math.min(nodes.length, offset + batch) + ' / ' + nodes.length
            : flat
              ? nodes.length + ' 项'
              : tree.all.length + ' 个文件'}
        </span>
        {nodes.length > batch && (
          <>
            <IconButton
              label="上一组文件"
              icon={ChevronLeft}
              size={15}
              disabled={offset === 0}
              onClick={() => focus(Math.max(0, offset - batch))}
            />
            <IconButton
              label="下一组文件"
              icon={ChevronRight}
              size={15}
              disabled={offset + batch >= nodes.length}
              onClick={() => focus(offset + batch)}
            />
          </>
        )}
        {tree.truncated && (
          <span className="lypf-caution" title="文件夹清单已达上限，只展示部分文件。">
            清单不全
          </span>
        )}
      </footer>
    </section>
  )
}

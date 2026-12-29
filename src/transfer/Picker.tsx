import { useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  BookOpenCheck,
  ChartColumn,
  Check,
  FileArchive,
  FileText,
  FileUp,
  Network,
  NotebookPen,
  PanelsTopLeft,
  RefreshCw,
  ScrollText,
  Search,
  X,
} from 'lucide-react'
import { accept } from './archive'
import type { Archive, Kind, Mode, Selection } from './contracts'
import type { Project } from '../core/types'
import { extensions, formatLabel, kinds, labels, sizeText } from './shared'

export type Flow = Mode | 'restore'
export const modeNames: Record<Flow, string> = {
  delivery: '交付成果',
  migration: '设备迁移',
  restore: '恢复文件',
}
const icons = {
  document: FileText,
  sheet: ChartColumn,
  pdf: ScrollText,
  slides: PanelsTopLeft,
  research: BookOpen,
  board: Network,
  note: NotebookPen,
  reading: BookOpenCheck,
}
const tones = {
  document: 'blue',
  sheet: 'teal',
  pdf: 'rose',
  slides: 'amber',
  research: 'violet',
  board: '',
  note: 'green',
  reading: 'blue',
}
export function Icon({ kind }: { kind: Kind }) {
  const Glyph = icons[kind]
  return (
    <span className={'tone row-icon ' + tones[kind]} aria-hidden>
      <Glyph size={18} strokeWidth={1.85} />
    </span>
  )
}
export function changeSet(old: Set<string>, keys: string[], add: boolean) {
  const next = new Set(old)
  for (const key of keys)
    if (add) next.add(key)
    else next.delete(key)
  return next
}
export function FilePicker({
  archive,
  read,
  clear,
}: {
  archive?: Archive
  read: (file: File) => void
  clear: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [hover, drag] = useState(false)
  const choose = (entry?: File) => {
    if (entry) read(entry)
  }
  return (
    <>
      <input
        hidden
        ref={input}
        type="file"
        accept={accept}
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {archive ? (
        <div className="lypack-current">
          <span className="tone row-icon">
            <FileArchive size={18} />
          </span>
          <div className="row-data">
            <strong>{archive.name}</strong>
            <small>
              {archive.mode === 'legacy'
                ? '普通 ZIP'
                : archive.mode === 'single'
                  ? '单份作品'
                  : archive.mode === 'migration'
                    ? '灵元迁移包'
                    : '通用交付包'}
              {' · '}
              {sizeText(archive.bytes.length)} · {archive.entries.length} 项
            </small>
          </div>
          <button className="text-btn" onClick={() => input.current?.click()}>
            更换
          </button>
          <button className="icon-btn" aria-label="移除文件" onClick={clear}>
            <X size={16} />
          </button>
        </div>
      ) : (
        <button
          className="lypack-drop"
          data-over={hover}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            drag(true)
          }}
          onDragLeave={() => drag(false)}
          onDrop={(e) => {
            e.preventDefault()
            drag(false)
            choose(e.dataTransfer.files[0])
          }}
        >
          <span className="lypack-upload">
            <FileUp size={30} />
          </span>
          <strong>选择本机成果包</strong>
          <span>ZIP、.lywork、.lyboard 或 .lyreading，最多 128 MB</span>
          <span className="btn sm">浏览文件</span>
        </button>
      )}
      {archive && archive.skipped.length > 0 && (
        <details className="lypack-note">
          <summary>{archive.skipped.length} 个不支持的文件已跳过</summary>
          {archive.skipped.slice(0, 15).map((path, i) => (
            <p key={i}>{path}</p>
          ))}
        </details>
      )}
    </>
  )
}

interface Props {
  flow: Flow
  items: readonly Selection[]
  chosen: Set<string>
  set: (items: Set<string>) => void
  projects?: readonly Project[]
  reload?: () => void
}
export function Picker({ flow, items, chosen, set, projects, reload }: Props) {
  const [query, find] = useState('')
  const [category, filter] = useState<Kind | 'all' | 'selected'>('all')
  const [project, assign] = useState('')
  const [limit, expand] = useState(100)
  const counts = useMemo(() => {
    const result = new Map<Kind, number>()
    for (const row of items) result.set(row.kind, (result.get(row.kind) || 0) + 1)
    return result
  }, [items])
  const visible = useMemo(() => {
    const text = query.trim().normalize('NFKC').toLowerCase()
    return items.filter((row) => {
      if (category === 'selected' && !chosen.has(row.key)) return false
      if (category !== 'all' && category !== 'selected' && row.kind !== category) return false
      if (category === 'note' && project && row.project !== project) return false
      return (
        !text ||
        [
          row.title,
          row.detail,
          labels[row.kind],
          flow === 'restore' ? '' : extensions(row.kind, flow).join(' '),
        ].some((value) => value?.normalize('NFKC').toLowerCase().includes(text))
      )
    })
  }, [query, category, project, items, chosen, flow])
  const all = !!visible.length && visible.every((i) => chosen.has(i.key))
  const categories = ['all', ...kinds.filter((kind) => counts.has(kind)), 'selected'] as const
  return (
    <div className="lypack-picker">
      <div className="row">
        <label className="search-box">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => find(e.target.value)}
            placeholder="按名称或格式搜索"
            aria-label="搜索作品"
          />
        </label>
        {reload && (
          <button title="刷新作品" className="icon-btn" aria-label="刷新作品" onClick={reload}>
            <RefreshCw size={16} />
          </button>
        )}
      </div>
      <div className="categories">
        {categories.map((kind) => (
          <button
            key={kind}
            data-active={category === kind}
            onClick={() => {
              filter(kind)
              expand(100)
            }}
          >
            {kind === 'all' ? '全部' : kind === 'selected' ? '已选 ' + chosen.size : labels[kind]}
          </button>
        ))}
      </div>
      {category === 'note' && !!projects?.length && flow !== 'restore' && (
        <label className="field">
          <select aria-label="筛选关联项目" value={project} onChange={(e) => assign(e.target.value)}>
            <option value="">全部项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="row spread lypack-count">
        <span>当前列表 · {visible.length} 项</span>
        <button
          className="text-btn"
          disabled={!visible.length}
          onClick={() =>
            set(
              changeSet(
                chosen,
                visible.map((i) => i.key),
                !all,
              ),
            )
          }
        >
          {all ? '取消全选' : '全选当前列表'}
        </button>
      </div>
      <div className="lypack-rows">
        {visible.slice(0, limit).map((item) => {
          const selected = chosen.has(item.key)
          const caption =
            flow === 'restore'
              ? item.detail
              : [item.detail, item.updated ? new Date(item.updated).toLocaleDateString('zh-CN') : null]
                  .filter(Boolean)
                  .join(' · ')
          return (
            <label key={item.key} className="lypack-choice" data-selected={selected}>
              <input
                type="checkbox"
                checked={selected}
                aria-label={item.title}
                onChange={() => set(changeSet(chosen, [item.key], !selected))}
              />
              <span className="lypack-check">{selected && <Check size={14} strokeWidth={2.6} />}</span>
              <Icon kind={item.kind} />
              <span className="row-data">
                <strong title={item.title}>{item.title}</strong>
                {caption && <small title={caption}>{caption}</small>}
              </span>
              <span className="lypack-kind">
                {flow === 'restore' ? sizeText(item.bytes || 0) : formatLabel(item.kind, flow)}
              </span>
            </label>
          )
        })}
        {!visible.length && (
          <div className="lypack-placeholder">
            {items.length
              ? '没有符合条件的作品。'
              : '当前空间还没有可打包的作品。先创建一份文稿、白板或笔记，也可从本机恢复文件。'}
          </div>
        )}
      </div>
      {visible.length > limit && (
        <button className="text-btn" onClick={() => expand(limit + 100)}>
          显示更多
        </button>
      )}
    </div>
  )
}

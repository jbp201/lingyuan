import { useEffect, useId, useState } from 'react'
import {
  Archive,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Ellipsis,
  Folder,
  FolderOpen,
  Plus,
  Star,
} from 'lucide-react'
import { scope, ui, useUI, warn } from '../core/app'
import type { Thread } from '../core/types'
import { folderBusy } from '../core/workspace'
import { isDesktop } from '../platform'
import { chooseFolder, openFolder, visitThread } from './actions'
import {
  openFolders,
  requestFor,
  useFolderLibrary,
  useFolderState,
  useLibrary,
  type FolderRow,
} from './state'
import { FolderPicker } from './Picker'
import './folders.css'

export { chooseFolder } from './actions'
export { saveToFolder } from './delivery'
export { openFolders, useFolderState, type FolderOptions, type FolderRef } from './state'
export { ensureFolderReady } from '../core/workspace'

export function FolderButton({
  thread,
  projectId,
  compact,
  direct,
  className = '',
}: {
  thread?: Thread
  projectId?: string
  compact?: boolean
  direct?: boolean
  className?: string
}) {
  const { selected, active, pending, status } = useFolderState(thread)
  if (thread?.origin) return null
  const label = selected
    ? selected.name + (active ? ' · 已打开' : status === 'reopen' ? ' · 可重开' : ' · 需重新授权')
    : '选择项目文件夹'
  if (isDesktop && direct && !selected)
    return (
      <span className="lyf-split">
        <button
          type="button"
          className={'lyf-trigger ' + className}
          aria-label="选择项目文件夹"
          title="从电脑选择文件夹"
          disabled={pending}
          onClick={() => void chooseFolder({ threadId: thread?.id, projectId, intent: 'bind' })}
        >
          <FolderOpen size={16} />
          <span>项目文件夹</span>
        </button>
        <button
          type="button"
          aria-label="最近文件夹和内置项目"
          title="最近文件夹、内置项目与导入"
          className="lyf-dropdown"
          aria-haspopup="dialog"
          disabled={pending}
          onClick={() => openFolders({ threadId: thread?.id, projectId })}
        >
          <ChevronDown size={13} />
        </button>
      </span>
    )
  return (
    <button
      type="button"
      className={'lyf-trigger ' + className}
      data-ready={active}
      title={label}
      aria-label={label}
      disabled={pending}
      aria-haspopup="dialog"
      onClick={() => openFolders({ threadId: thread?.id, projectId })}
    >
      {active ? <FolderOpen size={16} /> : <Folder size={16} />}
      {!compact && <span>{selected?.name ?? '项目文件夹'}</span>}
      {!compact && <ChevronDown size={13} />}
    </button>
  )
}

type ListProps = { projectId?: string; onNavigate?: () => void }

function FolderBranch({
  row,
  projectId,
  selected,
  onNavigate,
  duplicate,
  pinned,
}: ListProps & {
  row: FolderRow
  selected: boolean
  duplicate: boolean
  pinned: boolean
}) {
  const current = useUI((s) => s.thread)
  const pending = useLibrary((s) => s.pending)
  const [expanded, expand] = useState(selected)
  const [limit, more] = useState(4)
  const target = useId()
  useEffect(() => {
    if (selected) expand(true)
  }, [selected, current])
  const threads = row.threads.filter((t) => !t.archived)
  const options = { folderId: row.id, projectId, onNavigate }
  const manage = () => openFolders({ ...options, intent: 'browse' })
  const create = () => {
    if (!row.available) return openFolders({ ...options, intent: 'new' })
    const request = requestFor({ ...options, intent: 'new' })
    void openFolder(request, row, 'new').catch((error) => {
      if (scope() === request.owner) {
        warn(error)
        openFolders({ ...options, intent: 'new' })
      }
    })
  }
  const hint = !row.available
    ? row.kind === 'desktop'
      ? '需重新授权'
      : '原项目不在本机'
    : duplicate
      ? row.location?.split(/[\\/]/).slice(-2, -1)[0] || row.id.slice(0, 6)
      : ''
  const shortlist = threads.slice(0, limit)
  const active = threads.find((item) => item.id === current)
  if (active && !shortlist.includes(active)) shortlist.splice(limit - 1, 1, active)
  return (
    <div className="lyf-branch" data-selected={selected}>
      <div className="lyf-branch-title">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={target}
          title={row.location || row.name}
          onClick={() => expand(!expanded)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              expand(e.key === 'ArrowRight')
            }
          }}
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {expanded ? <FolderOpen size={16} /> : <Folder size={16} />}
          <span className="lyf-ellipsis">{row.name}</span>
          {pinned && <Star size={12} aria-label="空间默认文件夹" />}
          {hint && <small>{hint}</small>}
          {!hint && <small>{threads.length}</small>}
        </button>
        <button
          type="button"
          className="lyf-branch-menu"
          title="管理文件夹"
          aria-label={'管理文件夹 ' + row.name}
          onClick={manage}
        >
          <Ellipsis size={15} />
        </button>
        <button
          type="button"
          disabled={pending}
          title="在此文件夹新建对话"
          aria-label={'在 ' + row.name + ' 新建对话'}
          onClick={create}
        >
          <Plus size={16} />
        </button>
      </div>
      <div id={target} className="lyf-children" hidden={!expanded}>
        {shortlist.map((thread) => (
          <button
            type="button"
            key={thread.id}
            aria-current={current === thread.id ? 'page' : undefined}
            title={thread.title}
            disabled={pending}
            onClick={() => void visitThread(row, thread.id, requestFor(options)).catch(warn)}
          >
            {folderBusy(thread) && <span className="lyf-dot" aria-label="有进行中的任务" />}
            <span className="lyf-ellipsis">{thread.title || '未命名对话'}</span>
          </button>
        ))}
        {threads.length > 4 && (
          <button
            type="button"
            className="lyf-less"
            onClick={() => more(limit >= threads.length ? 4 : limit + 8)}
          >
            {limit < threads.length ? '查看更多 · ' + (threads.length - limit) : '收起对话'}
          </button>
        )}
        {row.threads.length > threads.length && (
          <button type="button" className="lyf-less" onClick={manage}>
            <Archive size={13} /> 已归档 · {row.threads.length - threads.length}
          </button>
        )}
        {!row.threads.length && (
          <button type="button" className="lyf-less" onClick={manage}>
            <CodeXml size={14} /> {row.available ? '文件夹与编辑器' : '查看文件夹'}
          </button>
        )}
      </div>
    </div>
  )
}

export function FolderList({ projectId, onNavigate }: ListProps = {}) {
  const { rows, pinned, ready, issue } = useFolderLibrary(projectId)
  const { selected, pending } = useFolderState()
  const owner = useLibrary((s) => s.scope)
  const [limit, more] = useState(6)
  useEffect(() => more(6), [owner, projectId])
  const filtered = projectId
    ? rows.filter(
        (row) =>
          row.threads.length ||
          row.id === pinned?.id ||
          (row.id === selected?.id && ui().project === projectId),
      )
    : rows
  if (!filtered.length) {
    if (!ready && !issue) return null
    return (
      <button
        type="button"
        disabled={pending}
        className="lyf-empty-action"
        onClick={() => void chooseFolder({ projectId, onNavigate, intent: 'new' })}
      >
        <FolderOpen size={16} />
        {isDesktop ? '打开文件夹' : '打开项目'}
      </button>
    )
  }
  const page = filtered.slice(0, limit)
  const picked = filtered.find((row) => row.id === selected?.id)
  if (picked && !page.includes(picked)) page.splice(limit - 1, 1, picked)
  return (
    <div className="lyf-tree" role="group" aria-label="项目文件夹">
      {page.map((row) => (
        <FolderBranch
          key={row.id}
          row={row}
          onNavigate={onNavigate}
          projectId={projectId}
          selected={row.id === selected?.id}
          pinned={row.id === pinned?.id}
          duplicate={filtered.some((v) => v !== row && v.name === row.name)}
        />
      ))}
      <button
        type="button"
        className="lyf-empty-action"
        disabled={pending}
        onClick={() => void chooseFolder({ intent: 'new', projectId, onNavigate })}
      >
        <FolderOpen size={15} /> {isDesktop ? '打开其他文件夹' : '打开其他项目'}
      </button>
      {filtered.length > 6 && (
        <button
          className="lyf-more-folders"
          type="button"
          onClick={() => more(limit >= filtered.length ? 6 : limit + 10)}
        >
          {limit >= filtered.length ? '收起文件夹' : '更多文件夹 · ' + (filtered.length - limit)}
        </button>
      )}
    </div>
  )
}

export function FolderDialog() {
  const request = useLibrary((s) => s.request)
  return request ? <FolderPicker key={request.key} request={request} /> : null
}

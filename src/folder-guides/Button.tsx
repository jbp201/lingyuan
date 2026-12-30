import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { BookOpenText, LoaderCircle } from 'lucide-react'
import { scope, useStoreStatus, warn } from '../core/app'
import { ensureFolderReady, useCode } from '../core/workspace'
import type { CodeWorkspace } from '../code/workspace'
import { label, matching, showDirectory, targetDirectory, type Book, type Folder } from './model'
import { availableDirectory, fileDraft } from './files'
import { guideSerial, knownIssues, listenGuides, readBook } from './store'
import './button.css'

const Panel = lazy(() => import('./Panel'))
const noListen = () => () => {}
export type FolderGuideProps = {
  folder: Folder
  paused?: boolean | string
  disabled?: boolean
  compact?: boolean
}

function stateOf(book: Book | undefined, workspace: CodeWorkspace | null, paused?: boolean | string) {
  if (!book) return { count: 0, condition: '', scopeLabel: '', hint: '添加仅在此文件夹使用的工作约定' }
  const active = workspace?.project?.id === book.folder && workspace.project.kind === book.projectKind
  const saved = book.rows.filter((row) => row.enabled)
  const dir = targetDirectory(book.target, active ? workspace!.getState().active : null)
  const scoped = book.target.kind !== 'root' && active
  const scopeLabel = scoped ? showDirectory(dir) : ''
  const rows = active ? matching(book, dir) : saved
  const issues = knownIssues(book)
  const review = active
    ? rows.filter((row) => row.kind === 'file' && (issues[row.id] || fileDraft(workspace!, row.path)))
    : []
  const missing = active && !!dir && !availableDirectory(workspace!, dir)
  const count = missing ? 0 : rows.length - review.length
  const pausedHint = typeof paused === 'string' ? paused : '本次请求不使用文件夹约定'
  const condition = !saved.length
    ? ''
    : book.paused || paused
      ? '暂停'
      : missing || review.length
        ? '复核'
        : !active
          ? '待打开'
          : ''
  const hint = [
    '工作约定 · ' +
      (book.paused
        ? '已暂停'
        : paused
          ? pausedHint
          : !active
            ? '打开文件夹后核对'
            : '当前适用 ' + count + ' 条'),
    saved.length ? '已勾选 ' + saved.length + ' 条' : '',
    scopeLabel && '使用目录 ' + scopeLabel,
    missing ? '目录已变化，请核对范围' : '',
    rows.some((row) => row.kind === 'file') ? '发送前核对来源' : '',
    review.length ? '待复核 ' + review.map((row) => label(row)).join('、') : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return { count, condition, scopeLabel, hint }
}

export function FolderGuideButton({ folder, paused, disabled = false, compact = false }: FolderGuideProps) {
  const owner = useStoreStatus((s) => (s.ready ? s.scope : ''))
  const workspace = useCode((s) => s.workspace)
  const state = useSyncExternalStore(workspace?.subscribe ?? noListen, () => workspace?.getState())
  const serial = useSyncExternalStore(listenGuides, guideSerial)
  const [record, display] = useState<{ key: string; book?: Book; error?: boolean }>()
  const [open, show] = useState<{ key: string; lease: string }>()
  const [loading, wait] = useState(false)
  const bound = useRef('')
  const key = owner + '\0' + folder.id
  const lease = state?.project?.id === folder.id ? state.project.lease : undefined
  useEffect(() => {
    bound.current = key
    return () => {
      bound.current = ''
    }
  }, [key])
  useEffect(() => {
    if (!owner) return
    let live = true
    void readBook(owner, folder.id).then(
      (value) => {
        if (live) display({ key, book: value ?? undefined })
      },
      () => {
        if (live) display({ key, error: true })
      },
    )
    return () => {
      live = false
    }
  }, [owner, folder.id, key, serial])
  useEffect(() => {
    if (open && (open.key !== key || open.lease !== lease)) show(undefined)
  }, [open, lease, key])

  async function enter() {
    if (disabled || loading || !owner) return
    wait(true)
    try {
      await ensureFolderReady(folder)
      if (bound.current !== key || scope() !== owner) return
      const active = useCode.getState().workspace?.project
      if (active?.id !== folder.id) throw Error('当前文件夹已变化，请重新选择。')
      show({ key, lease: active.lease })
    } catch (error) {
      if (bound.current === key) warn(error)
    } finally {
      if (bound.current) wait(false)
    }
  }
  const now = record?.key === key ? record : undefined
  const value = stateOf(now?.book, workspace, paused)
  const condition = now?.error ? '复核' : value.condition
  const hint = now?.error ? '本机约定记录无法读取，请检查当前资料空间。' : value.hint
  const pieces = value.scopeLabel.split('/')
  const parent = pieces.length > 1 ? pieces.at(-2) + '/' : ''
  return (
    <>
      <button
        type="button"
        className="lyfg-button"
        data-compact={compact}
        data-condition={condition}
        data-active={!!value.count && !condition}
        aria-haspopup="dialog"
        aria-label={'文件夹约定 · ' + hint}
        title={hint}
        disabled={disabled || loading || !owner}
        onClick={() => void enter()}
      >
        {loading ? <LoaderCircle size={15} className="spin" /> : <BookOpenText size={15} />}
        <span>约定</span>
        {condition ? <small>{condition}</small> : !!now?.book?.rows.length && <small>{value.count}</small>}
        {value.scopeLabel && (
          <bdi aria-live="polite" title={value.scopeLabel}>
            <span>{parent}</span>
            {pieces.at(-1)}
          </bdi>
        )}
      </button>
      {workspace &&
        lease &&
        open?.lease === lease &&
        open.key === key &&
        createPortal(
          <Suspense fallback={null}>
            <Panel
              key={key + lease}
              workspace={workspace}
              lease={lease}
              owner={owner}
              folder={folder}
              paused={paused}
              close={() => show(undefined)}
            />
          </Suspense>,
          document.body,
        )}
    </>
  )
}

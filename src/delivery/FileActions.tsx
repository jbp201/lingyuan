import { useState, useId, useRef, type ReactNode } from 'react'
import { MoreHorizontal, ArrowDownToLine, FolderDown, Palette, Send, Share2 } from 'lucide-react'
import { platform, isDesktop } from '../platform'
import { scope, threadById, toast, warn } from '../core/app'
import type { Artifact, Thread } from '../core/types'
import { Spinner } from '../ui/primitives'
import { useSavedLocation } from './SavedLocation'
import { WordAction } from './word/WordAction'
import { CompareAction } from '../office/manuscript/Action'
import './actions.css'

function MoreActions({ children }: { children: ReactNode }) {
  const [open, set] = useState(false)
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        type="button"
        className="ly-delivery-more"
        ref={button}
        aria-controls={id}
        aria-expanded={open}
        aria-label={open ? '收起文件操作' : '更多文件操作'}
        onClick={() => set(!open)}
      >
        <MoreHorizontal size={17} />
        <span>{open ? '收起' : '更多'}</span>
      </button>
      <div
        id={id}
        className="ly-delivery-extras"
        role="group"
        aria-label="其他文件操作"
        hidden={!open}
        onKeyDown={(e) => {
          if (
            e.key !== 'Escape' ||
            e.defaultPrevented ||
            e.nativeEvent.isComposing ||
            document.querySelector('dialog[open]')
          )
            return
          e.stopPropagation()
          e.preventDefault()
          set(false)
          button.current?.focus({ preventScroll: true })
        }}
      >
        {children}
      </div>
    </>
  )
}

type Handoff = { name: string; mime: string; bytes: Uint8Array }
type Operation = 'save' | 'folder' | 'device' | 'share'
export function FileActions({
  file,
  format,
  thread,
  canExport = true,
  allowFolder = true,
  primary,
  extra,
  compact = false,
}: {
  file: () => Promise<Handoff>
  format: string
  thread?: Thread
  canExport?: boolean
  allowFolder?: boolean
  compact?: boolean
  primary?: ReactNode
  extra?: ReactNode
}) {
  const [running, set] = useState<Operation>()
  const location = useSavedLocation()
  const selected = thread?.workspace
  const bound = isDesktop && !thread?.origin && selected && /^[a-f0-9]{64}$/i.test(selected.id)
  const exportFile = async (action: Operation) => {
    if (running || !canExport) return
    set(action)
    const owner = scope()
    try {
      const { name, bytes, mime } = await file()
      if (scope() !== owner) return
      if (!bytes.length) throw Error('未生成可用内容，请先打开文件检查。')
      if (action === 'device') {
        const { beginSend } = await import('../ui/Reach')
        if (scope() === owner) beginSend({ file: new File([Uint8Array.from(bytes)], name, { type: mime }) })
      } else if (action === 'share' && platform.shareFile) {
        await platform.shareFile(name, mime, bytes)
      } else {
        const { saveToFolder } = await import('../folders/delivery')
        if (scope() !== owner) return
        if (
          action === 'folder' &&
          (!selected || !thread || threadById(thread.id)?.workspace?.id !== selected.id)
        )
          throw Error('项目文件夹已切换，请重新选择保存位置。')
        const result = await saveToFolder(action === 'folder' ? selected : undefined, name, mime, bytes)
        if (result && scope() === owner) {
          location.remember(result)
          toast(
            result.inFolder ? '已保存到 ' + selected!.name + ' · ' + result.name : '已保存 ' + result.name,
          )
        }
      }
    } catch (error) {
      if (scope() === owner) warn(error)
    } finally {
      set(undefined)
    }
  }
  const extras = (
    <>
      {bound && allowFolder && (
        <button
          type="button"
          className="ly-out-link"
          disabled={!!running || !canExport}
          onClick={() => void exportFile('folder')}
          title={'在项目「' + selected.name + '」中另存一份'}
        >
          {running === 'folder' ? <Spinner /> : <FolderDown size={15} />} 保存到项目
        </button>
      )}
      {!thread?.private && (
        <button
          type="button"
          className="ly-out-link"
          disabled={!!running || !canExport}
          onClick={() => void exportFile('device')}
          title="发送给已配对设备"
          aria-label="发送给已配对设备"
        >
          {running === 'device' ? <Spinner /> : <Send size={15} />}
          {compact && '发送到设备'}
        </button>
      )}
      {extra}
    </>
  )
  return (
    <>
      <button
        type="button"
        className="ly-out-save"
        aria-label={'保存 ' + format}
        disabled={!!running || !canExport}
        title={'另存为 ' + format}
        onClick={() => void exportFile('save')}
      >
        {running === 'save' ? <Spinner /> : <ArrowDownToLine size={15} />}
        <span>
          保存<span className="ly-extension"> {format}</span>
        </span>
      </button>
      {location.button}
      {primary}
      {platform.shareFile && (
        <button
          type="button"
          className="ly-out-link"
          disabled={!!running || !canExport}
          onClick={() => void exportFile('share')}
          title="系统分享"
          aria-label="系统分享"
        >
          {running === 'share' ? <Spinner /> : <Share2 size={15} />}
        </button>
      )}
      {compact ? (
        extra || (bound && allowFolder) || !thread?.private ? (
          <MoreActions>{extras}</MoreActions>
        ) : null
      ) : (
        extras
      )}
    </>
  )
}

function StyleAction({ id }: { id: string }) {
  const [dialog, set] = useState<ReactNode>()
  const [busy, wait] = useState(false)
  async function show() {
    if (busy) return
    const owner = scope()
    wait(true)
    try {
      const { chooseSlideStyle } = await import('./SlideStyles')
      const modal = await chooseSlideStyle(owner, id, () => set(undefined))
      if (owner === scope()) set(modal)
    } catch (error) {
      if (scope() === owner) warn(error)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button
        type="button"
        className="ly-out-link ly-theme-link"
        title="预览不同风格并另存"
        disabled={busy}
        onClick={() => void show()}
      >
        {busy ? <Spinner /> : <Palette size={15} />}换风格
      </button>
      {dialog}
    </>
  )
}

const extensions = { document: 'docx', sheet: 'xlsx', slides: 'pptx', pdf: 'pdf', research: 'bib' } as const
export function WorkActions({
  item,
  thread,
  primary,
  extra,
}: {
  item: Artifact
  thread: Thread
  primary?: ReactNode
  extra?: ReactNode
}) {
  const format = extensions[item.kind]
  return (
    <>
      <FileActions
        format={format.toUpperCase()}
        compact
        primary={primary}
        extra={
          format === 'pptx' || format === 'docx' || (format === 'xlsx' && !thread.origin) || extra ? (
            <>
              {extra}
              {format === 'pptx' && <StyleAction id={item.id} />}
              {format === 'docx' && !thread.origin && <WordAction id={item.id} />}
              {format === 'docx' && !thread.origin && <CompareAction id={item.id} thread={thread.id} />}
              {format === 'xlsx' && !thread.origin && (
                <CompareAction id={item.id} thread={thread.id} kind="sheet" />
              )}
            </>
          ) : null
        }
        thread={thread}
        allowFolder={format !== 'bib'}
        file={async () => {
          const owner = scope()
          const [{ flushStudioItem, loadWork }, { renderFile }, { fileStem }, { mimeTypes }] =
            await Promise.all([
              import('../studio/library'),
              import('../studio/files'),
              import('../studio/model'),
              import('../studio/ingest'),
            ])
          await flushStudioItem(item.id, owner)
          const work = await loadWork(item.id, owner)
          if (work.kind !== item.kind || owner !== scope())
            throw Error('当前作品不在此账号中，请重新打开。')
          const raw = fileStem(work.title)
            .replace(/\.(?:docx|xlsx|pptx|pdf|bib)$/iu, '')
            .replace(/[\uD800-\uDBFF]$/u, '')
          return {
            name: (raw || '灵元作品') + '.' + format,
            mime: mimeTypes[format],
            bytes: await renderFile(work, format, owner),
          }
        }}
      />
    </>
  )
}

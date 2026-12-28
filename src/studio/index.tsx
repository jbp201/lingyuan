import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  LoaderCircle,
  Redo2,
  Save,
  Send,
  Undo2,
  X,
} from 'lucide-react'
import type { StudioProps, StudioSummary, StudioLocator } from './contract'
import { defaultNames, errorText, kindNames, summaryOf, uid, type StudioContent, type Work } from './model'
import {
  changeEvent,
  copyWork,
  createStudioItem,
  createWork,
  defaultScope,
  listStudioItems,
  loadWork,
  registerSave,
  removeWork,
} from './library'
import { exportsFor, formatNames, renderFile, saveBytes } from './files'
import { kindFromName, readLocalFile, type FileFormat } from './ingest'
import { Draft } from './session'
import { Button, Dialog, ServicesContext, useStudio, type Services } from './shared'
import { LibraryHome } from './LibraryHome'
import './studio.css'

export type {
  StudioProps,
  StudioSummary,
  StudioKind,
  StudioFile,
  StudioRequest,
  StudioLocator,
} from './contract'
export { createStudioItem, listStudioItems, readStudioText } from './library'

const PaperEditor = lazy(() => import('./documents/PaperEditor'))
const SheetEditor = lazy(() => import('./sheets/SheetEditor'))
const DeckEditor = lazy(() => import('./slides/DeckEditor'))
const ResearchEditor = lazy(() => import('./research/ResearchEditor'))
const PdfReader = lazy(() => import('./pdf/PdfReader'))

export default function Studio(props: StudioProps) {
  return <StudioRoot key={props.scope ?? defaultScope} {...props} />
}

async function readArchive(file: File) {
  if (file.size > 100 * 1024 * 1024) throw new Error('作品包超过 100 MB。')
  return new Uint8Array(await file.arrayBuffer())
}

function StudioRoot(props: StudioProps) {
  const scope = props.scope ?? defaultScope
  const [items, setItems] = useState<StudioSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState<Draft>()
  const [arrival, setArrival] = useState<{ key: string; locator?: StudioLocator }>({ key: '' })
  const current = useRef<Draft | undefined>(undefined)
  const [busy, setBusy] = useState('')
  const [recover, setRecover] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean }>()
  const handled = useRef<string | null>(null)
  const queue = useRef(Promise.resolve())
  const latest = useRef(props)
  const active = useRef(true)
  latest.current = props

  useEffect(() => {
    active.current = true
    let read = 0
    const reload = () => {
      const serial = ++read
      void listStudioItems(scope)
        .then((rows) => {
          if (active.current && read === serial) setItems(rows)
        })
        .catch((e) => notify(errorText(e), true))
        .finally(() => setLoading(false))
    }
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ scope: string }>).detail?.scope === scope && !current.current) reload()
    }
    const flush = () => {
      void current.current?.flush().catch((e) => notify(errorText(e), true))
    }
    const hide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    reload()
    window.addEventListener(changeEvent, changed)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      active.current = false
      window.removeEventListener(changeEvent, changed)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [scope])

  useEffect(() => {
    if (!message || message.error) return
    const handle = setTimeout(() => setMessage(undefined), 3000)
    return () => clearTimeout(handle)
  }, [message])

  function notify(text: string, error = false) {
    if (active.current) setMessage({ text, error })
  }

  function run(label: string, task: () => Promise<void>) {
    queue.current = queue.current.then(async () => {
      if (!active.current) return
      setBusy(label)
      try {
        await task()
      } catch (reason) {
        notify(errorText(reason), true)
      } finally {
        if (active.current) setBusy('')
      }
    })
  }

  function mount(work: Work, locator?: StudioLocator) {
    if (!active.current) return
    const content = work.content
    const index = (value: number, size: number) => Math.max(0, Math.min(size - 1, Math.floor(value) - 1))
    if (locator?.page && content.kind === 'pdf')
      work = { ...work, content: { ...content, page: Math.max(1, Math.floor(locator.page)) } }
    if (locator?.slide && content.kind === 'slides')
      work = { ...work, content: { ...content, active: index(locator.slide, content.slides.length) } }
    if (locator?.sheet && content.kind === 'sheet')
      work = { ...work, content: { ...content, active: index(locator.sheet, content.sheets.length) } }
    const next = new Draft(work, scope)
    setArrival({ key: uid(), locator })
    current.current = next
    setDraft(next)
    setMessage(undefined)
  }
  const open = (id: string, page?: number) =>
    run('正在打开作品', async () => {
      await current.current?.flush()
      const work = await loadWork(id, scope)
      mount(work, page ? { page } : undefined)
    })
  const start = (title: string, content: StudioContent) =>
    run('正在保存作品', async () => {
      await current.current?.flush()
      mount(await createWork(title, content, scope))
    })
  const goHome = async () => {
    setItems(await listStudioItems(scope))
    current.current = undefined
    setDraft(undefined)
    setRecover(false)
    setMessage(undefined)
  }
  const close = () =>
    run('正在保存', async () => {
      try {
        await current.current?.flush()
      } catch {
        setRecover(true)
        return
      }
      await goHome()
    })
  const importFile = (file: File) =>
    run('正在读取 ' + file.name, async () => {
      const entry = /\.lywork$/i.test(file.name)
        ? await (await import('./transfer')).restoreStudioItem(await readArchive(file), scope)
        : await createStudioItem(
            { id: uid(), kind: kindFromName(file.name), file: await readLocalFile(file) },
            scope,
          )
      mount(await loadWork(entry.id, scope))
      if (/\.(docx|xlsx|pptx)$/i.test(file.name))
        notify('已提取可编辑内容，复杂版式和部分插图可能变化。请保留原件。')
    })
  const duplicate = (id: string) =>
    run('正在复制', async () => {
      await copyWork(await loadWork(id, scope), scope)
      notify('已创建副本')
    })
  const remove = (id: string) =>
    run('正在删除', async () => {
      await removeWork(id, scope)
      notify('已删除本机作品')
    })

  const request = props.request
  useEffect(() => {
    if (!request) {
      handled.current = null
      return
    }
    if (handled.current === request.id) return
    handled.current = request.id
    run('正在接收作品', async () => {
      try {
        await current.current?.flush()
        const recent =
          request.kind === 'research' && !request.text && !request.itemId && !request.file
            ? (await listStudioItems(scope)).find((entry) => entry.kind === 'research')
            : undefined
        const item = recent ?? (await createStudioItem(request, scope))
        mount(await loadWork(item.id, scope), request.locator)
      } finally {
        if (active.current) latest.current.onConsumed?.(request.id)
      }
    })
  }, [request?.id, scope])

  const services: Services = {
    scope,
    run,
    notify,
    start,
    open,
    recognizeText: props.recognizeText,
    askChat: props.askChat,
    generate: props.generate,
    readPublic: props.readPublic,
    save: async (title, format, bytes) => {
      await saveBytes(props.saveFile, title, format, bytes)
      notify('已导出 ' + format.toUpperCase())
    },
    openUrl: (url) => {
      if (!/^https?:\/\//i.test(url)) return
      if (props.openUrl) void Promise.resolve(props.openUrl(url)).catch((e) => notify(errorText(e), true))
      else window.open(url, '_blank', 'noopener,noreferrer')
    },
  }

  return (
    <ServicesContext.Provider value={services}>
      <div className="lyx-studio">
        {draft ? (
          <EditorHost
            key={arrival.key}
            locator={arrival.locator}
            draft={draft}
            close={close}
            share={props.sendToDevice}
          />
        ) : (
          <LibraryHome
            items={items}
            loading={loading}
            onOpen={open}
            onImport={importFile}
            onCopy={duplicate}
            onDelete={remove}
          />
        )}
        {recover && draft && (
          <Dialog
            title="当前版本尚未保存"
            onClose={() => setRecover(false)}
            footer={
              <>
                <Button tone="danger" onClick={() => run('返回作品库', goHome)}>
                  放弃本次修改
                </Button>
                <Button onClick={() => setRecover(false)}>继续编辑</Button>
                <Button
                  tone="primary"
                  onClick={() => {
                    setRecover(false)
                    run('另存为副本', async () => {
                      await copyWork(draft.read().work, scope)
                      await goHome()
                      notify('已保存为独立副本')
                    })
                  }}
                >
                  另存副本并返回
                </Button>
              </>
            }
          >
            <p>{draft.read().error} 可选择另存副本，或继续编辑并先导出文件。</p>
          </Dialog>
        )}
        {busy && (
          <div className="lyx-busy" role="status">
            <span>
              <LoaderCircle size={18} className="lyx-spin" />
              {busy}
            </span>
          </div>
        )}
        {message && (
          <div
            className={'lyx-toast' + (message.error ? ' lyx-toast-error' : '')}
            role={message.error ? 'alert' : 'status'}
          >
            {message.text}
            <Button icon={X} label="关闭提示" onClick={() => setMessage(undefined)} />
          </div>
        )}
      </div>
    </ServicesContext.Provider>
  )
}

function EditorHost({
  draft,
  close,
  share,
  locator,
}: {
  locator?: StudioLocator
  draft: Draft
  close: () => void
  share?: StudioProps['sendToDevice']
}) {
  const { work, status, error, undo, redo } = useSyncExternalStore(draft.subscribe, draft.read)
  const { scope, run, save, notify } = useStudio()
  const { title, kind, content, id } = work
  const formats: FileFormat[] =
    content.kind === 'document' && content.references.length
      ? [...exportsFor[kind], 'bib', 'ris', 'json']
      : exportsFor[kind]
  const exportMenu = useRef<HTMLDetailsElement>(null)
  useEffect(() => registerSave(scope, id, draft.flush), [scope, id, draft])
  const editor = { title, id, locator, change: draft.change }
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const back = (event: Event) => {
      if (
        event.defaultPrevented ||
        !frame.current?.getClientRects().length ||
        frame.current.closest('[inert]') ||
        document.querySelector('dialog[open], [data-lyx-presenting], .drawer-dim')
      )
        return
      event.preventDefault()
      const more = frame.current.querySelector<HTMLButtonElement>(
        '.lyx-tool-disclosure[aria-expanded="true"]',
      )
      if (exportMenu.current?.open) exportMenu.current.open = false
      else if (more) more.click()
      else close()
    }
    window.addEventListener('lingyuan:back', back)
    return () => window.removeEventListener('lingyuan:back', back)
  }, [close])
  const saveNow = () =>
    run('正在保存', async () => {
      await draft.flush()
      notify('已保存到本机')
    })
  function exportNow(format: FileFormat) {
    if (exportMenu.current) exportMenu.current.open = false
    run('正在生成 ' + format.toUpperCase(), async () => {
      const label = kind === 'pdf' && format !== 'pdf' ? title + ' · 阅读笔记' : title
      if (format === 'lywork') {
        await draft.flush()
        const { exportStudioItem } = await import('./transfer')
        await save(label, format, await exportStudioItem(id, scope))
      } else await save(label, format, await renderFile(work, format, scope))
    })
  }
  return (
    <div
      className="lyx-editor"
      ref={frame}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          saveNow()
        }
        if (event.key === 'Escape' && exportMenu.current) exportMenu.current.open = false
      }}
    >
      <div className="lyx-editor-top">
        <Button label="返回我的作品" icon={ArrowLeft} onClick={close} />
        <div className="lyx-identity">
          <input
            aria-label="作品名称"
            maxLength={150}
            value={title}
            placeholder={defaultNames[kind]}
            onChange={(e) => draft.rename(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => {
              if (!title.trim()) draft.rename(defaultNames[kind])
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
          <small className={status === 'error' ? 'lyx-error' : ''}>
            {kindNames[kind]} ·{' '}
            {status === 'ready' ? '已保存到本机' : status === 'error' ? '未保存' : '保存中…'}
          </small>
        </div>
        <div className="lyx-inline lyx-history">
          <Button label="撤销" icon={Undo2} onClick={draft.undo} disabled={!undo} />
          <Button label="重做" icon={Redo2} onClick={draft.redo} disabled={!redo} />
          <Button label="保存到本机" icon={status === 'ready' ? Check : Save} onClick={saveNow} />
        </div>
        <details
          className="lyx-export"
          ref={exportMenu}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              event.currentTarget.open = false
          }}
        >
          <summary className="lyx-btn lyx-primary">
            <Download size={16} />
            导出
            <ChevronDown size={14} />
          </summary>
          <div className="lyx-menu">
            {formats.map((format) => (
              <button key={format} type="button" onClick={() => exportNow(format)}>
                <span>
                  {kind === 'pdf' && format !== 'pdf'
                    ? '阅读笔记 · ' + formatNames[format]
                    : formatNames[format]}
                </span>
                <small>.{format}</small>
              </button>
            ))}
            <button type="button" onClick={() => exportNow('lywork')}>
              <span>灵元作品包</span>
              <small>.lywork</small>
            </button>
            {share && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  run('准备传输', async () => {
                    await draft.flush()
                    share(summaryOf(draft.read().work))
                  })
                }}
              >
                <span>发送到我的设备</span>
                <Send size={15} />
              </button>
            )}
          </div>
        </details>
      </div>
      {error && (
        <div className="lyx-save-error" role="alert">
          {error}
          <Button tone="outline" onClick={saveNow}>
            重试
          </Button>
        </div>
      )}
      <Suspense fallback={<div className="lyx-empty">正在准备编辑器…</div>}>
        {content.kind === 'document' && <PaperEditor {...editor} value={content} />}
        {content.kind === 'sheet' && <SheetEditor {...editor} value={content} />}
        {content.kind === 'slides' && <DeckEditor {...editor} value={content} />}
        {content.kind === 'research' && <ResearchEditor {...editor} value={content} />}
        {content.kind === 'pdf' && <PdfReader {...editor} value={content} />}
      </Suspense>
    </div>
  )
}

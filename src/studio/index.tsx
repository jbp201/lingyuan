import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { EditorHost } from './EditorHost'
import type { StudioProps, StudioSummary, StudioLocator } from './contract'
import { errorText, uid, type StudioContent, type Work } from './model'
import {
  changeEvent,
  copyWork,
  createStudioItem,
  createWork,
  defaultScope,
  listStudioItems,
  loadWork,
  removeWork,
} from './library'
import { saveBytes } from './files'
import { kindFromName, readLocalFile } from './ingest'
import { Draft } from './session'
import { recoveries, trackDeparture, waitForDeparture, type Recovery } from './recovery'
import { Button, Dialog, ServicesContext, type Services } from './shared'
import { LibraryHome, type LibraryView } from './LibraryHome'
import './studio.css'
const ReadingRoom = lazy(() => import('./reading'))

export type {
  StudioProps,
  StudioSummary,
  StudioKind,
  StudioFile,
  StudioRequest,
  StudioLocator,
} from './contract'
export { createStudioItem, listStudioItems, readStudioText } from './library'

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
  const returnTo = useRef<LibraryView | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState<Draft>()
  const [study, read] = useState<string>()
  const [backups, setBackups] = useState<Recovery[]>([])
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

  function loadBackups() {
    void recoveries(scope)
      .then((rows) => {
        if (active.current) setBackups(rows)
      })
      .catch((e) => notify('无法读取恢复草稿。' + errorText(e), true))
  }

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
    loadBackups()
    void waitForDeparture(scope).then(() => {
      if (active.current) reload()
    })
    window.addEventListener(changeEvent, changed)
    window.addEventListener('pagehide', flush)
    window.addEventListener('lingyuan:scope-leave', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      active.current = false
      window.removeEventListener(changeEvent, changed)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('lingyuan:scope-leave', flush)
      document.removeEventListener('visibilitychange', hide)
      const leaving = current.current
      if (!leaving) return
      const job = leaving.flush()
      trackDeparture(scope, job)
      void job.catch(async () => {
        const app = await import('../core/app')
        if (app.scope() === scope && app.useStoreStatus.getState().ready && app.ui().page !== 'studio')
          app.toast('作品未能保存。请回到科研办公恢复草稿，并在退出前导出。', 'alert')
      })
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

  function mount(work: Work, locator?: StudioLocator, backup?: Recovery) {
    if (!active.current) return
    const content = work.content
    const index = (value: number, size: number) => Math.max(0, Math.min(size - 1, Math.floor(value) - 1))
    if (locator?.page && content.kind === 'pdf')
      work = { ...work, content: { ...content, page: Math.max(1, Math.floor(locator.page)) } }
    if (locator?.slide && content.kind === 'slides')
      work = { ...work, content: { ...content, active: index(locator.slide, content.slides.length) } }
    if (locator?.sheet && content.kind === 'sheet')
      work = { ...work, content: { ...content, active: index(locator.sheet, content.sheets.length) } }
    const next = new Draft(work, scope, backup)
    setArrival({ key: uid(), locator })
    current.current = next
    setDraft(next)
    setRecover(!!backup)
    setMessage(undefined)
  }
  const open = (id: string, locator?: StudioLocator) =>
    run('正在打开作品', async () => {
      await current.current?.flush()
      const work = await loadWork(id, scope)
      mount(work, locator)
    })
  const start = (title: string, content: StudioContent) =>
    run('正在保存作品', async () => {
      await current.current?.flush()
      mount(await createWork(title, content, scope))
    })
  const goHome = async () => {
    const closing = current.current
    // A confirmed discard or successful copy must not trigger a late save
    // of the discarded revision if the page unmounts during cleanup.
    current.current = undefined
    try {
      if (closing?.read().status === 'error') await closing.discard()
    } catch (error) {
      current.current = closing
      throw error
    }
    setBackups([])
    setDraft(undefined)
    setRecover(false)
    setMessage(undefined)
    loadBackups()
    setItems(await listStudioItems(scope))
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
      const work = await loadWork(entry.id, scope)
      mount(work)
      if (work.content.kind === 'document' && work.content.review?.threads.length) {
        notify(
          '读到 ' + work.content.review.threads.length + ' 条批注或修订。请在「审阅」中核对后逐条处理。',
        )
      } else if (/\.(docx|xlsx|pptx)$/i.test(file.name))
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
    if (request.readingId) {
      read(request.readingId)
      latest.current.onConsumed?.(request.id)
      return
    }
    read(undefined)
    run('正在接收作品', async () => {
      try {
        await waitForDeparture(scope)
        if (!active.current) return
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
            returnTo={returnTo}
            items={items}
            backups={backups}
            restore={(backup) => mount(backup.work, undefined, backup)}
            loading={loading}
            onOpen={open}
            onImport={importFile}
            onCopy={duplicate}
            onDelete={remove}
          />
        )}
        {study && (
          <Suspense
            fallback={
              <div className="lyx-busy" role="status">
                正在打开研读工作区…
              </div>
            }
          >
            <ReadingRoom key={study} seed={{ kind: 'workset', id: study }} close={() => read(undefined)} />
          </Suspense>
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

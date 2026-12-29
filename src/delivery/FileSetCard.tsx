import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Code2, FileArchive, FileCode2, Files, FolderInput, ScanEye, X } from 'lucide-react'
import { go, scope, toast, warn, threadById, ui } from '../core/app'
import { FilePenLine, AppWindow } from 'lucide-react'
import { ensureFolderReady, getWorkspace } from '../core/workspace'
import type { Thread } from '../core/types'
import type { CodeWorkspace } from '../code/workspace'
import type { ChangePlan } from '../code/contracts'
import { relativeName } from '../code/files'
import { Modal, Spinner } from '../ui/primitives'
import { FileActions } from './FileActions'
import { checkedFiles, type FileSet, type Source, titleOf } from './files'
import './files.css'

const InspectChanges = lazy(() => import('./WriteToProject'))
const OutputPreview = lazy(() => import('./OutputPreview'))
const PagePreview = lazy(() => import('./page/Preview'))
const ChooseSources = lazy(() => import('./ChooseSources'))
const Install = lazy(() => import('../personal-tools/Install'))

export const typeOf = (path: string) => (path.includes('.') ? path.split('.').at(-1)!.toLowerCase() : 'txt')
const types: Record<string, string> = {
  svg: 'image/svg+xml',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  json: 'application/json',
  csv: 'text/csv',
  md: 'text/markdown',
  js: 'text/javascript',
  mjs: 'text/javascript',
  xml: 'application/xml',
  py: 'text/x-python',
  tsv: 'text/tab-separated-values',
  txt: 'text/plain',
  vtt: 'text/vtt',
}
export function downloadable(file: Source) {
  return {
    name: titleOf(relativeName(file.path)),
    mime: types[typeOf(file.path)] || 'text/plain',
    bytes: new TextEncoder().encode(file.text),
  }
}

export async function bundle(set: FileSet) {
  if (set.files.length === 1) return downloadable(set.files[0])
  const { zipSync, strToU8 } = await import('fflate')
  const entries: Record<string, Uint8Array> = Object.create(null)
  for (const f of checkedFiles(set.files)) entries[f.path] = strToU8(f.text)
  const { fileStem } = await import('../studio/model')
  const stem = fileStem(set.title.replace(/\.zip$/iu, '')).replace(/[\uD800-\uDBFF]$/u, '')
  return {
    name: (stem || '灵元项目') + '.zip',
    mime: 'application/zip',
    bytes: zipSync(entries, { level: 4 }),
  }
}
const viewable = (f: Source) => /\.(?:html?|svg)$/i.test(f.path)
const preferred = (files: Source[]) =>
  files.find((f) => /(?:^|\/)index\.html?$/i.test(f.path)) ?? files.find(viewable) ?? files[0]
type Review = { workspace: CodeWorkspace; plan: ChangePlan }

export function FileSetCard({
  set,
  thread,
  runId,
  fromText = false,
}: {
  set: FileSet
  thread: Thread
  runId?: string
  fromText?: boolean
}) {
  const [preview, show] = useState<Source>()
  const [active, wait] = useState(false)
  const [changes, review] = useState<Review>()
  const [revising, revise] = useState(false)
  const [pageRequests, storeRequest] = useState<ReadonlyMap<string, string>>(new Map())
  const [generation, reopen] = useState(0)
  const [installing, install] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const files = set.files
  const multi = files.length > 1
  const main = useMemo(() => preferred(files), [files])
  if (!main) return null
  const format = multi ? 'zip' : typeOf(main.path)
  const Icon = multi ? FileArchive : FileCode2
  const folder = thread.workspace
  function describePage(path: string, text: string) {
    storeRequest((previous) => {
      const next = new Map(previous)
      if (text) next.set(path, text)
      else next.delete(path)
      return next
    })
  }
  const run = async (toFolder: boolean) => {
    if (active) return
    const owner = scope()
    wait(true)
    try {
      const sources = checkedFiles(files)
      if (toFolder) await ensureFolderReady(folder)
      if (scope() !== owner || !alive.current) return
      const workspace = await getWorkspace()
      if (scope() !== owner || !alive.current) return
      if (!toFolder) {
        if (workspace.getContext().dirty) throw Error('编程台里还有未保存的修改，请先保存后再打开新项目。')
        await workspace.fromFiles(set.title.slice(0, 96), sources, main.path)
        if (scope() === owner && alive.current) go('code')
        return
      }
      const valid = () =>
        scope() === owner &&
        alive.current &&
        !!folder &&
        threadById(thread.id)?.workspace?.id === folder.id &&
        workspace.project?.id === folder.id
      if (!valid() || !workspace.project) throw Error('文件夹关联已改变，请重新选择。')
      const lease = workspace.project.lease
      await workspace.refresh()
      workspace.assertCurrent(lease)
      const { files: listed, tabs } = workspace.getState()
      const next = []
      for (const f of sources) {
        const old = listed.find((item) => item.path.toLowerCase() === f.path.toLowerCase())
        const tab = tabs.find((t) => t.path.toLowerCase() === f.path.toLowerCase())
        if (tab && (!tab.base || tab.base.text !== tab.text))
          throw Error(f.path + ' 有未保存的修改。请先在编程台处理。')
        if (old && old.path !== f.path)
          throw Error('与项目现有文件仅大小写不同，请在编程台核对 ' + old.path)
        const prior = old ? await workspace.read(old.path, lease) : null
        if (prior?.text !== f.text) next.push({ ...f, previous: prior?.version ?? null })
      }
      if (!valid()) return
      if (!next.length) return toast('内容已与项目文件一致。')
      const plan = await workspace.prepare('写入「' + folder!.name + '」', next, runId, lease)
      if (!valid()) {
        await workspace.discard(plan)
        return
      }
      review({ workspace, plan })
    } catch (err) {
      if (scope() === owner) warn(err)
    } finally {
      if (alive.current) wait(false)
    }
  }
  return (
    <article className="ly-file-set">
      <button className="ly-file-summary" onClick={() => show(main)} title={main.path}>
        <Icon size={24} strokeWidth={1.65} />
        <span>
          <strong>{multi ? set.title : titleOf(main.path)}</strong>
          <small>
            {multi ? files.length + ' 个文件 · ' : ''}
            {format.toUpperCase()}
            {fromText ? ' · 从回复整理' : ''} · {viewable(main) ? '查看效果' : '查看内容'}
          </small>
        </span>
        <ArrowRight size={16} />
      </button>
      {multi && (
        <details className="ly-file-expand">
          <summary>文件清单</summary>
          {files.map((f) => (
            <button key={f.path} title={f.path} onClick={() => show(f)}>
              <FileCode2 size={14} />
              <span>{f.path}</span>
            </button>
          ))}
        </details>
      )}
      <div className="ly-file-tools">
        <FileActions
          file={() => bundle(set)}
          format={format.toUpperCase()}
          thread={thread}
          allowFolder={multi}
        />
        <button type="button" className="ly-out-link" onClick={() => show(main)}>
          {viewable(main) ? <ScanEye size={15} /> : <Files size={15} />} {viewable(main) ? '预览' : '查看'}
        </button>
        {!thread.origin && files.some((f) => /\.html?$/iu.test(f.path)) && (
          <button type="button" className="ly-out-link" onClick={() => install(true)}>
            <AppWindow size={15} />
            加入工具箱
          </button>
        )}
        {runId && !thread.origin && ui().thread === thread.id && (
          <button type="button" className="ly-out-link" onClick={() => revise(true)}>
            <FilePenLine size={15} />
            修订副本
          </button>
        )}
        <button type="button" className="ly-out-link" disabled={active} onClick={() => void run(false)}>
          <Code2 size={15} />
          编程台打开副本
        </button>
        {folder && !thread.origin && (
          <button type="button" className="ly-out-link" disabled={active} onClick={() => void run(true)}>
            <FolderInput size={15} />
            审阅并写入
          </button>
        )}
      </div>
      {revising && runId && (
        <Suspense fallback={<Spinner />}>
          <ChooseSources thread={thread} choices={[{ entry: runId, set }]} close={() => revise(false)} />
        </Suspense>
      )}
      {installing && (
        <Suspense fallback={<Spinner />}>
          <Install set={set} close={() => install(false)} />
        </Suspense>
      )}
      {preview && (
        <Modal
          wide
          extra="ly-files-modal"
          title={preview.path}
          hint={viewable(preview) ? '本机隔离预览 · 不加载网络资源' : '仅查看本机内容'}
          close={() => show(undefined)}
          foot={
            <>
              <FileActions
                format={typeOf(preview.path).toUpperCase()}
                file={async () => downloadable(preview)}
                thread={thread}
                allowFolder={false}
              />
              <button className="btn" onClick={() => show(undefined)}>
                <X size={14} />
                关闭预览
              </button>
            </>
          }
        >
          {multi && (
            <select
              aria-label="预览文件"
              value={preview.path}
              onChange={(e) => show(files.find((f) => f.path === e.target.value))}
            >
              {files.map((f) => (
                <option value={f.path} key={f.path}>
                  {f.path}
                </option>
              ))}
            </select>
          )}
          <Suspense fallback={<Spinner />}>
            {runId &&
            /\.html?$/i.test(preview.path) &&
            !thread.origin &&
            ui().thread === thread.id &&
            thread.entries.some((m) => m.id === runId && m.role === 'assistant' && m.state === 'done') ? (
              <PagePreview
                key={generation + '/' + preview.path}
                source={preview}
                thread={thread}
                choice={{ entry: runId, set }}
                requirement={pageRequests.get(preview.path) ?? ''}
                edit={(value) => describePage(preview.path, value)}
                reopen={() => {
                  show(files.find((f) => f.path === preview.path) ?? main)
                  reopen((n) => n + 1)
                }}
                complete={() => {
                  describePage(preview.path, '')
                  show(undefined)
                }}
              />
            ) : (
              <OutputPreview key={preview.path} file={preview} all={files} />
            )}
          </Suspense>
        </Modal>
      )}
      {changes && (
        <Suspense fallback={<Spinner />}>
          <InspectChanges {...changes} close={() => review(undefined)} />
        </Suspense>
      )}
    </article>
  )
}

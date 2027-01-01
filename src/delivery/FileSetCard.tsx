import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Code2,
  FileArchive,
  FileCode2,
  Files,
  FolderInput,
  FolderTree,
  ScanEye,
  X,
} from 'lucide-react'
import { go, scope, warn, ui } from '../core/app'
import { FilePenLine, AppWindow } from 'lucide-react'
import { getWorkspace } from '../core/workspace'
import { prepareOutput, type ProjectReview } from './prepare-output'
import type { Thread } from '../core/types'
import { relativeName } from '../code/files'
import { Modal, Spinner } from '../ui/primitives'
import { FileActions } from './FileActions'
import { VectorThumbnail } from './VectorThumbnail'
import { checkedFiles, type FileSet, type Source, titleOf } from './files'
import { permitted } from './arrange/catalog'
import './files.css'

const InspectChanges = lazy(() => import('./WriteToProject'))
const OutputPreview = lazy(() => import('./OutputPreview'))
const PagePreview = lazy(() => import('./page/Preview'))
const PageRecord = lazy(() => import('../code/page-check/Record'))
const ChooseSources = lazy(() => import('./ChooseSources'))
const Arrange = lazy(() => import('./arrange/Arrange'))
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
  const [changes, review] = useState<ProjectReview>()
  const [revising, revise] = useState(false)
  const [svgEdit, editSvg] = useState<{ owner: string; path: string; text: string; thread: string }>()
  const [pageRequests, storeRequest] = useState<ReadonlyMap<string, string>>(new Map())
  const [generation, reopen] = useState(0)
  const [arranging, organize] = useState(false)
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
  const origin = runId ? thread.entries.find((m) => m.id === runId) : undefined
  const checked =
    !thread.origin &&
    !fromText &&
    !set.localCopy &&
    !set.extracted &&
    origin?.steps?.find((s) => s.name === 'check_page' && s.reference?.startsWith('page:' + set.id + ':'))
  const canArrange = origin && permitted(thread, origin)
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
      if (toFolder) {
        const result = await prepareOutput(thread, files, runId, () => alive.current)
        if (result && scope() === owner && alive.current) review(result)
        return
      }
      const sources = checkedFiles(files)
      const workspace = await getWorkspace()
      if (scope() !== owner || !alive.current) return
      if (workspace.getContext().dirty) throw Error('编程台里还有未保存的修改，请先保存后再打开新项目。')
      await workspace.fromFiles(set.title.slice(0, 96), sources, main.path)
      if (scope() === owner && alive.current) go('code')
    } catch (err) {
      if (scope() === owner) warn(err)
    } finally {
      if (alive.current) wait(false)
    }
  }
  return (
    <article className="ly-file-set">
      <button className="ly-file-summary" onClick={() => show(main)} title={main.path}>
        {format === 'svg' ? <VectorThumbnail source={main.text} /> : <Icon size={24} strokeWidth={1.65} />}
        <span>
          <strong>{multi ? set.title : titleOf(main.path)}</strong>
          <small>
            {multi ? files.length + ' 个文件 · ' : ''}
            {format.toUpperCase()}
            {set.localCopy ? ' · 本机整理' : fromText || set.extracted ? ' · 从回复整理' : ''} ·{' '}
            {viewable(main) ? '查看效果' : '查看内容'}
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
      {checked && origin && window.lingyuan?.pageCheck && (
        <Suspense fallback={null}>
          <PageRecord entry={origin} thread={thread} set={set} step={checked} />
        </Suspense>
      )}
      <div className="ly-file-tools">
        <FileActions
          file={() => bundle(set)}
          format={format.toUpperCase()}
          thread={thread}
          allowFolder={multi}
          compact
          primary={
            <>
              <button type="button" className="ly-out-link" onClick={() => show(main)}>
                {viewable(main) ? <ScanEye size={15} /> : <Files size={15} />}{' '}
                {viewable(main) ? '预览' : '查看'}
              </button>
              {folder && !thread.origin && (
                <button
                  type="button"
                  className="ly-out-link"
                  disabled={active}
                  onClick={() => void run(true)}
                >
                  <FolderInput size={15} />
                  审阅并写入
                </button>
              )}
            </>
          }
          extra={
            <>
              {canArrange && (
                <button type="button" className="ly-out-link" onClick={() => organize(true)}>
                  <FolderTree size={15} />
                  整理文件
                </button>
              )}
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
              <button
                type="button"
                className="ly-out-link"
                disabled={active}
                onClick={() => void run(false)}
              >
                <Code2 size={15} />
                编程台打开副本
              </button>
            </>
          }
        />
      </div>
      {arranging && runId && (
        <Suspense fallback={<Spinner />}>
          <Arrange thread={thread} set={set} run={runId} close={() => organize(false)} />
        </Suspense>
      )}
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
              <OutputPreview
                key={preview.path}
                file={preview}
                all={files}
                revise={
                  runId &&
                  origin?.state === 'done' &&
                  !thread.origin &&
                  ui().thread === thread.id &&
                  files.some((f) => f.path === preview.path && f.text === preview.text) &&
                  /\.svg$/iu.test(preview.path)
                    ? (text) => editSvg({ owner: scope(), thread: thread.id, path: preview.path, text })
                    : undefined
                }
              />
            )}
          </Suspense>
        </Modal>
      )}
      {svgEdit &&
        preview &&
        svgEdit.path === preview.path &&
        runId &&
        !thread.origin &&
        svgEdit.thread === thread.id &&
        ui().thread === thread.id &&
        svgEdit.owner === scope() && (
          <Suspense fallback={<Spinner />}>
            <ChooseSources
              thread={thread}
              choices={[{ entry: runId, set }]}
              close={() => editSvg(undefined)}
              page={{
                owner: svgEdit.owner,
                path: svgEdit.path,
                stale:
                  origin?.state !== 'done' ||
                  !files.some((f) => f.path === preview.path && f.text === preview.text),
                requirement: svgEdit.text,
                edit: (text) => editSvg({ ...svgEdit, text }),
                complete: () => {
                  editSvg(undefined)
                  show(undefined)
                },
              }}
            />
          </Suspense>
        )}
      {changes && (
        <Suspense fallback={<Spinner />}>
          <InspectChanges {...changes} close={() => review(undefined)} />
        </Suspense>
      )}
    </article>
  )
}

import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from 'react'
import { Camera, ChevronDown, Download, FolderClock, ImagePlus, Plus, ScanLine, X } from 'lucide-react'
import { warn } from '../core/app'
import { platform } from '../platform'
import { Confirm, IconButton, Loading, Spinner } from '../ui/primitives'
import { ScanCanvas, type CanvasActions } from './ScanCanvas'
import { DetailsPanel, EmptyScan, ImageTools, Pages, useAdjustments } from './Panels'
import { ExportDialog, LibraryDialog } from './Dialogs'
import { ReviewTextLayer } from './searchable/ReviewTextLayer'
import { PdfSelector } from './PdfSelector'
import { MarkEditor } from './MarkEditor'
import { isPdf } from './pdf-import'
import { pageText } from './marks'
import { imageVersion } from './geometry'
import type { ScanBook, ScanPage, ScanProps } from './contract'
import type { PdfOptions } from './pdf'
import { acceptedImages } from './images'
import { useArchive, type Archive } from './library'
import { useScanJobs } from './jobs'
import './scan.css'
import './table/entry.css'

export type { ScanProps, ScanRequest } from './contract'

const TableDialog = lazy(() => import('./table'))
type Tab = 'archive' | 'export' | 'remove' | 'replace' | 'mark' | 'table'
type Editor = {
  book: ScanBook
  page: ScanPage
  archive: Archive
  mobile: boolean
  pick: () => void
  crop: boolean
  toggleCrop: (next: boolean) => void
  textOpen: boolean
  showText: (v: boolean) => void
  remove: () => void
  mark: () => void
  ocr: (batch: boolean) => void
  table: () => void
  ref?: RefObject<CanvasActions | null>
}
function ScanEditor({
  book,
  page,
  archive,
  mobile,
  pick,
  crop,
  toggleCrop,
  textOpen,
  showText,
  ocr,
  table,
  remove,
  mark,
  ref,
}: Editor) {
  const tools = useAdjustments(page, archive)
  const counts = book.pages.filter((item) => !pageText(item).trim()).length
  return (
    <div className="lys-work">
      <Pages book={book} page={page} archive={archive} mobile={mobile} pick={pick} remove={remove} />
      <section className="lys-center-pane">
        <ImageTools
          page={page}
          tools={tools}
          crop={crop}
          toggle={() => toggleCrop(!crop)}
          mark={mark}
          index={book.pages.indexOf(page) + 1}
          count={book.pages.length}
        />
        <ScanCanvas
          ref={ref}
          scope={archive.scope}
          page={page}
          crop={crop}
          change={(corners) => tools.change({ corners })}
        />
        {crop && <div className="lys-crop-help">拖动四角对齐纸张 · {mobile ? '双指' : '滚轮'}缩放</div>}
        {!!page.marks?.length && (
          <div className="lys-crop-help">如需裁切或旋转，请先在“标记”中移除本页标记</div>
        )}
      </section>
      <DetailsPanel
        page={page}
        tools={{
          ...tools,
          change: (patch) => {
            if (patch.filter) toggleCrop(false)
            tools.change(patch)
          },
        }}
        showText={showText}
        textOpen={textOpen}
        archive={archive}
        ocr={ocr}
        table={table}
        remaining={counts}
        pages={book.pages}
      />
    </div>
  )
}

function ScanSession(props: ScanProps) {
  const { archive, book, page, view } = useArchive(props.scope)
  const [mobile, compact] = useState(false)
  const [dialog, open] = useState<Tab>()
  const [crop, setCrop] = useState(false)
  const [textOpen, textPanel] = useState(false)
  const [options, setOptions] = useState<PdfOptions>({ paper: 'a4', compact: false, margin: true })
  const [dragging, hover] = useState(false)
  const jobs = useScanJobs(props, archive, (enterCrop) => {
    textPanel(false)
    setCrop(enterCrop)
  })
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<CanvasActions>(null)
  const seen = useRef('')
  const busy = !!jobs.progress
  const pick = () => input.current?.click()
  function add(files: File[]) {
    if (busy || !files.length) return
    void jobs.importFiles(files)
  }
  function capture() {
    void jobs.capture()
  }
  function sample() {
    if (!busy) void jobs.importFiles('sample')
  }
  function recognize(batch: boolean, replace = false) {
    if (!book || !page) return
    if (!batch && pageText(page).trim() && !replace) {
      open('replace')
      return
    }
    open(undefined)
    setCrop(false)
    if (mobile) textPanel(true)
    void jobs.recognize(batch ? book.pages.filter((item) => !pageText(item).trim()) : [page])
  }
  function resetView() {
    setCrop(false)
    textPanel(false)
    open(undefined)
  }
  useEffect(() => {
    if (!book || busy || dialog || !props.request || seen.current === props.request.id) return
    seen.current = props.request.id
    if (props.request.fresh && props.request.files.length && book.pages.length) archive.newDocument()
    add(props.request.files)
    props.onConsumed?.(props.request.id)
  }, [book?.id, props.request, busy, dialog])
  useEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => compact(element.clientWidth < 860)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [!!book])
  useEffect(() => {
    function back(event: Event) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (jobs.progress) jobs.cancel()
      else if (textOpen && mobile) textPanel(false)
      else if (!canvas.current?.reset()) {
        if (!crop) return
        setCrop(false)
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) back(e)
    }
    const paste = (e: ClipboardEvent) => {
      if (!book || busy || dialog || document.querySelector('dialog[open]')) return
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      const files = Array.from(e.clipboardData?.files ?? []).filter(
        (file) => file.type.startsWith('image/') || isPdf(file),
      )
      if (files.length) {
        e.preventDefault()
        add(files)
      }
    }
    window.addEventListener('lingyuan:back', back, true)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('lingyuan:back', back, true)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('paste', paste)
    }
  })
  if (!book || !view.shelf)
    return view.problem ? (
      <div className="lys-center" role="alert">
        {view.problem}
        <button className="btn" onClick={() => void archive.open()}>
          重试
        </button>
      </div>
    ) : (
      <Loading label="正在读取扫描件" />
    )
  const status = !page
    ? '添加页面后自动保存在本机'
    : book.pages.some((item) => item.practice)
      ? '含练习页'
      : '本机草稿'
  return (
    <div
      ref={root}
      className="lys-root"
      data-scan-studio=""
      data-mobile={mobile}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files') || busy || dialog) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        hover(true)
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
          hover(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        hover(false)
        if (!busy && !dialog) add(Array.from(event.dataTransfer.files))
      }}
    >
      <input
        type="file"
        hidden
        multiple
        accept={acceptedImages + ',application/pdf,.pdf'}
        ref={input}
        data-scan-input=""
        onChange={(e) => {
          add(Array.from(e.currentTarget.files ?? []))
          e.currentTarget.value = ''
        }}
      />
      <header className="lys-bar" inert={busy}>
        <button
          className="btn sm lys-archive"
          aria-label="我的扫描件"
          title="我的扫描件"
          data-scan-action="archive"
          onClick={() => open('archive')}
        >
          <FolderClock size={18} />
          <ChevronDown size={13} />
        </button>
        <div className="lys-name">
          <input
            value={book.title}
            aria-label="扫描件名称"
            placeholder="扫描件名称"
            maxLength={100}
            onChange={(event) => archive.rename(event.currentTarget.value)}
          />
          <small>
            {book.pages.length > 0 && `${book.pages.length} 页 · `}
            {view.status === 'saving' ? '正在保存' : view.status === 'failed' ? '保存失败' : status}
          </small>
        </div>
        {page && (
          <>
            <IconButton
              label="新建一组扫描"
              icon={Plus}
              onClick={() => {
                resetView()
                archive.newDocument()
              }}
            />
            <button
              type="button"
              className="icon-btn"
              data-scan-action="add"
              aria-label="添加图片或 PDF"
              title="添加图片或 PDF"
              onClick={pick}
            >
              <ImagePlus size={18} />
            </button>
            {platform.capturePage && (
              <button
                className="icon-btn"
                type="button"
                aria-label="拍照扫描"
                title="拍照扫描"
                onClick={capture}
                data-scan-action="camera"
              >
                <Camera size={19} />
              </button>
            )}
            <button className="btn primary sm" data-scan-action="export" onClick={() => open('export')}>
              <Download size={16} />
              导出
            </button>
          </>
        )}
      </header>
      {view.problem && (
        <div className="lys-warning" role="alert">
          {view.problem}
          <button type="button" className="text-btn" onClick={() => void archive.flush().catch(warn)}>
            重试
          </button>
        </div>
      )}
      <div className="lys-body" inert={busy}>
        {page ? (
          <ScanEditor
            key={page.id + (page.markRevision ?? '')}
            ref={canvas}
            archive={archive}
            page={page}
            book={book}
            mobile={mobile}
            crop={crop && !page.marks?.length}
            toggleCrop={setCrop}
            textOpen={textOpen}
            showText={textPanel}
            ocr={recognize}
            table={() => {
              setCrop(false)
              textPanel(false)
              open('table')
            }}
            remove={() => open('remove')}
            mark={() => {
              setCrop(false)
              open('mark')
            }}
            pick={pick}
          />
        ) : (
          <EmptyScan pick={pick} shoot={capture} sample={() => void sample()} disabled={busy} />
        )}
      </div>
      {dragging && (
        <div className="lys-drop">
          <ScanLine size={34} />
          松开添加到当前扫描件
        </div>
      )}
      {jobs.prompt && <PdfSelector prompt={jobs.prompt} />}
      {jobs.review && <ReviewTextLayer prompt={jobs.review} />}
      {jobs.progress && !jobs.prompt && !jobs.review && (
        <div className="lys-progress" role="status">
          <div>
            <Spinner />
            <b>{jobs.progress.label}</b>
            {!jobs.progress.system && (
              <>
                <span>
                  {jobs.progress.current} / {jobs.progress.total}
                </span>
                <IconButton icon={X} label="停止处理" onClick={jobs.cancel} />
              </>
            )}
          </div>
        </div>
      )}
      {dialog === 'archive' && <LibraryDialog shelf={view.shelf} archive={archive} close={resetView} />}
      {dialog === 'mark' && page && (
        <MarkEditor book={book} page={page} archive={archive} close={() => open(undefined)} />
      )}
      {dialog === 'table' && page && (
        <Suspense fallback={<Loading />}>
          <TableDialog
            key={page.id + imageVersion(page)}
            book={book}
            page={page}
            archive={archive}
            openStudio={props.openStudio}
            close={() => open(undefined)}
          />
        </Suspense>
      )}
      {dialog === 'remove' && page && (
        <Confirm
          title="移除本页？"
          danger
          action="移除"
          close={() => open(undefined)}
          confirm={() => archive.remove(page.id)}
        >
          将删除第 {book.pages.indexOf(page) + 1} 页和对应的识别文字。原始文件不受影响。
        </Confirm>
      )}
      {dialog === 'replace' && page && (
        <Confirm
          title="重新识别本页？"
          action="重新识别"
          close={() => open(undefined)}
          confirm={() => recognize(false, true)}
        >
          识别成功后将替换本页已有文字，包括手动修改。
        </Confirm>
      )}
      {dialog === 'export' && page && (
        <ExportDialog
          book={book}
          preferences={options}
          close={() => open(undefined)}
          recognize={() => recognize(true)}
          send={(type, config) => {
            setOptions({ ...config, searchable: false, proofread: false })
            open(undefined)
            void jobs.exportTo(book, page, type, config)
          }}
        />
      )}
    </div>
  )
}

export default function ScanStudio(props: ScanProps) {
  return <ScanSession key={props.scope} {...props} />
}

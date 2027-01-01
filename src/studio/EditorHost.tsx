import { Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Check, ChevronDown, Download, FileCheck2, Redo2, Save, Send, Undo2 } from 'lucide-react'
import type { StudioLocator, StudioProps } from './contract'
import { defaultNames, kindNames, summaryOf } from './model'
import { registerSave } from './library'
import { exportsFor, formatNames, renderFile } from './files'
import type { FileFormat } from './ingest'
import type { Draft } from './session'
import { Button, useStudio } from './shared'
import { openPdfExport } from '../core/pdf'
import { go, useData, scope as currentScope } from '../core/app'
import { Sparkles } from 'lucide-react'
import { createPortal } from 'react-dom'

const StudioActions = lazy(() => import('./StudioActions'))
const EditorCheck = lazy(() => import('../office/local'))
const SubmissionCheck = lazy(() => import('./documents/submission'))
const ComparePaper = lazy(() => import('../office/manuscript'))
const CompareSheet = lazy(() => import('../office/sheet-diff'))
const PaperEditor = lazy(() => import('./documents/PaperEditor'))
const PaperExport = lazy(() => import('./documents/PaperExport'))
const SheetEditor = lazy(() => import('./sheets/SheetEditor'))
const DeckEditor = lazy(() => import('./slides/DeckEditor'))
const SlideDelivery = lazy(() => import('./slides/Delivery'))
const ResearchEditor = lazy(() => import('./research/ResearchEditor'))
const PdfReader = lazy(() => import('./pdf/PdfReader'))

export function EditorHost({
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
  const { work: saved, status, error, undo, redo } = useSyncExternalStore(draft.subscribe, draft.read)
  // A diagnostic jump is a view change. Keep the registered Draft, its
  // revision and both history stacks untouched until the user actually edits.
  const [focus, reveal] = useState<{ revision: number; active: number }>()
  const work = useMemo(() => {
    const { content } = saved
    if (focus?.revision === saved.revision && (content.kind === 'sheet' || content.kind === 'slides'))
      return { ...saved, content: { ...content, active: focus.active } }
    return saved
  }, [saved, focus])
  const { scope, run, save, notify } = useStudio()
  const { title, kind, content, id } = work
  const exercise = useData((d) => d.projects.find((p) => p.exercise?.items.includes(id)))
  const hasReports = content.kind === 'sheet' && content.sheets.some((sheet) => sheet.pivot)
  const formats: FileFormat[] =
    content.kind === 'document' && content.references.length
      ? [...exportsFor[kind], 'bib', 'ris', 'json']
      : exportsFor[kind]
  const exportMenu = useRef<HTMLDetailsElement>(null)
  const [exporting, setExporting] = useState<'word' | 'review' | 'latex'>()
  useEffect(() => registerSave(scope, id, draft), [scope, id, draft])
  const [slidesPreview, reviewDeck] = useState(false)
  const [tools, showTools] = useState<'actions' | 'compare' | 'submission' | { check?: number }>()
  const [issueLocation, locate] = useState<StudioLocator>()
  const revealLocation = (target: StudioLocator) => {
    const page = target.sheet ?? target.slide
    if (page) reveal({ revision: saved.revision, active: page - 1 })
    locate(target)
  }
  const Compare = kind === 'sheet' ? CompareSheet : ComparePaper
  const editor = { title, id, locator: issueLocation || locator, change: draft.change }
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
  function exportNow(format: FileFormat, annotated = false) {
    if (exportMenu.current) exportMenu.current.open = false
    if (content.kind === 'slides' && format === 'pptx') {
      reviewDeck(true)
      return
    }
    if (content.kind === 'document' && format === 'zip') {
      setExporting('latex')
      return
    }
    if (
      content.kind === 'document' &&
      format === 'docx' &&
      (annotated || content.review?.threads.length || /\$|\\[([]|\\begin|\[\^/.test(content.text))
    ) {
      setExporting(annotated ? 'review' : 'word')
      return
    }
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
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229)
                e.currentTarget.blur()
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
        <Button
          className="lyx-smart-open"
          label="灵元工具"
          icon={Sparkles}
          onClick={() => showTools('actions')}
        >
          <span>灵元工具</span>
        </Button>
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
            {['document', 'sheet', 'slides', 'research'].includes(kind) && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  openPdfExport({ kind: 'office', work: draft.read().work })
                }}
              >
                <span>导出 PDF</span>
                <small>.pdf</small>
              </button>
            )}
            {formats.map((format) => (
              <button key={format} type="button" onClick={() => exportNow(format)}>
                <span>
                  {hasReports && format === 'xlsx'
                    ? 'Excel 整本（含明细）'
                    : kind === 'pdf' && format !== 'pdf'
                      ? '阅读笔记 · ' + formatNames[format]
                      : formatNames[format]}
                </span>
                <small>.{format}</small>
              </button>
            ))}
            {content.kind === 'document' && !!content.review?.threads.length && (
              <button type="button" onClick={() => exportNow('docx', true)}>
                <span>Word · 含批注</span>
                <small>.docx</small>
              </button>
            )}
            {(kind === 'document' || kind === 'sheet' || kind === 'slides') && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  const view = draft.read()
                  showTools({ check: view.status === 'ready' ? view.work.revision : undefined })
                }}
              >
                <span>检查导出</span>
                <FileCheck2 size={15} />
              </button>
            )}
            <button type="button" onClick={() => exportNow('lywork')}>
              <span>{hasReports ? '作品包（含明细和设置）' : '灵元作品包'}</span>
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
      {exercise && (
        <div className="lyx-learn-back">
          <span>{exercise.title} · 模拟数据</span>
          <button
            type="button"
            onClick={() =>
              run('正在保存练习', async () => {
                await draft.flush()
                if (currentScope() === scope) go('spaces', { project: exercise.id, projectTab: 'overview' })
              })
            }
          >
            返回练习
          </button>
        </div>
      )}
      {tools === 'actions' && (
        <Suspense fallback={null}>
          <StudioActions
            draft={draft}
            close={() => showTools(undefined)}
            review={() => showTools('submission')}
            compare={() => showTools('compare')}
          />
        </Suspense>
      )}
      {tools === 'compare' && (kind === 'document' || kind === 'sheet') && (
        <Suspense fallback={null}>
          {createPortal(
            <Compare
              key={id}
              editor={draft}
              id={id}
              locate={revealLocation}
              close={() => showTools(undefined)}
            />,
            document.body,
          )}
        </Suspense>
      )}
      {typeof tools === 'object' && (
        <Suspense fallback={null}>
          <EditorCheck
            draft={draft}
            requested={tools.check}
            close={() => showTools(undefined)}
            locate={revealLocation}
          />
        </Suspense>
      )}
      {tools === 'submission' && content.kind === 'document' && (
        <Suspense fallback={null}>
          <SubmissionCheck
            title={title}
            paper={content}
            close={() => showTools(undefined)}
            locate={locate}
          />
        </Suspense>
      )}
      {slidesPreview && content.kind === 'slides' && (
        <Suspense fallback={null}>
          <SlideDelivery
            title={title}
            deck={content}
            close={() => reviewDeck(false)}
            goto={(index) => {
              reviewDeck(false)
              draft.change({ ...content, active: index }, 'slide-selection')
            }}
          />
        </Suspense>
      )}
      {exporting && content.kind === 'document' && (
        <Suspense fallback={null}>
          <PaperExport
            title={title}
            paper={content}
            kind={exporting}
            locate={({ line, source }) => {
              const body = content.text
              let at = 0
              for (let i = 1; i < line; i++) {
                const next = body.indexOf('\n', at)
                if (next < 0) break
                at = next + 1
              }
              const start = source ? body.indexOf(source, at) : -1
              const end = body.indexOf('\n', at)
              if (start >= 0 && (end < 0 || start < end)) locate({ offset: start, length: source.length })
              else locate({ offset: at, length: (end < 0 ? body.length : end) - at })
            }}
            close={() => setExporting(undefined)}
          />
        </Suspense>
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

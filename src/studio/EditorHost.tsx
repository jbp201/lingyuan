import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Check, ChevronDown, Download, Redo2, Save, Send, Undo2 } from 'lucide-react'
import type { StudioLocator, StudioProps } from './contract'
import { defaultNames, kindNames, summaryOf } from './model'
import { registerSave, loadAttachment } from './library'
import { go, id as newId, scope as activeScope } from '../core/app'
import { exportsFor, formatNames, renderFile } from './files'
import type { FileFormat } from './ingest'
import type { Draft } from './session'
import { Button, useStudio } from './shared'
import { openPdfExport } from '../core/pdf'
import { reviseInChat } from '../core/material'
import { FileStack, Languages, LibraryBig, Sparkles } from 'lucide-react'
import { selectAnalysis } from '../core/pick-data'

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
  const { work, status, error, undo, redo } = useSyncExternalStore(draft.subscribe, draft.read)
  const { scope, run, save, notify } = useStudio()
  const { title, kind, content, id } = work
  const formats: FileFormat[] =
    content.kind === 'document' && content.references.length
      ? [...exportsFor[kind], 'bib', 'ris', 'json']
      : exportsFor[kind]
  const exportMenu = useRef<HTMLDetailsElement>(null)
  const [exporting, setExporting] = useState<'word' | 'review' | 'latex'>()
  useEffect(() => registerSave(scope, id, draft.flush), [scope, id, draft])
  const [slidesPreview, reviewDeck] = useState(false)
  const [issueLocation, locate] = useState<StudioLocator>()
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
            <button
              type="button"
              onClick={() => {
                if (exportMenu.current) exportMenu.current.open = false
                run('正在建立本机索引', async () => {
                  await draft.flush()
                  const { chatAbout } = await import('../knowledge/start-chat')
                  await chatAbout(id, scope)
                })
              }}
            >
              <span>加入知识库并提问</span>
              <LibraryBig size={15} />
            </button>
            {(kind === 'pdf' || kind === 'document') && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  run('正在准备双语精读', async () => {
                    await draft.flush()
                    if (scope !== activeScope()) return
                    const current = draft.read().work.content
                    go('bilingual', {
                      bilingualRequest: {
                        id: newId(),
                        itemId: id,
                        page: current.kind === 'pdf' ? current.page : undefined,
                      },
                    })
                  })
                }}
              >
                <span>打开双语精读</span>
                <Languages size={15} />
              </button>
            )}
            {kind === 'pdf' && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  run('正在打开 PDF 组卷', async () => {
                    await draft.flush()
                    const bytes = await loadAttachment(id, scope)
                    if (scope !== activeScope()) return
                    const name = draft.read().work.title.replace(/\.pdf$/i, '') + '.pdf'
                    const file = new File([Uint8Array.from(bytes)], name, { type: 'application/pdf' })
                    go('assemble', { assembleRequest: { id: newId(), files: [file] } })
                  })
                }}
              >
                <span>到 PDF 组卷编排原件</span>
                <FileStack size={15} />
              </button>
            )}
            {kind === 'sheet' && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  run('正在准备本机分析', async () => {
                    await draft.flush()
                    selectAnalysis({ workbookId: id, fresh: true })
                  })
                }}
              >
                <span>本机分析表格</span>
                <Sparkles size={15} />
              </button>
            )}
            {['document', 'sheet', 'slides'].includes(kind) && (
              <button
                type="button"
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false
                  run('正在准备修订', async () => {
                    await draft.flush()
                    await reviseInChat(id, draft.read().work.title)
                  })
                }}
              >
                <span>交给灵元修订副本</span>
                <Sparkles size={15} />
              </button>
            )}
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
                  {kind === 'pdf' && format !== 'pdf'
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

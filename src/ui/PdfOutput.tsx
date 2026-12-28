import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Download,
  FileCheck2,
  MonitorSmartphone,
  RefreshCw,
  Share2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { closePdfExport as close, type PdfSource } from '../core/pdf'
import type { PdfInput, PdfResult, SheetOptions } from '../pdf-export/contracts'
import { platform, isDesktop } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import { MAX_TRANSFER, formatBytes } from '../shared/lan'
import { openStudio, safeError, scope, toast } from '../core/app'
import { fileStem } from '../studio/model'
import { useHub } from '../sync/coordinator'
import { beginSend } from './Reach'
import { Modal, Field, Toggle, IconButton, Spinner, errorCaption } from './primitives'
import './pdf-output.css'

function Preview({ result }: { result: PdfResult }) {
  const [pdf, load] = useState<PDFDocumentProxy>()
  const [position, jump] = useState(1)
  const [zoom, mag] = useState(false)
  const [problem, fail] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true,
      release: (() => void) | undefined
    void import('../studio/pdf/pdf')
      .then(async ({ openPdf }) => {
        if (!live) return
        const job = openPdf(result.bytes)
        release = () => void job.destroy().catch(() => {})
        const doc = await job.promise
        if (live) load(doc)
      })
      .catch((e) => {
        if (live) fail(safeError(e))
      })
    return () => {
      live = false
      release?.()
    }
  }, [result])
  useEffect(() => {
    if (!pdf || !canvas.current) return
    const target = canvas.current
    let live = true,
      stop: (() => void) | undefined
    fail('')
    void pdf
      .getPage(position)
      .then(async (page) => {
        if (!live) return
        const measure = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({
          scale: Math.min(2.5, 1680 / Math.max(measure.width, measure.height)),
        })
        target.width = Math.ceil(viewport.width)
        target.height = Math.ceil(viewport.height)
        const job = page.render({ canvas: target, viewport })
        stop = () => job.cancel()
        await job.promise
        if (live) box.current?.scrollTo(0, 0)
      })
      .catch((e) => {
        if (live) fail(safeError(e))
      })
    return () => {
      live = false
      stop?.()
    }
  }, [pdf, position])
  return (
    <div className="ly-print-preview">
      <div className="ly-print-page" ref={box} data-zoom={zoom}>
        {problem ? (
          <p role="alert">{problem}</p>
        ) : !pdf ? (
          <Spinner />
        ) : (
          <canvas ref={canvas} aria-label={'PDF 第 ' + position + ' 页'} />
        )}
      </div>
      <div className="ly-print-pager">
        <IconButton
          icon={ArrowLeft}
          label="上一页"
          size={16}
          onClick={() => jump((n) => n - 1)}
          disabled={position <= 1}
        />
        <select aria-label="预览页" value={position} onChange={(e) => jump(Number(e.target.value))}>
          {Array.from({ length: result.pages }, (_, i) => (
            <option value={i + 1} key={i}>
              {i + 1} / {result.pages}
            </option>
          ))}
        </select>
        <IconButton
          icon={ArrowRight}
          label="下一页"
          size={16}
          onClick={() => jump((n) => n + 1)}
          disabled={position >= result.pages}
        />
        <IconButton
          icon={zoom ? ZoomOut : ZoomIn}
          label={zoom ? '适合宽度' : '放大预览'}
          size={16}
          onClick={() => mag(!zoom)}
        />
      </div>
    </div>
  )
}
function label(source: PdfSource) {
  return source.kind === 'text' ? source.title : source.work.title
}

export default function PdfOutput({ source }: { source: PdfSource }) {
  const content = source.kind === 'office' ? source.work.content : undefined
  const workbook = content?.kind === 'sheet' ? content : undefined
  const [opts, change] = useState<SheetOptions>({ sheet: workbook?.active ?? 0, repeatHeader: true })
  const [name, title] = useState(() => fileStem(label(source)))
  const [result, finish] = useState<PdfResult>()
  const [working, step] = useState('')
  const [error, problem] = useState('')
  const [saving, wait] = useState(false)
  const [saved, record] = useState('')
  const job = useRef<AbortController | undefined>(undefined)
  const hasPeer = useHub((s) => s.peers.length > 0)
  const configure = (edit: SheetOptions) => {
    change((value) => ({ ...value, ...edit }))
    problem('')
    finish(undefined)
    record('')
  }
  const generate = async () => {
    job.current?.abort()
    const controller = (job.current = new AbortController())
    const { signal } = controller
    step('正在读取本机字体')
    problem('')
    finish(undefined)
    try {
      const { inputForStudio, exportPdf } = await import('../pdf-export')
      signal.throwIfAborted()
      const input: PdfInput =
        source.kind === 'office'
          ? inputForStudio(source.work, { ...opts, range: opts.range?.trim() || undefined })
          : { kind: 'markdown', title: source.title, text: source.text }
      const value = await exportPdf(input, {
        signal,
        onProgress: (p) => {
          if (!signal.aborted) step(p.phase + (p.total > 0 ? ' · ' + p.done + ' / ' + p.total : ''))
        },
      })
      signal.throwIfAborted()
      finish(value)
    } catch (e) {
      if (!signal.aborted) problem(safeError(e))
    } finally {
      if (job.current === controller) step('')
    }
  }
  useEffect(() => {
    if (!workbook) void generate()
    return () => job.current?.abort()
  }, [])
  const cancel = () => {
    job.current?.abort()
    close()
  }
  const file = fileStem(name.replace(/\.pdf$/i, '')) + '.pdf'
  const deliver = async (action: 'save' | 'share' | 'library' | 'device') => {
    if (!result || working || saving) return
    const owner = scope()
    const mime = 'application/pdf'
    problem('')
    wait(true)
    try {
      if (action === 'library') {
        close()
        openStudio({ kind: 'pdf', title: file.slice(0, -4), file: { name: file, bytes: result.bytes } })
      } else if (action === 'device') {
        close()
        beginSend({ file: new File([Uint8Array.from(result.bytes)], file, { type: mime }) })
      } else {
        const send =
          action === 'share' ? platform.shareFile : isDesktop ? saveNewDesktopFile : platform.saveFile
        if (!send) throw new Error('当前设备不支持直接分享，请先保存。')
        await send(file, mime, result.bytes)
        if (owner !== scope()) return
        record(action === 'save' ? 'PDF 已保存' : '已打开系统分享')
        if (action === 'save') toast('PDF 已保存。')
      }
    } catch (e) {
      problem(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="导出 PDF"
      hint="在设备上排版，保存前可逐页检查。"
      close={cancel}
      wide={!!result}
      extra="ly-print"
      foot={
        <>
          <button className="btn" disabled={saving} onClick={cancel}>
            {working ? '停止并关闭' : '关闭'}
          </button>
          {result ? (
            <button
              className="btn primary"
              disabled={saving || !name.trim()}
              onClick={() => void deliver('save')}
            >
              {saving ? <Spinner /> : <Download size={16} />}保存 PDF
            </button>
          ) : (
            !working && (
              <button className="btn primary" onClick={() => void generate()}>
                <RefreshCw size={15} />
                {error ? '重新生成' : '生成预览'}
              </button>
            )
          )}
        </>
      }
    >
      <div className="ly-print-grid" data-ready={!!result}>
        {result && <Preview result={result} />}
        <div className="ly-print-options">
          <Field label="文件名称">
            <input
              value={name}
              aria-label="PDF 文件名称"
              maxLength={110}
              onChange={(e) => {
                title(e.target.value)
                record('')
              }}
            />
          </Field>
          {workbook && (
            <>
              <Field label="工作表">
                <select
                  aria-label="工作表"
                  value={String(opts.sheet)}
                  disabled={!!working}
                  onChange={(e) =>
                    configure({
                      sheet: e.target.value === 'all' ? 'all' : Number(e.target.value),
                      range: undefined,
                    })
                  }
                >
                  {workbook.sheets.map((sheet, n) => (
                    <option key={n} value={n}>
                      {sheet.name}
                    </option>
                  ))}
                  <option value="all">全部工作表</option>
                </select>
              </Field>
              {opts.sheet !== 'all' && (
                <Field label="打印区域" hint="留空使用当前工作表的全部内容。">
                  <input
                    value={opts.range || ''}
                    disabled={!!working}
                    placeholder="例如 A1:F36"
                    onChange={(e) => configure({ range: e.target.value.toUpperCase() })}
                  />
                </Field>
              )}
              {!working && (
                <>
                  <Field label="页面方向">
                    <select
                      aria-label="页面方向"
                      value={
                        opts.landscape === undefined ? 'auto' : opts.landscape ? 'landscape' : 'portrait'
                      }
                      onChange={(e) =>
                        configure({
                          landscape: e.target.value === 'auto' ? undefined : e.target.value === 'landscape',
                        })
                      }
                    >
                      <option value="auto">根据列数自动选择</option>
                      <option value="portrait">纵向</option>
                      <option value="landscape">横向</option>
                    </select>
                  </Field>
                  <div className="row spread">
                    <span>重复首行标题</span>
                    <Toggle
                      label="重复首行标题"
                      value={!!opts.repeatHeader}
                      onChange={(repeatHeader) => configure({ repeatHeader })}
                    />
                  </div>
                </>
              )}
            </>
          )}
          {content?.kind === 'document' && (
            <p className="footnote">导出当前正文，不附导师批注和版本记录。</p>
          )}
          {source.kind === 'text' && (
            <p className="footnote">仅包含所选文字和来源链接。附件与操作详情留在原对话。</p>
          )}
          {working && (
            <div className="ly-print-meter" role="status">
              <Spinner />
              {working}
            </div>
          )}
          {result && (
            <>
              <strong className="ly-print-ready">
                <FileCheck2 size={17} />共 {result.pages} 页 · {formatBytes(result.bytes.length)}
              </strong>
              {result.warnings.length > 0 && (
                <details className="ly-print-warnings" open>
                  <summary>有 {result.warnings.length} 项排版提示</summary>
                  {result.warnings.map((text, i) => (
                    <p key={i}>{text}</p>
                  ))}
                </details>
              )}
              <div className="ly-print-targets">
                <button
                  className="btn sm"
                  disabled={saving || result.bytes.length > 50 * 1024 * 1024}
                  onClick={() => void deliver('library')}
                >
                  <BookOpen size={15} />
                  存入科研办公
                </button>
                {platform.shareFile && (
                  <button className="btn sm" disabled={saving} onClick={() => void deliver('share')}>
                    <Share2 size={15} />
                    系统分享
                  </button>
                )}
                {hasPeer && result.bytes.length <= MAX_TRANSFER && (
                  <button className="btn sm" disabled={saving} onClick={() => void deliver('device')}>
                    <MonitorSmartphone size={15} />
                    发到配对设备
                  </button>
                )}
              </div>
            </>
          )}
          {saved && (
            <p className="success" role="status">
              {saved}
            </p>
          )}
          {errorCaption(error)}
        </div>
      </div>
    </Modal>
  )
}

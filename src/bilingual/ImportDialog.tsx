import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, FileText, FolderOpen, LibraryBig, NotebookPen, Search } from 'lucide-react'
import { safeError } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import { PageChoices } from '../scan/PageChoices'
import { pdfImage } from '../scan/pdf-import'
import { asRanges, parsePages } from '../scan/ranges'
import type { StudioSummary } from '../studio/contract'
import type { BilingualRequest } from './contract'
import { directionOf, label, readingTitle, type Direction, type Division, type Reading } from './model'
import { passages } from './passages'
import { accept, extract, sourceFor, type Manuscript, type PDFSource } from './sources'

export type Seed = BilingualRequest | 'paste' | 'studio'

export function DirectionSwitch({ value, change }: { value: Direction; change: (v: Direction) => void }) {
  return (
    <div className="switch-tabs lybi-direction" role="group" aria-label="翻译方向">
      {(['en-zh', 'zh-en'] as const).map((dir) => (
        <button
          key={dir}
          aria-pressed={dir === value}
          data-active={dir === value}
          onClick={() => change(dir)}
        >
          {label(dir)}
        </button>
      ))}
    </div>
  )
}

function StudioList({ owner, choose }: { owner: string; choose: (file: BilingualRequest) => void }) {
  const [items, setItems] = useState<StudioSummary[]>()
  const [query, search] = useState('')
  const [failed, fail] = useState(false)
  useEffect(() => {
    let live = true
    void import('../studio/library')
      .then(({ listStudioItems }) => listStudioItems(owner))
      .then((all) => {
        if (live) setItems(all.filter((item) => item.kind === 'document' || item.kind === 'pdf'))
      })
      .catch(() => {
        if (live) fail(true)
      })
    return () => {
      live = false
    }
  }, [owner])
  if (failed) return <p className="lybi-error">无法读取科研办公的作品列表。</p>
  if (!items) return <Spinner />
  const found = items.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <div className="stack">
      <label className="search-box">
        <Search size={16} />
        <input
          aria-label="查找科研办公作品"
          placeholder="查找文稿或 PDF"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {!found.length && (
        <p className="lybi-hint">{items.length ? '没有匹配的作品。' : '科研办公里还没有文稿或 PDF。'}</p>
      )}
      <div className="lybi-list">
        {found.map((entry) => (
          <button key={entry.id} onClick={() => choose({ id: crypto.randomUUID(), itemId: entry.id })}>
            <FileText size={17} />
            <span>
              <strong>{entry.title}</strong>
              <small>
                {entry.kind === 'pdf' ? 'PDF' : '文稿'} · {new Date(entry.updatedAt).toLocaleDateString()}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    </div>
  )
}

function PdfPages({ pdf, value, change }: { pdf: PDFSource; value: string; change: (v: string) => void }) {
  const render = useCallback(
    (page: number, signal: AbortSignal) => pdfImage(pdf.document, page, 265, signal),
    [pdf],
  )
  return (
    <div className="stack">
      <p className="lybi-hint">
        共 {pdf.document.numPages} 页 · {pdf.title}
      </p>
      <PageChoices count={pdf.document.numPages} render={render} value={value} change={change} />
    </div>
  )
}

export function ImportDialog({
  owner,
  seed,
  create,
  close,
}: {
  owner: string
  seed: Seed
  create: (book: Reading) => void
  close: () => void
}) {
  const [tab, select] = useState<'paste' | 'studio' | 'file'>(typeof seed === 'string' ? seed : 'file')
  const [title, name] = useState('')
  const [draft, edit] = useState('')
  const [division, divide] = useState<Division>('smart')
  const [direction, setDirection] = useState<Direction>('en-zh')
  const [manual, setManual] = useState(false)
  const [data, setData] = useState<Manuscript>()
  const [pdf, setPdf] = useState<PDFSource>()
  const [range, pick] = useState('')
  const [ocr, enableOcr] = useState(false)
  const [problem, fail] = useState('')
  const [busy, wait] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | undefined>(undefined)
  const handle = useRef<PDFSource | undefined>(undefined)
  const choosing = !!pdf && !data
  const selected = parsePages(range, pdf?.document.numPages ?? 0).pages
  const canCreate = !!data || (tab === 'paste' && !!draft.trim())

  function release() {
    task.current?.abort()
    handle.current?.close()
    handle.current = undefined
  }
  function reset(next: 'file' | 'paste' | 'studio') {
    release()
    select(next)
    wait('')
    fail('')
    setData(undefined)
    setPdf(undefined)
    enableOcr(false)
    name('')
    setManual(false)
    setDirection(directionOf(draft))
  }
  function ready(input: Manuscript) {
    setData(input)
    name(input.title)
    setDirection(
      directionOf(
        input.sections
          .slice(0, 3)
          .map((s) => s.text)
          .join('\n'),
      ),
    )
  }
  async function run(title: string, work: (signal: AbortSignal) => Promise<void>) {
    const controller = (task.current = new AbortController())
    wait(title)
    fail('')
    try {
      await work(controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) fail(safeError(error))
    } finally {
      if (task.current === controller && !controller.signal.aborted) wait('')
    }
  }
  function load(input: BilingualRequest) {
    reset('file')
    void run('正在读取本机原文', async (signal) => {
      const source = await sourceFor(input, owner, signal)
      if (signal.aborted) {
        if ('document' in source) source.close()
        return
      }
      if ('document' in source) {
        handle.current = source
        setPdf(source)
        pick(source.itemId || source.document.numPages === 1 ? String(source.current) : '')
      } else ready(source)
    })
  }
  useEffect(() => {
    if (typeof seed !== 'string') load(seed)
    return release
  }, [seed])
  function submit() {
    if (busy) return
    if (pdf && choosing) {
      if (!selected.length) return
      void run('正在提取文字', async (signal) => {
        const result = await extract(pdf, selected, ocr, signal, (n) =>
          wait(`正在提取 ${n} / ${selected.length} 页`),
        )
        if (!signal.aborted) ready(result)
      })
      return
    }
    if (!canCreate) return
    try {
      const rows = passages(data?.sections ?? [{ text: draft }], division)
      if (!rows.length) throw new Error('请添加可阅读的文字。')
      create({
        id: crypto.randomUUID(),
        title: readingTitle(title, rows[0].original),
        direction,
        rows,
        origin: data?.origin ?? '粘贴文字',
        skipped: data?.skipped ?? [],
        itemId: data?.itemId,
      })
    } catch (error) {
      fail(safeError(error))
    }
  }
  return (
    <Modal
      title={choosing ? '选择 PDF 页码' : '新建精读'}
      extra="lybi-modal lybi-import"
      close={close}
      foot={
        <>
          {problem && (
            <p role="alert" className="lybi-error">
              {problem}
            </p>
          )}
          {busy ? (
            <>
              <span role="status">
                <Spinner /> {busy}
              </span>
              <button className="btn" onClick={close}>
                取消
              </button>
            </>
          ) : (
            <>
              {data && pdf ? (
                <button
                  className="btn"
                  onClick={() => {
                    setData(undefined)
                    fail('')
                  }}
                >
                  重选页面
                </button>
              ) : (
                <button className="btn" onClick={close}>
                  取消
                </button>
              )}
              <button
                className="btn primary"
                disabled={choosing ? !selected.length : !canCreate}
                onClick={submit}
              >
                {choosing ? `提取 ${selected.length} 页` : '创建精读'}
              </button>
            </>
          )}
        </>
      }
    >
      <input
        ref={file}
        hidden
        type="file"
        accept={accept}
        data-bilingual-file=""
        onChange={(e) => {
          const chosen = e.target.files?.[0]
          e.target.value = ''
          if (chosen) load({ id: crypto.randomUUID(), file: chosen })
        }}
      />
      <div className="stack" inert={!!busy}>
        <div className="lybi-input-mode" role="group" aria-label="原文来源">
          <button
            data-active={tab === 'paste'}
            onClick={() => {
              if (tab !== 'paste') reset('paste')
            }}
          >
            <NotebookPen size={16} />
            粘贴文字
          </button>
          <button data-active={tab === 'file'} onClick={() => file.current?.click()}>
            <FolderOpen size={16} />
            选择文件
          </button>
          <button data-active={tab === 'studio'} onClick={() => reset('studio')}>
            <LibraryBig size={16} />
            科研办公
          </button>
        </div>
        {tab === 'studio' && <StudioList owner={owner} choose={load} />}
        {pdf && choosing && (
          <>
            {!busy && <PdfPages pdf={pdf} value={range} change={pick} />}
            {!!pdf.ocr && Object.keys(pdf.ocr).length > 0 && (
              <label className="lybi-check">
                <input type="checkbox" checked={ocr} onChange={(e) => enableOcr(e.target.checked)} />
                无文字层时，使用科研办公已保存的识别结果
              </label>
            )}
            <p className="lybi-hint">
              一次最多选 200 页。只读取文字，不会自动识图。双栏、公式和被遮盖的内容请核对后再翻译。
            </p>
          </>
        )}
        {(tab === 'paste' || data) && (
          <>
            <label className="field">
              <span>标题</span>
              <input
                value={title}
                maxLength={90}
                placeholder="留空时使用首段开头"
                onChange={(e) => name(e.target.value)}
              />
            </label>
            {data ? (
              <div className="lybi-excerpt">
                <strong>
                  {data.origin} · {data.sections.reduce((s, part) => s + part.text.length, 0)} 字符
                </strong>
                <p>{data.sections[0].text.slice(0, 320)}</p>
                {data.skipped.length > 0 && (
                  <p className="lybi-caution">未取到文字，跳过第 {asRanges(data.skipped)} 页。</p>
                )}
                {data.sections.some((s) => s.ocr) && (
                  <p className="lybi-caution">已采用部分识别结果，请核对文字。</p>
                )}
              </div>
            ) : (
              <label className="field">
                <span>原文</span>
                <textarea
                  rows={6}
                  placeholder="粘贴中英文原文，用空行分隔自然段"
                  value={draft}
                  spellCheck={false}
                  onChange={(e) => {
                    edit(e.target.value)
                    if (!manual) setDirection(directionOf(e.target.value))
                  }}
                />
              </label>
            )}
            <div className="lybi-import-controls">
              <DirectionSwitch
                value={direction}
                change={(v) => {
                  setManual(true)
                  setDirection(v)
                }}
              />
              <select
                aria-label="分段方式"
                className="input"
                value={division}
                onChange={(e) => divide(e.target.value as Division)}
              >
                <option value="smart">智能分段</option>
                <option value="blank">按空行分段</option>
                <option value="line">每行一段</option>
              </select>
            </div>
            <p className="lybi-hint">
              长段会自动拆开。精读副本仅在本机保存，不修改原件。创建时不调用模型。
            </p>
          </>
        )}
        {tab === 'file' && !data && !pdf && !busy && (
          <p className="lybi-hint">支持 TXT、Markdown、DOCX 和可提取文字的 PDF。</p>
        )}
      </div>
    </Modal>
  )
}

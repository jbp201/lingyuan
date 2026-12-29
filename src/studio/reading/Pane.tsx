import { useEffect, useRef, useState } from 'react'
import {
  BookOpenCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Highlighter,
  ListTree,
  LoaderCircle,
  Minus,
  NotebookPen,
  PanelTopOpen,
  Plus,
  Search,
  X,
  SlidersHorizontal,
} from 'lucide-react'
import { Button, Dialog, Tabs } from '../shared'
import { PdfContents } from '../pdf/PdfContents'
import { SearchPdf, type PageHit } from '../pdf/SearchPdf'
import { defaultLayer, excerptMatches, textOf } from './capture'
import { useRoom } from './context'
import { stampOf } from './documents'
import { navigate, originOf, position, type Layer, type Side } from './model'
import { ImageView, selectedText, TextView, type Span } from './PageView'
import { usePage } from './usePage'

interface Props {
  side: Side
  linked: boolean
  unlink: () => void
}
export function Pane({ side, linked, unlink }: Props) {
  const { study, readers, store, show, status, focus, refresh, openOriginal } = useRoom()
  const item = study.positions[side]
  const file = study.files.find((f) => f.id === item.file)
  const { reader, page, error } = usePage(readers, file?.missing ? '' : item.file, item.page)
  const restore = file?.missing ? originOf(study, file) : undefined
  const tag = side.toUpperCase()
  const [zoom, magnify] = useState(1)
  const [field, type] = useState<string>()
  const [query, search] = useState(false)
  const [directory, browse] = useState(false)
  const [tools, reveal] = useState(false)
  const [hit, target] = useState<PageHit>()
  const [version, choose] = useState<Layer>()
  const [selected, pick] = useState<Span>()
  const [proofStamp, checked] = useState<{ value: string; stamp: string }>()
  const body = useRef<HTMLDivElement>(null)
  const bookmarked = reader?.notes.bookmarks ?? []
  const clip = focus[side]
  const located = clip?.file === item.file && clip.page === item.page ? clip : undefined
  const marked = located?.quote
  const found = hit?.page === item.page ? hit : undefined
  const preferred = version ?? (found ? (found.ocr ? 'ocr' : 'pdf') : marked?.layer)
  const layer = page ? (preferred && textOf(page, preferred) ? preferred : defaultLayer(page)) : 'pdf'
  const shownLayer = item.view === 'image' ? 'pdf' : layer
  const text = page ? textOf(page, shownLayer) : ''
  const compared = marked && page ? textOf(page, marked.layer) : ''
  const waiting = !!compared && proofStamp?.value !== compared
  const matched =
    marked &&
    page &&
    !waiting &&
    proofStamp?.stamp === marked.pageStamp &&
    located?.stamp === reader?.stamp &&
    excerptMatches(page, marked)
  const match = found
    ? found.ocr === (shownLayer === 'ocr') &&
      text.slice(found.at, found.at + found.text.length) === found.text
      ? found
      : undefined
    : matched && marked.layer === shownLayer
      ? marked
      : undefined
  const region = located?.stamp === reader?.stamp ? located?.region : undefined
  useEffect(() => {
    let live = true
    if (compared)
      void stampOf(compared)
        .then((stamp) => {
          if (live) checked({ value: compared, stamp })
        })
        .catch(() => {
          if (live) checked({ value: compared, stamp: '' })
        })
    else checked(undefined)
    return () => {
      live = false
    }
  }, [compared])
  useEffect(() => {
    type(undefined)
    pick(undefined)
    choose(undefined)
  }, [item.page, item.file, clip?.id])
  useEffect(() => {
    if (!reader || !file) return
    const pages = reader.pdf.numPages
    if (reader.title !== file.title || file.pages !== pages || !file.checksum) {
      store.update((s) => ({
        ...s,
        files: s.files.map((f) =>
          f.id === reader.id
            ? {
                ...f,
                title: reader.title,
                checksum: f.checksum ?? reader.stamp,
                pages,
                last: Math.min(f.last, pages),
              }
            : f,
        ),
      }))
    }
  }, [reader, file?.pages, file?.title, file?.checksum, store])
  useEffect(() => {
    pick(undefined)
    if (!page || !text) return
    function onSelect() {
      if (!body.current) return
      const span = selectedText(body.current, text)
      if (span) pick(span)
    }
    document.addEventListener('selectionchange', onSelect)
    return () => document.removeEventListener('selectionchange', onSelect)
  }, [page, text, item.view, zoom])

  function go(n: number, result?: PageHit) {
    type(undefined)
    try {
      const next = navigate(study, side, n, linked)
      store.update(() =>
        result?.ocr ? position(next, side, { ...next.positions[side], view: 'text' }) : next,
      )
      target(result)
      choose(result?.ocr ? 'ocr' : undefined)
      pick(undefined)
    } catch (e) {
      status(e instanceof Error ? e.message : '请重新检查页码。')
    }
  }
  function switchFile(id: string) {
    const next = study.files.find((f) => f.id === id)
    if (!next) return show({ kind: 'sources', side })
    unlink()
    store.update((s) => position(s, side, { file: next.id, page: next.last, view: 'image' }))
  }
  function jump(page: number) {
    browse(false)
    go(page)
  }
  function changeView(view: 'image' | 'text') {
    store.update((s) => position(s, side, { ...item, view }))
  }
  function capture() {
    const span =
      selected && text.slice(selected.at, selected.at + selected.text.length) === selected.text
        ? selected
        : undefined
    show({
      kind: 'capture',
      from: {
        file: item.file,
        page: item.page,
        layer: span ? shownLayer : page ? defaultLayer(page) : undefined,
        span,
      },
    })
  }
  return (
    <section className="lyrd-pane" data-side={side} data-tools={tools} aria-label={`阅读窗 ${tag}`}>
      <div className="lyrd-pane-title">
        <b>{tag}</b>
        <select aria-label={`${tag} 窗资料`} value={item.file} onChange={(e) => switchFile(e.target.value)}>
          {!file && <option value="">选择 PDF</option>}
          {study.files.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
          <option value="+">添加或管理资料…</option>
        </select>
        {file && (
          <>
            <Button
              className="lyrd-tight-toggle"
              onClick={() => changeView(item.view === 'image' ? 'text' : 'image')}
            >
              {item.view === 'image' ? '文字' : '原页'}
            </Button>
            <Button
              icon={Search}
              label={`检索 ${tag} 窗全文`}
              disabled={!reader}
              onClick={() => search(true)}
            />
            <Button
              className="lyrd-tight-tools"
              label={`${tag} 窗工具`}
              icon={SlidersHorizontal}
              aria-expanded={tools}
              onClick={() => reveal(!tools)}
            />
            <Button
              icon={PanelTopOpen}
              label={`在单篇阅读器中打开 ${tag} 窗原件`}
              disabled={!!file.missing}
              onClick={() => openOriginal(item.file, { page: item.page })}
            />
          </>
        )}
      </div>
      {!file ? (
        <div className="lyrd-empty">
          <FilePlus2 size={30} />
          <strong>选择{side === 'b' ? '对照' : '阅读'}资料</strong>
          <p>可在两窗打开同一篇的不同页面。</p>
          <Button tone="soft" onClick={() => show({ kind: 'sources', side })}>
            添加 PDF
          </Button>
          {study.files.length === 1 && (
            <Button onClick={() => switchFile(study.files[0].id)}>打开《{study.files[0].title}》</Button>
          )}
        </div>
      ) : (
        <>
          <div className="lyrd-pane-tools">
            <Tabs
              label={`${tag} 窗视图`}
              options={[
                ['image', '原页'],
                ['text', '文字'],
              ]}
              value={item.view}
              onChange={changeView}
            />
            {item.view === 'image' ? (
              <div className="lyrd-zoom">
                <Button
                  icon={Minus}
                  label={`缩小 ${tag} 窗`}
                  disabled={zoom <= 0.75}
                  onClick={() => magnify(zoom - 0.25)}
                />
                <button title="适应宽度" onClick={() => magnify(1)}>
                  {Math.round(zoom * 100)}%
                </button>
                <Button
                  icon={Plus}
                  label={`放大 ${tag} 窗`}
                  disabled={zoom >= 3}
                  onClick={() => magnify(zoom + 0.25)}
                />
              </div>
            ) : page?.original && page.ocr ? (
              <select
                className="lyrd-layer-select"
                aria-label={`${tag} 窗文字来源`}
                value={layer}
                onChange={(e) => choose(e.target.value as Layer)}
              >
                <option value="pdf">文字层</option>
                <option value="ocr">已有 OCR</option>
              </select>
            ) : (
              <small>{layer === 'ocr' ? '已有 OCR' : '文字层'}</small>
            )}
            <Button
              icon={file.record?.confirmed ? Check : BookOpenCheck}
              tone={file.record?.confirmed ? 'soft' : 'plain'}
              disabled={!!file.missing}
              label={`核对 ${tag} 窗题录`}
              onClick={() => show({ kind: 'bind', file: file.id })}
            >
              {file.record?.confirmed ? '已关联' : file.suggestion || file.record ? '待核对' : '题录'}
            </Button>
          </div>
          <div ref={body} className="lyrd-body">
            {reader &&
              page &&
              (selected ||
                (marked && !matched && !waiting) ||
                (shownLayer === 'ocr' && page.ocr) ||
                region) && (
                <div className="lyrd-page-tip">
                  <span>
                    {selected
                      ? `已选 ${selected.text.length} 字，可点「摘录」`
                      : marked && !matched && !waiting
                        ? '旧摘录位置已变化，请重新核对。'
                        : region
                          ? '已定位框选区域'
                          : '识别文字请对照原页核实。'}
                  </span>
                  {selected && (
                    <Button
                      label={`清除 ${tag} 窗选区`}
                      icon={X}
                      onClick={() => {
                        pick(undefined)
                        document.getSelection()?.removeAllRanges()
                      }}
                    />
                  )}
                </div>
              )}
            {file.missing ? (
              <div className="lyrd-empty">
                <strong>缺少 PDF 原件</strong>
                <p>已保留工作集记录。可一并迁入对应文件，或重新选择同一版 PDF。</p>
                {restore ? (
                  <Button tone="soft" onClick={() => show({ kind: 'restore', clip: restore })}>
                    找回原件
                  </Button>
                ) : (
                  <Button onClick={() => show({ kind: 'sources' })}>管理资料</Button>
                )}
              </div>
            ) : error ? (
              <div className="lyrd-empty">
                <p role="alert" className="lyrd-issue">
                  {error}
                </p>
                <Button tone="outline" onClick={refresh}>
                  重试读取
                </Button>
                {reader && <Button onClick={() => go(1)}>回到首页</Button>}
              </div>
            ) : !reader || !page ? (
              <div className="lyrd-empty">
                <LoaderCircle size={20} className="lyx-spin" />
                正在读取原件
              </div>
            ) : item.view === 'image' ? (
              <ImageView reader={reader} page={page} zoom={zoom} focus={match} region={region} />
            ) : text ? (
              <TextView body={text} focus={match} />
            ) : (
              <div className="lyrd-empty">
                <p>本页没有可提取的文字。可以先记观点，或回单篇阅读器识别扫描页。</p>
                <Button tone="outline" onClick={() => changeView('image')}>
                  查看原页
                </Button>
              </div>
            )}
          </div>
          <div className="lyrd-nav">
            <Button
              label={`${tag} 窗上一页`}
              icon={ChevronLeft}
              disabled={item.page <= 1 || !reader}
              onClick={() => go(item.page - 1)}
            />
            <input
              aria-label={`${tag} 窗页码`}
              inputMode="numeric"
              value={field ?? item.page}
              maxLength={7}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) go(Number(field ?? item.page))
              }}
              onBlur={() => {
                if (field !== undefined) go(Number(field))
              }}
            />
            <small>/ {file.pages}</small>
            <Button
              label={`${tag} 窗下一页`}
              icon={ChevronRight}
              disabled={item.page >= file.pages || !reader}
              onClick={() => go(item.page + 1)}
            />
            <Button
              icon={ListTree}
              label={`${tag} 窗目录与书签`}
              disabled={!reader}
              onClick={() => browse(true)}
            />
            <Button
              label={`带入 ${tag} 窗 PDF 摘注`}
              icon={NotebookPen}
              disabled={!reader}
              onClick={() => show({ kind: 'imports', file: file.id, page: item.page })}
            />
            <Button
              tone="primary"
              label={`${tag} 窗摘录与观点`}
              icon={Highlighter}
              disabled={!reader || !page}
              onMouseDown={(e) => e.preventDefault()}
              onClick={capture}
            >
              摘录
            </Button>
          </div>
          {directory && reader && (
            <Dialog title={`目录与书签 · ${tag} 窗`} onClose={() => browse(false)}>
              <div className="lyrd-form lyx-stack">
                <strong>{reader.title}</strong>
                {!!bookmarked.length && (
                  <details className="lyx-details">
                    <summary>我的书签 · {bookmarked.length} 页</summary>
                    <div className="lyx-wrap">
                      {[...bookmarked]
                        .sort((a, b) => a - b)
                        .map((n) => (
                          <Button key={n} onClick={() => jump(n)}>
                            第 {n} 页
                          </Button>
                        ))}
                    </div>
                  </details>
                )}
                <PdfContents doc={reader.pdf} go={jump} />
              </div>
            </Dialog>
          )}
          {query && reader && (
            <SearchPdf
              doc={reader.pdf}
              ocr={reader.notes.ocr}
              nativeFirst
              close={() => search(false)}
              go={(n, result) => {
                search(false)
                go(n, result)
              }}
            />
          )}
        </>
      )}
    </section>
  )
}

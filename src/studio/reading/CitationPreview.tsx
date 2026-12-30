import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Minus, Plus, RefreshCw } from 'lucide-react'
import { changeEvent } from '../library'
import { Button, Tabs, useStudio } from '../shared'
import { textOf } from './capture'
import { hasOriginalBlock, type LinkedPage } from './citation-pages'
import { Readers, stampOf } from './documents'
import { ImageView, TextView, type Span } from './PageView'
import { usePage } from './usePage'
import './room.css'

export default function CitationPreview({ item, text }: { item: LinkedPage; text: string }) {
  const { scope, open } = useStudio()
  const [epoch, refresh] = useState(0)
  const [view, change] = useState<'image' | 'text'>('image')
  const [zoom, scale] = useState(1)
  const [digest, checked] = useState<{ body: string; stamp: string }>()
  const readers = useMemo(() => new Readers(scope), [scope, epoch])
  const { documentId, page: number } = item.link
  const anchor = item.anchor
  const { reader, page, error } = usePage(readers, documentId, number)
  const body = (page && (anchor ? textOf(page, anchor.layer) : page.original || page.ocr)) || ''
  useEffect(() => {
    const listener = (e: Event) => {
      const info = (e as CustomEvent<{ scope: string; id: string }>).detail
      if (info.scope === scope && info.id === documentId) refresh((n) => n + 1)
    }
    window.addEventListener(changeEvent, listener)
    return () => window.removeEventListener(changeEvent, listener)
  }, [scope, documentId])
  useEffect(() => {
    if (!anchor || !body) return
    let live = true
    void stampOf(body)
      .then((stamp) => {
        if (live) checked({ body, stamp })
      })
      .catch(() => {
        if (live) checked({ body, stamp: '' })
      })
    return () => {
      live = false
    }
  }, [anchor, body])
  let focus: Span | undefined
  const failed =
    error ||
    (anchor && reader && reader.stamp !== anchor.fileStamp
      ? 'PDF 文件与保存位置时不同。'
      : anchor && page && !body
        ? '原来的文字层或识别文字已不可用。'
        : '')
  const verified =
    anchor &&
    digest?.body === body &&
    digest.stamp === anchor.pageStamp &&
    Number.isSafeInteger(anchor.offset) &&
    Number.isSafeInteger(anchor.length) &&
    anchor.offset >= 0 &&
    anchor.length > 0 &&
    anchor.offset + anchor.length <= body.length
  if (anchor && verified && !failed)
    focus = { at: anchor.offset, text: body.slice(anchor.offset, anchor.offset + anchor.length) }
  const same = focus && hasOriginalBlock(text, item.calls, focus.text)
  return (
    <>
      <div className="lyx-line lyrd-wrap">
        <Tabs
          label="关联页视图"
          value={view}
          onChange={change}
          options={[
            ['image', '原页'],
            ['text', '文字'],
          ]}
        />
        {view === 'image' && (
          <div className="lyx-inline">
            <Button
              label="缩小关联页"
              icon={Minus}
              disabled={zoom <= 1}
              onClick={() => scale(zoom - 0.5)}
            />
            <Button label="放大关联页" icon={Plus} disabled={zoom >= 3} onClick={() => scale(zoom + 0.5)} />
          </div>
        )}
        <Button label="重新读取关联原件" icon={RefreshCw} onClick={() => refresh((n) => n + 1)} />
      </div>
      {failed ? (
        <p className="lyrd-warning" role="alert">
          {failed} 无法确认上次记录的原句。
        </p>
      ) : !reader || !page ? (
        <p>正在打开原件…</p>
      ) : (
        <>
          <div className="lyrd-proof">
            {view === 'image' ? (
              <ImageView
                reader={reader}
                page={page}
                zoom={zoom}
                focus={anchor?.layer === 'pdf' ? focus : undefined}
              />
            ) : body ? (
              <TextView body={body} focus={focus} />
            ) : (
              <p className="lyrd-empty">本页没有可提取的文字。</p>
            )}
          </div>
          {!anchor ? (
            <p className="lyrd-tip">这条阅读链接只记录了关联页，没有精确的原句位置。请核对实际出处。</p>
          ) : digest?.body !== body ? (
            <small>比对文字位置…</small>
          ) : !focus ? (
            <p className="lyrd-warning" role="alert">
              原文或位置已变化，未高亮旧摘录。
            </p>
          ) : (
            <>
              <p className="lyrd-extract">{focus.text}</p>
              {body.indexOf(focus.text) !== body.lastIndexOf(focus.text) && (
                <small>本页有相同文字。当前显示保存的摘录位置，请结合上下文核对。</small>
              )}
              {anchor.layer === 'ocr' && (
                <p className="lyrd-warning">摘录来自 OCR。请切到文字视图查看高亮，并对照原页核实。</p>
              )}
              <p className={same ? 'lyrd-tip' : 'lyrd-warning'}>
                {same
                  ? '已核对原页。保存的原句与本稿中紧邻同题录、同页码引文的摘录段一致。'
                  : '已定位保存的原句，本稿未找到相同的配对摘录段。请核对是否改写或移动。'}
              </p>
            </>
          )}
          <div>
            <Button
              icon={ExternalLink}
              tone="outline"
              onClick={() =>
                open(
                  documentId,
                  focus && anchor
                    ? {
                        page: number,
                        offset: focus.at,
                        length: focus.text.length,
                        pdfTarget: {
                          quote: focus.text,
                          layer: anchor.layer,
                          pageStamp: anchor.pageStamp,
                          fileStamp: anchor.fileStamp,
                        },
                      }
                    : { page: number },
                )
              }
            >
              打开 PDF 原件
            </Button>
          </div>
        </>
      )}
      <p className="lyx-muted">这里只核对当前设备上的原页和文稿文字，不验证题录真伪或观点是否成立。</p>
    </>
  )
}

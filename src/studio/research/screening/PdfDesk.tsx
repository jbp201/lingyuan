import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, FilePlus2, FileText } from 'lucide-react'
import { openArticle, anchorFor, type Article, type Requested } from './original'
import { FullText, type Place } from './FullText'
import { stampOf } from '../../reading/documents'
import { Button, Dialog, useStudio } from '../../shared'
import { errorText, uid } from '../../model'
import { createStudioItem, listStudioItems } from '../../library'
import { readLocalFile } from '../../ingest'
import type { StudioSummary } from '../../contract'
import { useTask } from '../../reading/useTask'
import { heading, type Link, type RecordItem } from './model'
import { candidatesFor } from './material'
import { Notice, Progress } from './pieces'

interface Props {
  entry: RecordItem
  current?: Link
  related: Map<string, number>
  close: () => void
  bind: (link?: Link) => void
}
export default function PdfDesk({ entry, current, close, bind, related }: Props) {
  const { scope } = useStudio()
  const task = useTask()
  const [files, list] = useState<StudioSummary[]>()
  const [query, search] = useState('')
  const [limit, more] = useState(45)
  const [choice, open] = useState<Requested | undefined>(() => (current?.id ? current : undefined))
  const [replace, accept] = useState(false)
  const [view, set] = useState<Article>()
  const [place, ready] = useState<Place>()
  const [error, fail] = useState('')
  const pick = useRef<HTMLInputElement>(null)
  const hints = useMemo(() => new Map([...related, ...candidatesFor(entry)]), [entry, related])
  useEffect(() => {
    let live = true
    void listStudioItems(scope)
      .then((all) => {
        if (live)
          list(
            all
              .filter((i) => i.kind === 'pdf')
              .sort((a, b) => Number(hints.has(b.id)) - Number(hints.has(a.id))),
          )
      })
      .catch((e) => {
        if (live) fail(errorText(e))
      })
    return () => {
      live = false
    }
  }, [scope, hints])
  useEffect(() => {
    set(undefined)
    ready(undefined)
    accept(false)
    fail('')
    task.fail('')
    if (!choice) return
    const controller = new AbortController()
    const { signal } = controller
    void openArticle(scope, choice, signal)
      .then((article) => {
        if (!signal.aborted) set(article)
      })
      .catch((e) => {
        if (!signal.aborted) fail(errorText(e))
      })
    return () => controller.abort()
  }, [scope, choice])
  const changed = !!(current && view && current.stamp !== view.stamp)
  const matched = useMemo(
    () => (current && view && view.stamp === current.stamp ? { ...current, id: view.id } : undefined),
    [view, current],
  )
  const matches = (files ?? []).filter((i) => i.title.toLowerCase().includes(query.trim().toLowerCase()))
  function confirm() {
    if (!choice || !view || !place || (changed && !replace)) return
    void task.run('保留本机全文位置', async (signal) => {
      const file = choice.file ? await readLocalFile(choice.file) : undefined
      if (file && (await stampOf(file.bytes)) !== view.stamp)
        throw new Error('所选文件已变化，请重新核对。')
      const anchor = place.hit ? await anchorFor(view, place.page, place.hit) : undefined
      signal.throwIfAborted()
      const item = file
        ? await createStudioItem(
            { kind: 'pdf', id: uid(), file: { ...file, name: file.name.replace(/\.pdf$/i, '') + '.pdf' } },
            scope,
          )
        : choice
      signal.throwIfAborted()
      bind({ id: item.id, title: item.title, page: place.page.number, stamp: view.stamp, anchor })
    })
  }
  return (
    <Dialog
      title="核对本机全文"
      wide
      onClose={() => {
        if (!task.busy) close()
      }}
      footer={
        <>
          <Progress task={task} />
          {!task.busy && (
            <>
              {current && <Button onClick={() => bind()}>解除关联</Button>}
              <Button onClick={close}>返回</Button>
              {view && (
                <Button tone="primary" disabled={!place || (changed && !replace)} onClick={confirm}>
                  {choice?.file
                    ? '存入作品库并关联'
                    : changed
                      ? '关联新版原件'
                      : place?.hit
                        ? '关联此处'
                        : '关联此页'}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="lysc-stack" inert={task.busy}>
        <strong>
          {entry.code} · {heading(entry)}
        </strong>
        {error && (
          <p className="lysc-alert" role="alert">
            {error}
          </p>
        )}
        {choice ? (
          <>
            <div className="lysc-line">
              <Button icon={ArrowLeft} onClick={() => open(undefined)}>
                换一份
              </Button>
              <small className="lyx-flex">{choice.title}</small>
            </div>
            {changed && (
              <div className="lysc-warn">
                <p>文件内容与上次不同，未套用旧页码和文字范围。请重新核对版本。</p>
                <label className="lyx-check">
                  <input type="checkbox" checked={replace} onChange={(e) => accept(e.target.checked)} />
                  改用这份文件替换原定位
                </label>
              </div>
            )}
            {current && !current.id && matched && (
              <Notice>文件指纹相符，已打开保存定位的第 {matched.page} 页。请核对后确认关联。</Notice>
            )}
            {!view && !error && <small role="status">打开 PDF…</small>}
            {view && (
              <>
                <FullText
                  article={view}
                  current={matched}
                  start={matched?.page ?? (changed ? 1 : choice.page)}
                  ready={ready}
                />
                <small>
                  请核对题录和原文。保存位置不会改变筛选判断。
                  {choice.file ? '确认后会在科研办公新建 PDF 副本。' : ''}
                </small>
              </>
            )}
          </>
        ) : (
          <>
            {current && !current.id && (
              <Notice>
                此备份保留了第 {current.page} 页的位置。请选择同一份 PDF，核对文件内容后再恢复关联。
              </Notice>
            )}
            <Notice>
              可回看作品库里的原件，也可先从本机打开。只有确认关联后才新增文件副本或记下页码。
            </Notice>
            <input
              ref={pick}
              type="file"
              hidden
              accept=".pdf,application/pdf"
              aria-label="选择本机全文 PDF"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) open({ id: '', title: file.name, page: 1, file })
              }}
            />
            <Button tone="outline" icon={FilePlus2} onClick={() => pick.current?.click()}>
              从本机打开 PDF
            </Button>
            <input
              type="search"
              aria-label="查找已有 PDF"
              value={query}
              placeholder="查找作品库中的 PDF"
              onChange={(e) => {
                search(e.target.value)
                more(45)
              }}
            />
            <div className="lysc-rows">
              {matches.slice(0, limit).map((item) => (
                <button
                  key={item.id}
                  onClick={() => open({ id: item.id, title: item.title, page: hints.get(item.id) || 1 })}
                >
                  <span>
                    <FileText size={15} /> {item.title}
                  </span>
                  <small>
                    {hints.has(item.id)
                      ? related.has(item.id)
                        ? '其他重复来源的阅读位置 · 请核对'
                        : '原题录已有阅读链接 · 请核对'
                      : '科研办公 PDF'}
                  </small>
                </button>
              ))}
            </div>
            {files && !matches.length && <small>没有匹配的本机 PDF。</small>}
            {matches.length > limit && <Button onClick={() => more(limit + 45)}>继续显示</Button>}
          </>
        )}
      </div>
    </Dialog>
  )
}

import { useEffect, useRef, useState } from 'react'
import { BookOpen, Check, Search, TextSelect } from 'lucide-react'
import type { StudioSummary } from '../../studio/contract'
import { listStudioItems } from '../../studio/library'
import { errorText } from '../../studio/model'
import { availability } from '../freshness'
import { readWindow, searchKnowledge } from '../search'
import { cards, chosenSources } from '../storage'
import type { KnowledgeHit } from '../contract'
import { Dialog, ErrorLine } from '../ui'
import {
  fieldOrder,
  fields,
  uuid,
  type Field,
  type Study,
  type Support,
  type WorkspaceProps,
} from './model'
import { readPage, verify } from './verify'
import { PageImage } from './PageImage'

type Mode = 'pdf' | 'cards' | 'source' | 'abstract'
interface SourceText {
  title: string
  location: string
  body: string
  type: Support['type']
  page?: number
  pdf?: string
  documentStamp?: string
  hit?: KnowledgeHit
}
interface Props {
  api: WorkspaceProps
  row: Study
  initial: Field
  editing?: Support
  add: (item: Support) => void
  close: () => void
}
const fromHit = (hit: KnowledgeHit): SourceText => ({
  title: hit.source.title,
  body: hit.quote,
  location: hit.label,
  type: 'hit',
  hit,
})
export function Capture({ api, row, initial, editing, add, close }: Props) {
  const pdfLink = row.source?.readings?.[0]
  const preferred =
    editing?.pdf || pdfLink?.documentId || (row.material?.kind === 'pdf' ? row.material.originId : '')
  const first: Mode = editing?.hit
    ? 'cards'
    : editing?.type === 'abstract'
      ? 'abstract'
      : preferred
        ? 'pdf'
        : row.material
          ? 'source'
          : api.picks?.length
            ? 'cards'
            : 'pdf'
  const [mode, tab] = useState<Mode>(first)
  const [field, assign] = useState<Field>(initial)
  const [works, list] = useState<StudioSummary[]>([])
  const [picked, setCards] = useState<KnowledgeHit[]>([])
  const [pdf, select] = useState(preferred)
  const [number, page] = useState(String(editing?.page || pdfLink?.page || 1))
  const [query, type] = useState('')
  const [found, hits] = useState<KnowledgeHit[]>([])
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [image, view] = useState(false)
  const [context, read] = useState<SourceText | undefined>(editing?.hit ? fromHit(editing.hit) : undefined)
  const [quote, copy] = useState(editing?.quote || '')
  const [printedPage, print] = useState(editing?.printedPage || '')
  const [confirm, check] = useState(false)
  const original = useRef<HTMLTextAreaElement>(null)
  const current = useRef<AbortController | null>(null)
  const claim = row.values[field].trim()
  const auxiliary =
    context?.type === 'abstract' ||
    context?.hit?.source.kind === 'note' ||
    context?.hit?.kind === 'record' ||
    context?.hit?.kind === 'annotation'
  const valid = !!context && !!quote.trim() && context.body.includes(quote.trim()) && quote.length <= 1800
  const modes: Mode[] = [
    ...(!row.material || row.material.kind === 'pdf' ? ['pdf' as const] : []),
    'cards',
    ...(row.material ? ['source' as const] : []),
    ...(row.source?.abstract ? ['abstract' as const] : []),
  ]
  function load(value?: SourceText, suggest = false) {
    view(false)
    read(value)
    check(false)
    print('')
    copy(suggest && value && value.body.length <= 1800 ? value.body : '')
    fail('')
  }
  function useHit(hit: KnowledgeHit) {
    load(fromHit(hit), true)
  }
  useEffect(() => {
    let active = true
    void Promise.all([listStudioItems(api.scope), cards(api.scope)])
      .then(([items, saved]) => {
        if (!active) return
        list(items.filter((i) => i.kind === 'pdf' && (!row.material || row.material.originId === i.id)))
        const all = [...(api.picks || []), ...saved.map((c) => c.hit)]
        const unique = [...new Map(all.map((hit) => [hit.id, hit])).values()]
        setCards(
          unique.filter(
            (h) =>
              (!row.material || h.source.id === row.material.id) && (h.source.kind !== 'note' || api.notes),
          ),
        )
      })
      .catch((e) => active && fail(errorText(e)))
    return () => {
      active = false
      current.current?.abort()
    }
  }, [api.scope])
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    wait(true)
    fail('')
    try {
      await task(controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) fail(errorText(error))
    } finally {
      if (controller === current.current) {
        current.current = null
        wait(false)
      }
    }
  }
  const pageText = (id: string, n: number, preserve = false) =>
    run(async (signal) => {
      const info = await readPage({ scope: api.scope, signal }, id, n)
      if (signal.aborted) return
      if (!info.text) throw new Error('这一页没有可用文字。请先在 PDF 阅读器中识别图像。')
      load({
        body: info.text,
        type: info.ocr ? 'ocr' : 'pdf',
        title: info.title,
        location: '第 ' + n + ' 页 / 共 ' + info.total + ' 页',
        page: n,
        pdf: id,
        documentStamp: info.stamp,
      })
      if (preserve && editing) {
        copy(editing.quote)
        print(editing.printedPage || '')
      }
    })
  const lookup = () =>
    run(async (signal) => {
      if (!row.material) return
      const ids = [row.material.id]
      const index = (
        await availability(api.scope, await chosenSources(api.scope, ids), api.notes || [], signal)
      )[0]
      if (!index || index.status !== 'ready')
        throw new Error('资料尚未建立索引或原件有变化。请先在知识库更新。')
      const matches = query.trim()
        ? await searchKnowledge({
            query,
            notes: api.notes || [],
            scope: api.scope,
            sourceIds: ids,
            limit: 20,
            signal,
          })
        : await readWindow(api.scope, index, 0, 15)
      if (signal.aborted) return
      hits(matches)
      if (!matches.length) fail('没有找到匹配原文。')
    })
  const excerpt = () => {
    const body = row.source?.abstract
    if (body) load({ title: row.label, body, type: 'abstract', location: '题录摘要' })
  }
  useEffect(() => {
    if (editing?.pdf && editing.page) void pageText(editing.pdf, editing.page, true)
    if (first === 'source') void lookup()
    if (first === 'abstract') {
      excerpt()
      if (editing) {
        copy(editing.quote)
        print(editing.printedPage || '')
      }
    }
  }, [])
  const changeMode = (next: Mode) => {
    tab(next)
    load()
    if (next === 'abstract') excerpt()
    if (next === 'source') void lookup()
  }
  const save = () =>
    run(async (signal) => {
      if (!valid || !context) return
      const item: Support = {
        id: editing?.id || uuid(),
        quote: quote.trim(),
        claim,
        field,
        title: context.title,
        location: context.location,
        page: context.page,
        pdf: context.pdf,
        hit: context.hit,
        type: context.type,
        documentStamp: context.documentStamp,
        printedPage: printedPage.trim() || undefined,
        checked: confirm && claim && !auxiliary ? Date.now() : undefined,
      }
      const result = await verify({ scope: api.scope, notes: api.notes, signal }, [
        { ...row, evidence: [item] },
      ])
      if (signal.aborted) return
      const evidence = result.proofs.get(item.id)
      if (!evidence?.available) throw new Error(evidence?.text || '未能核对摘录。')
      if (
        row.evidence.some(
          (existing) =>
            existing.id !== item.id &&
            existing.field === item.field &&
            existing.quote === item.quote &&
            existing.pdf === item.pdf &&
            existing.page === item.page &&
            existing.hit?.id === item.hit?.id,
        )
      )
        throw new Error('此字段已有相同摘录。')
      add(item)
      close()
    })
  const options = mode === 'cards' ? picked : found
  return (
    <Dialog
      title={editing ? '重新核对证据' : '关联原文证据'}
      hint={row.label}
      close={close}
      wide
      footer={
        <>
          <span className="lyr-caption flex-1">
            {busy ? '正在读取或核对…' : quote.length + ' / 1800 字符'}
          </span>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={() => void save()} disabled={busy || !valid}>
            <Check size={15} />
            {confirm ? '确认关联' : '保存摘录'}
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span>对应的提取字段</span>
          <select
            value={field}
            onChange={(e) => {
              assign(e.target.value as Field)
              check(false)
            }}
          >
            {fieldOrder.map((key) => (
              <option value={key} key={key}>
                {fields[key]}
              </option>
            ))}
          </select>
        </label>
        <div className="lyr-quote">
          {claim || '该字段尚未填写。可以先保存摘录，填写后再确认其与字段的关系。'}
        </div>
        <div className="switch-tabs">
          {modes.map((key) => (
            <button key={key} disabled={busy} data-active={mode === key} onClick={() => changeMode(key)}>
              {{ pdf: 'PDF 原页', cards: '证据夹', source: '来源正文', abstract: '摘要' }[key]}
            </button>
          ))}
        </div>
        {mode === 'pdf' ? (
          <>
            {!!row.source?.readings?.length && (
              <div className="row wrap">
                {row.source.readings.map((r, i) => (
                  <button
                    key={i}
                    className="chip"
                    disabled={busy}
                    onClick={() => {
                      select(r.documentId)
                      page(String(r.page))
                      load()
                      void pageText(r.documentId, r.page)
                    }}
                  >
                    <BookOpen size={14} />
                    <span>
                      {r.title} · 第 {r.page} 页
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="lyr-pdf-picker">
              <select
                className="input"
                value={pdf}
                aria-label="选择 PDF"
                disabled={busy}
                onChange={(e) => {
                  select(e.target.value)
                  page('1')
                  load()
                }}
              >
                <option value="">选择本机 PDF 原件</option>
                {works.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </select>
              <input
                className="input"
                type="number"
                min={1}
                aria-label="PDF 页序"
                value={number}
                disabled={busy}
                onChange={(e) => {
                  page(e.target.value)
                  load()
                }}
              />
              <button
                className="btn"
                disabled={busy || !pdf || Number(number) < 1}
                onClick={() => void pageText(pdf, Number(number))}
              >
                读取本页
              </button>
            </div>
            <p className="lyr-caption">
              按 PDF 阅读器的页序读取。印刷页码可在下方另填。请确认 PDF 确实对应这篇文献。
            </p>
          </>
        ) : (
          mode !== 'abstract' && (
            <>
              {mode === 'source' && (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void lookup()
                  }}
                >
                  <input
                    type="search"
                    className="input"
                    placeholder="从本条资料检索关键词"
                    value={query}
                    onChange={(e) => type(e.target.value)}
                  />
                  <button className="btn" disabled={busy}>
                    <Search size={16} />
                    查找
                  </button>
                </form>
              )}
              <div className="lyr-hit-list">
                {options.map((hit) => (
                  <button
                    key={hit.id}
                    data-active={context?.hit?.id === hit.id}
                    onClick={() => useHit(hit)}
                  >
                    <strong>
                      {hit.source.title} · {hit.label}
                    </strong>
                    <span>{hit.quote.slice(0, 140)}</span>
                  </button>
                ))}
                {!options.length && !busy && (
                  <p className="lyr-caption">暂无片段。可先从知识库收藏原文，或直接从 PDF 页提取。</p>
                )}
              </div>
            </>
          )
        )}
        {context && (
          <>
            <div className="row spread">
              <span className="lyr-caption">
                {context.location}
                {context.type === 'ocr' ? ' · OCR' : ''}
              </span>
              <button
                className="text-btn"
                onClick={() => {
                  const el = original.current
                  if (!el || el.selectionStart === el.selectionEnd) {
                    fail('请先在原文中划选要摘录的文字。')
                    return
                  }
                  copy(context.body.slice(el.selectionStart, el.selectionEnd))
                  check(false)
                  fail('')
                }}
              >
                <TextSelect size={15} />
                提取选区
              </button>
            </div>
            {context.pdf && context.page && (
              <>
                <button className="btn sm" onClick={() => view(!image)}>
                  {image ? '收起原页图像' : '对照 PDF 原页图像'}
                </button>
                {image && <PageImage scope={api.scope} id={context.pdf} page={context.page} />}
              </>
            )}
            <textarea
              className="input lyr-source-text"
              ref={original}
              rows={6}
              aria-label="核对原文"
              readOnly
              value={context.body}
            />
            <label className="field">
              <span>原文摘录</span>
              <textarea
                value={quote}
                rows={3}
                placeholder="划选上方原文，或粘贴原句。"
                onChange={(e) => {
                  copy(e.target.value)
                  check(false)
                }}
              />
              {quote && !valid && (
                <small className="danger">
                  {quote.length > 1800 ? '请缩短摘录。' : '原文中没有完全一致的连续文字。'}
                </small>
              )}
            </label>
            {(context.pdf || context.hit?.source.kind === 'pdf') && (
              <label className="field">
                <span>印刷页码（可选）</span>
                <input
                  maxLength={35}
                  value={printedPage}
                  onChange={(e) => {
                    print(e.target.value)
                    check(false)
                  }}
                  placeholder="如 21–22"
                />
              </label>
            )}
            {auxiliary ? (
              <p className="lyr-note">摘要、个人标注与笔记仅作为辅助材料，不能代替对原文的核对。</p>
            ) : (
              <label className="lyr-check">
                <input
                  type="checkbox"
                  checked={confirm}
                  disabled={!valid || !claim}
                  onChange={(e) => check(e.target.checked)}
                />
                <span>
                  我已对照原件，确认来源与本条记录一致，摘录支持上方字段。
                  {context.type === 'ocr' ? '已对照纸面图像核实 OCR。' : ''}
                </span>
              </label>
            )}
          </>
        )}
        <ErrorLine message={error} clear={() => fail('')} />
      </div>
    </Dialog>
  )
}

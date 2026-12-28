import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  LoaderCircle,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  ScanText,
  Trash2,
} from 'lucide-react'
import { typeLabel } from './contract'
import type { KnowledgeHit, KnowledgeSource } from './contract'
import type { CurrentIndex } from './freshness'
import { errorText } from '../studio/model'
import { readWindow } from './search'
import { removeSource, type Evidence } from './storage'
import { Dialog, ErrorLine, SourceIcon, sourceInfo } from './ui'

const highlightPattern = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/(\p{Script=Han})(?=\p{Script=Han})/gu, '$1\\s*')
export function PassageText({
  quote,
  terms,
  full = false,
}: {
  quote: string
  terms: string[]
  full?: boolean
}) {
  const regex = useMemo(
    () => (terms.length ? new RegExp('(' + terms.map(highlightPattern).join('|') + ')', 'giu') : null),
    [terms],
  )
  const [open, set] = useState(false)
  const long = quote.length > 280 && !full
  const found = regex ? quote.search(regex) : -1
  let start = long && !open ? Math.max(0, Math.min(quote.length - 280, found - 95)) : 0
  if (/[\uDC00-\uDFFF]/.test(quote[start])) start--
  let end = start + 280
  if (/[\uD800-\uDBFF]/.test(quote[end - 1])) end++
  const sample = !long || open ? quote : quote.slice(start, end)
  return (
    <p className="lyk-quote">
      {start > 0 && '…'}
      {regex ? sample.split(regex).map((text, i) => (i % 2 ? <mark key={i}>{text}</mark> : text)) : sample}
      {start + sample.length < quote.length && '…'}
      {long && (
        <button className="text-btn" onClick={() => set(!open)}>
          {open ? '收起' : '展开'}
        </button>
      )}
    </p>
  )
}

export interface HitActions {
  original: (source: KnowledgeSource, hit?: KnowledgeHit) => void
  inspect: (hit: KnowledgeHit) => void
  similar: (hit: KnowledgeHit) => void
  bookmark: (hit: KnowledgeHit) => void
  annotate: (hit: KnowledgeHit) => void
  collect: (hit: KnowledgeHit) => void
  active: (hit: KnowledgeHit) => boolean
  saved: Map<string, Evidence>
  selected: Set<string>
}

export function Result({
  hit,
  actions,
  terms,
}: {
  hit: KnowledgeHit
  actions: HitActions
  terms: string[]
}) {
  const card = actions.saved.get(hit.id)
  const selected = actions.selected.has(hit.id)
  const ready = actions.active(hit)
  const title = card ? '取消收藏' : '收藏片段'
  return (
    <article className="lyk-result" data-selected={selected}>
      <div className="row">
        <button
          className="lyk-location"
          onClick={() => actions.original(hit.source, hit)}
          disabled={!ready}
          title="打开出处"
        >
          <SourceIcon kind={hit.source.kind} />
          <span className="row-data">
            <strong>
              {hit.source.title} <ArrowUpRight size={13} />
            </strong>
            <small>
              {hit.label}
              {hit.kind && hit.kind !== 'text' ? ' · ' + typeLabel[hit.kind] : ''}
            </small>
          </span>
        </button>
        <button
          className={'icon-btn' + (card ? ' active' : '')}
          disabled={!card && !ready}
          aria-label={title}
          title={title}
          onClick={() => actions.bookmark(hit)}
        >
          <Bookmark size={17} fill={card ? 'currentColor' : 'none'} />
        </button>
      </div>
      <PassageText quote={hit.quote} terms={terms} />
      {card?.memo && <p className="lyk-memo">{card.memo}</p>}
      {!ready ? (
        <span className="lyk-stale">原件已更新或移除。这是历史摘录，请核对原文。</span>
      ) : (
        <div className="lyk-result-tools">
          <button className="text-btn subtle" onClick={() => actions.inspect(hit)}>
            <ScanText size={15} />
            上下文
          </button>
          <button className="text-btn subtle" onClick={() => actions.similar(hit)}>
            <FileSearch size={15} />
            相似段落
          </button>
          <button className="text-btn subtle" onClick={() => actions.annotate(hit)}>
            <MessageSquarePlus size={15} />
            {card?.memo ? '改批注' : '批注'}
          </button>
          <button
            className={'lyk-collect' + (selected ? ' chosen' : '')}
            aria-pressed={selected}
            onClick={() => actions.collect(hit)}
          >
            {selected ? <Check size={15} /> : <Plus size={15} />}
            {selected ? '已选' : '选为证据'}
          </button>
        </div>
      )}
    </article>
  )
}

interface ReaderProps {
  scope: string
  index: CurrentIndex
  start?: KnowledgeHit
  terms: string[]
  actions: HitActions
  openUrl?: (url: string) => void
  rebuild: () => void
  close: () => void
  refresh: () => Promise<void>
}
export function Reader({
  scope,
  index,
  start,
  actions,
  terms,
  openUrl,
  rebuild,
  close,
  refresh,
}: ReaderProps) {
  const { source, status } = index
  const [at, visit] = useState(start?.ordinal || 0)
  const [parts, set] = useState<KnowledgeHit[]>([])
  const [error, fail] = useState('')
  const [deleting, confirm] = useState(false)
  const [loading, wait] = useState(status === 'ready')
  const [copied, copiedId] = useState('')
  const ready = status === 'ready'
  const current = parts.find((hit) => hit.ordinal === at)
  const selected = !!current && actions.selected.has(current.id)
  const pinned = !!current && actions.saved.has(current.id)
  useEffect(() => {
    if (!ready) return
    let live = true
    wait(true)
    void readWindow(scope, index, at - 1, at > 0 ? 3 : 2)
      .then((rows) => {
        if (!live) return
        if (!rows.length) fail('来源已更新，请重新打开。')
        set(rows)
      })
      .catch((e) => live && fail(errorText(e)))
      .finally(() => {
        if (live) wait(false)
      })
    return () => {
      live = false
    }
  }, [scope, at, index, ready])
  const remove = async () => {
    try {
      await removeSource(scope, source.id)
      await refresh()
      close()
    } catch (err) {
      fail(errorText(err))
    }
  }
  const copy = async (hit: KnowledgeHit) => {
    try {
      await navigator.clipboard.writeText(
        hit.quote + '\n—— ' + source.title + ' · ' + hit.label + (hit.url ? '\n' + hit.url : ''),
      )
      copiedId(hit.id)
    } catch {
      fail('无法访问剪贴板。可以选中文字手动复制。')
    }
  }
  const locate = (hit?: KnowledgeHit) => {
    close()
    actions.original(source, hit)
  }
  return (
    <Dialog
      title={source.title}
      hint={sourceInfo(index)}
      close={close}
      wide
      footer={
        deleting ? (
          <>
            <button className="btn" onClick={() => confirm(false)}>
              取消
            </button>
            <button className="btn negative" onClick={() => void remove()}>
              移除索引和收藏
            </button>
          </>
        ) : (
          <>
            <button
              className="icon-btn"
              aria-label="移除来源"
              title="移除来源"
              onClick={() => confirm(true)}
            >
              <Trash2 size={17} />
            </button>
            {status !== 'missing' && (
              <button className="btn" onClick={rebuild}>
                <RefreshCw size={15} />
                更新索引
              </button>
            )}
            {current && ready && (
              <button
                className={'btn' + (selected ? '' : ' primary')}
                onClick={() => actions.collect(current)}
              >
                {selected ? <Check size={15} /> : <Plus size={15} />}
                {selected ? '已选为证据' : '选为证据'}
              </button>
            )}
            {status !== 'missing' && (
              <button className="btn" onClick={() => locate(ready ? current : undefined)}>
                打开原文 <ArrowUpRight size={15} />
              </button>
            )}
          </>
        )
      }
    >
      <ErrorLine message={error} clear={() => fail('')} />
      {deleting ? (
        <p className="explain">
          将从所有专题中移除此来源，同时删除对应的索引、收藏和批注。原笔记或办公作品会保留。综述提取记录单独保存，移除索引后相关摘录会标记为待核对。
        </p>
      ) : !ready ? (
        <p className="explain">
          {status === 'changed'
            ? '来源内容有更新，请重新建立索引。之前选择的段落已从提问范围中移除。'
            : '找不到原件。这个来源不会参与检索或提问。'}
        </p>
      ) : (
        <div className="lyk-reader">
          {!!source.unreadablePages && (
            <p className="lyk-stale">
              {source.unreadablePages} 页未提取到文字，请对照原件或尝试启用本机 OCR 后更新索引。
            </p>
          )}
          <div className="row spread lyk-jump">
            <button
              className="icon-btn"
              aria-label="上一段"
              disabled={at <= 0}
              onClick={() => visit(at - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <form
              className="row"
              key={at}
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                const ordinal = Number(form.get('ordinal'))
                if (Number.isInteger(ordinal) && ordinal >= 1 && ordinal <= source.count) visit(ordinal - 1)
              }}
            >
              <input
                type="number"
                className="input"
                min={1}
                max={source.count}
                name="ordinal"
                aria-label="跳转到段落"
                defaultValue={at + 1}
              />
              <span>/ {source.count} 段</span>
              <button className="text-btn">跳转</button>
            </form>
            <button
              className="icon-btn"
              aria-label="下一段"
              disabled={at + 1 >= source.count}
              onClick={() => visit(at + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          {loading && !parts.length && <LoaderCircle size={20} className="spin" />}
          {parts.map((hit) =>
            hit.id === current?.id ? (
              <section className="lyk-reader-focus" key={hit.id}>
                <div className="row spread">
                  <strong>{hit.label}</strong>
                  {hit.kind && <span className="tag">{typeLabel[hit.kind]}</span>}
                </div>
                <PassageText quote={hit.quote} terms={terms} full />
                <div className="row wrap">
                  <button className="text-btn" onClick={() => void copy(hit)}>
                    <Copy size={14} />
                    {copied === hit.id ? '已复制出处' : '复制含出处'}
                  </button>
                  <button className="text-btn" onClick={() => actions.bookmark(hit)}>
                    <Bookmark size={14} />
                    {pinned ? '取消收藏' : '收藏片段'}
                  </button>
                  <button className="text-btn" onClick={() => actions.similar(hit)}>
                    <FileSearch size={14} />
                    相似段落
                  </button>
                  {hit.url && openUrl && (
                    <button className="text-btn" onClick={() => openUrl(hit.url!)}>
                      <ExternalLink size={14} />
                      来源链接
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <button className="lyk-neighbour" key={hit.id} onClick={() => visit(hit.ordinal!)}>
                <strong>{hit.label}</strong>
                <span>{hit.quote}</span>
              </button>
            ),
          )}
        </div>
      )}
    </Dialog>
  )
}

export function Annotate({
  hit,
  card,
  close,
  save,
  remove,
  deleting,
}: {
  hit: KnowledgeHit
  card?: Evidence
  close: () => void
  save: (card: Evidence) => Promise<void>
  remove: () => Promise<void>
  deleting?: boolean
}) {
  const [memo, edit] = useState(card?.memo || '')
  const [error, fail] = useState('')
  const [confirm, ask] = useState(!!deleting)
  const [busy, wait] = useState(false)
  const submit = async () => {
    if (busy) return
    wait(true)
    try {
      if (confirm) await remove()
      else await save({ hit, memo: memo.trim(), created: card?.created || Date.now(), updated: Date.now() })
      close()
    } catch (e) {
      fail(errorText(e))
      wait(false)
    }
  }
  return (
    <Dialog
      title={confirm ? '取消收藏' : '收藏与批注'}
      hint={hit.source.title + ' · ' + hit.label}
      close={close}
      footer={
        <>
          {card && !confirm && (
            <button className="icon-btn" aria-label="取消收藏" onClick={() => ask(true)}>
              <Trash2 size={16} />
            </button>
          )}
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className={'btn ' + (confirm ? 'negative' : 'primary')}
            disabled={busy}
            onClick={() => void submit()}
          >
            {confirm ? '移除收藏与批注' : '保存到证据夹'}
          </button>
        </>
      }
    >
      <ErrorLine message={error} />
      {confirm ? (
        <p>取消收藏会同时删除这条个人批注。原文与知识库索引会保留。</p>
      ) : (
        <div className="stack">
          <div className="soft-box">
            <PassageText quote={hit.quote} terms={[]} />
          </div>
          <label className="field">
            <span>我的批注</span>
            <textarea
              rows={4}
              value={memo}
              placeholder="记录支持的论点、适用条件或疑问…"
              maxLength={4000}
              onChange={(e) => edit(e.target.value)}
            />
            <small>仅保存在本机，提问时不会附带这条个人批注。</small>
          </label>
        </div>
      )}
    </Dialog>
  )
}

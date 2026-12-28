import { useEffect, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, LibraryBig, Search, Send, X } from 'lucide-react'
import { data, go, safeError, scope, ui } from '../core/app'
import type { Attachment } from '../core/types'
import { Modal, Row, Spinner, Toggle, errorCaption } from '../ui/primitives'
import { typeLabel, type KnowledgeHit } from './contract'
import { sources, topics, type Topic } from './storage'
import { availability, type CurrentIndex } from './freshness'
import { searchKnowledge } from './search'
import { chatEvidence, verifySelection } from './evidence'
import './chat-search.css'

interface Props {
  automatic: boolean
  initial?: string[]
  question: string
  attachments: Attachment[]
  close: () => void
  apply: (files: Attachment[], ids: string[] | undefined, send: boolean) => void
}
const ready = (v: CurrentIndex) => v.status === 'ready'
export default function ChatSearch({ automatic, initial, question, attachments, close, apply }: Props) {
  const [owner] = useState(scope)
  const [thread] = useState(() => ui().thread)
  const [catalog, populate] = useState<CurrentIndex[]>()
  const [groups, categorize] = useState<Topic[]>([])
  const [scopeOpen, expand] = useState(!automatic)
  const [title, narrow] = useState('')
  const [topic, group] = useState('')
  const [ids, choose] = useState(() => new Set(initial))
  const [remember, follow] = useState(!!initial?.length)
  const [term, type] = useState(question.slice(0, 2400))
  const [hits, display] = useState<KnowledgeHit[]>()
  const [checked, mark] = useState<Set<string>>(new Set())
  const [busy, wait] = useState<'search' | 'checking'>()
  const [error, fail] = useState('')
  const [omitted, warn] = useState(0)
  const [limit, more] = useState(50)
  const request = useRef<AbortController>(null)
  const bound = () => scope() === owner && ui().thread === thread
  const remaining = Math.max(0, 10 - attachments.length)
  const selected = (hits || []).filter((h) => checked.has(h.id))
  const filter = groups.find((t) => t.id === topic)
  const visible = (catalog || []).filter(
    (i) =>
      (!filter || filter.sourceIds.includes(i.source.id)) &&
      (!title || i.source.title.toLocaleLowerCase().includes(title.trim().toLocaleLowerCase())),
  )
  const available = visible.filter(ready).map((i) => i.source.id)
  const all = !!available.length && available.every((id) => ids.has(id))
  const reset = () => {
    request.current?.abort()
    wait(undefined)
    display(undefined)
    mark(new Set())
    fail('')
  }
  const run = async (list = Array.from(ids), checkFirst = false) => {
    if (!list.length || !term.trim()) return
    reset()
    const ctl = (request.current = new AbortController())
    wait('search')
    try {
      const result = await searchKnowledge({
        scope: owner,
        notes: data().notes,
        sourceIds: list,
        query: term,
        diverse: true,
        limit: 18,
        signal: ctl.signal,
      })
      if (!bound() || ctl.signal.aborted) return
      const items = result.filter((hit) => !attachments.some((f) => f.evidence?.id === hit.id))
      display(items)
      mark(new Set(checkFirst ? items.slice(0, Math.min(3, remaining)).map((h) => h.id) : []))
      expand(false)
    } catch (e) {
      if (!ctl.signal.aborted && bound()) fail(safeError(e))
    } finally {
      if (ctl === request.current) wait(undefined)
    }
  }
  useEffect(() => {
    const load = new AbortController()
    void Promise.all([sources(owner), topics(owner)])
      .then(async ([indexes, t]) => {
        const items = await availability(owner, indexes, data().notes, load.signal)
        if (load.signal.aborted || !bound()) return
        populate(items)
        categorize(t)
        const first = items.filter((i) => ready(i) && ids.has(i.source.id)).map((i) => i.source.id)
        choose(new Set(first))
        warn(ids.size - first.length)
        if (automatic && first.length && term.trim()) void run(first, true)
        else expand(true)
      })
      .catch((e) => {
        if (!load.signal.aborted) fail(safeError(e))
      })
    return () => {
      load.abort()
      request.current?.abort()
    }
  }, [owner])
  const done = async (skip = false) => {
    if (!bound() || busy === 'checking') return
    const chosen = skip ? [] : selected
    request.current?.abort()
    const ctl = (request.current = new AbortController())
    wait('checking')
    fail('')
    try {
      if (chosen.length) await verifySelection(owner, data().notes, chosen, ctl.signal)
      if (!bound() || ctl.signal.aborted) return
      if (ui().attachments !== attachments || ui().draft !== question)
        throw new Error('草稿已经改变，请重新选择证据。')
      apply(chatEvidence(chosen), remember && ids.size ? Array.from(ids) : undefined, automatic)
    } catch (e) {
      if (!ctl.signal.aborted && bound()) fail(safeError(e))
    } finally {
      if (ctl === request.current) wait(undefined)
    }
  }
  const change = (next: Set<string>) => {
    reset()
    choose(next)
  }
  const manage = () => {
    close()
    go('knowledge', { project: ui().project })
  }
  const confirm = automatic ? '带入并发送' : '加入草稿'
  const disable = !selected.length && !(remember && ids.size && !automatic)
  return (
    <Modal
      title={automatic ? '发送前核对证据' : '从知识库找证据'}
      extra="lyk-chat"
      close={close}
      hint="在本机按关键词查找。只会附上你勾选的文字和位置。"
      foot={
        <>
          {automatic ? (
            <button className="text-btn" disabled={busy === 'checking'} onClick={() => void done(true)}>
              这次不附摘录
            </button>
          ) : (
            <button className="text-btn" onClick={manage}>
              管理知识库
            </button>
          )}
          <span className="flex-1" />
          <button className="btn primary" disabled={!!busy || disable} onClick={() => void done()}>
            {busy === 'checking' ? <Spinner /> : automatic ? <Send size={15} /> : <Check size={15} />}
            {selected.length ? confirm + ' · ' + selected.length : automatic ? confirm : '仅记住范围'}
          </button>
        </>
      }
    >
      {errorCaption(error)}
      {!catalog && !error && (
        <div className="loading">
          <Spinner />
          正在核对原始材料…
        </div>
      )}
      {catalog?.length === 0 && (
        <div className="lyk-no-index">
          <BookOpen size={27} />
          <strong>还没有可查找的资料</strong>
          <p>到知识库添加笔记、PDF 或办公作品，建立本机索引后再检索。当前草稿会保留。</p>
          <button className="btn" onClick={manage}>
            前往知识库
          </button>
        </div>
      )}
      {!!catalog?.length && (
        <>
          <div className="lyk-chat-scope">
            <button type="button" aria-expanded={scopeOpen} onClick={() => expand(!scopeOpen)}>
              <LibraryBig size={17} />
              <b>{ids.size ? '已选 ' + ids.size + ' 份来源' : '选择检索范围'}</b>
              <small>{scopeOpen ? '收起' : '调整'}</small>
              <ChevronDown size={15} />
            </button>
            {scopeOpen && (
              <>
                <div className="lyk-chat-filters">
                  <input
                    type="search"
                    className="input"
                    value={title}
                    onChange={(e) => {
                      narrow(e.target.value)
                      more(50)
                    }}
                    placeholder="筛选来源名称"
                    aria-label="筛选来源名称"
                  />
                  {groups.length > 0 && (
                    <select
                      className="input"
                      aria-label="选择知识库专题"
                      value={topic}
                      onChange={(e) => {
                        group(e.target.value)
                        more(50)
                      }}
                    >
                      <option value="">全部专题</option>
                      {groups.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="lyk-chat-batch">
                  <button
                    className="text-btn"
                    disabled={!available.length}
                    onClick={() =>
                      change(
                        all
                          ? new Set([...ids].filter((id) => !available.includes(id)))
                          : new Set([...ids, ...available]),
                      )
                    }
                  >
                    {all ? '取消本组' : '选择本组'} · {available.length}
                  </button>
                  <button
                    className="text-btn subtle"
                    disabled={!ids.size}
                    onClick={() => change(new Set())}
                  >
                    清空范围
                  </button>
                </div>
                <div className="lyk-chat-files">
                  {visible.slice(0, limit).map((i) => (
                    <label key={i.source.id}>
                      <input
                        type="checkbox"
                        checked={ids.has(i.source.id)}
                        disabled={!ready(i)}
                        onChange={(e) => {
                          const next = new Set(ids)
                          if (e.target.checked) next.add(i.source.id)
                          else next.delete(i.source.id)
                          change(next)
                        }}
                      />
                      <span>{i.source.title}</span>
                      <small>
                        {ready(i)
                          ? i.source.count + ' 段'
                          : i.status === 'changed'
                            ? '请更新索引'
                            : '原件已移除'}
                      </small>
                    </label>
                  ))}
                  {!visible.length && <small>当前筛选条件没有匹配的来源。</small>}
                  {visible.length > limit && (
                    <button className="text-btn" onClick={() => more(limit + 50)}>
                      显示更多来源
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          {omitted > 0 && (
            <div className="lyk-chat-warning">
              上次有 {omitted} 份资料已变化或不可用，本次跳过。请在知识库中更新索引。
            </div>
          )}
          <form
            className="lyk-chat-query"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy) void run()
            }}
          >
            <input
              className="input"
              aria-label="检索知识库"
              placeholder="输入问题或关键词"
              value={term}
              maxLength={2400}
              onChange={(e) => {
                type(e.target.value)
                reset()
              }}
            />
            {busy === 'search' ? (
              <button className="btn" type="button" onClick={reset}>
                <X size={14} />
                停止
              </button>
            ) : (
              <button className="btn" disabled={!term.trim() || !ids.size || !!busy} type="submit">
                <Search size={15} />
                检索
              </button>
            )}
          </form>
          {automatic && (
            <small className="footnote">
              这里更改的是关键词，输入框里的原问题不会改变。首次预选最多三段，发送前可以取消勾选。
            </small>
          )}
          {busy === 'search' && (
            <div className="loading">
              <Spinner />
              正在本机检索…
            </div>
          )}
          {hits && (
            <div className="lyk-chat-matches">
              <div>
                <strong>{hits.length ? '勾选要附上的证据' : '没有找到新的匹配片段'}</strong>
                <small>
                  {hits.length ? '已选 ' + selected.length + ' / ' + remaining : '可缩短关键词或更换范围'}
                </small>
              </div>
              {hits.map((hit) => (
                <label className="lyk-chat-hit" data-checked={checked.has(hit.id)} key={hit.id}>
                  <input
                    type="checkbox"
                    checked={checked.has(hit.id)}
                    disabled={selected.length >= remaining && !checked.has(hit.id)}
                    onChange={(e) => {
                      const next = new Set(checked)
                      if (e.target.checked) next.add(hit.id)
                      else next.delete(hit.id)
                      mark(next)
                    }}
                  />
                  <span>
                    <b>{hit.source.title}</b>
                    <small>
                      {hit.label} · {typeLabel[hit.kind || 'text']}
                    </small>
                    <span>{hit.quote}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {!remaining && <div className="lyk-chat-warning">材料已满，请先从草稿中移除一份附件。</div>}
          <Row
            title="追问时先在这些来源中检索"
            note="只记住本机选择的范围，每次发送前都能检查摘录。跨设备回复不会自动检索。"
          >
            <Toggle label="追问时先在这些来源中检索" value={remember} onChange={follow} />
          </Row>
        </>
      )}
    </Modal>
  )
}

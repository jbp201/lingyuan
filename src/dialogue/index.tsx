import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  Check,
  FileText,
  NotebookPen,
  Search,
  ShieldCheck,
} from 'lucide-react'
import type { Thread } from '../core/types'
import { go, openStudio, safeError, scope, short, toast, when } from '../core/app'
import { fresh, writeNote } from '../notes/library'
import { Modal, Field, Toggle, Spinner, errorCaption } from '../ui/primitives'
import { available, prepare, defaults, type Format } from './record'
import { localStamp } from '../core/filename'
import { openPdfExport } from '../core/pdf'
import { isDesktop, platform } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import './dialogue.css'

type Delivery = 'docx' | 'paper' | 'pdf' | 'note' | 'md'
const entries: Record<Delivery, string> = {
  docx: '导出 Word',
  paper: '新建可编辑文稿',
  pdf: '排版 PDF',
  note: '存为笔记',
  md: '保存 Markdown',
}
export default function DialogueExport({ thread, close }: { thread: Thread; close: () => void }) {
  const [owner] = useState(scope)
  const [lines] = useState(() => available(thread.entries))
  const [ids, choose] = useState(() => new Set(lines.slice(-2).map((c) => c.id)))
  const [query, find] = useState('')
  const [kind, who] = useState('all')
  const [limit, more] = useState(26)
  const [format, patch] = useState(defaults)
  const [output, pick] = useState<Delivery>('docx')
  const [review, show] = useState(false)
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const [notice, set] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const ready = useMemo(() => lines.filter((c) => ids.has(c.id)), [lines, ids])
  const scopeRows = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return lines
      .filter(
        (c) =>
          (kind === 'all' || kind === c.role || (kind === 'selected' && ids.has(c.id))) &&
          (!term || c.text.toLocaleLowerCase().includes(term)),
      )
      .reverse()
  }, [lines, kind, ids, query])
  const hidden = ids.size - scopeRows.filter((row) => ids.has(row.id)).length
  const preview = useMemo(() => {
    if (!review) return
    try {
      return { record: prepare(ready, format) }
    } catch (e) {
      return { error: safeError(e) }
    }
  }, [ready, format, review])
  const document = preview?.record
  const needsTitle = output === 'paper' || output === 'note'
  const outputSize = document?.body.length || 0
  const oversized = needsTitle && outputSize > 120000
  const change = (next: Partial<Format>) => {
    patch({ ...format, ...next })
    set('')
    fail('')
  }
  const select = (next: Set<string>) => {
    choose(next)
    set('')
    fail('')
  }
  const step = (next: boolean) => {
    show(next)
    fail('')
    set('')
    const el = top.current?.closest('.modal-scroll')
    if (el) el.scrollTop = 0
  }
  const exit = () => {
    if (!busy) close()
  }
  const deliver = async () => {
    if (!document || busy || scope() !== owner || oversized) return
    const { title, body } = document
    wait(true)
    fail('')
    set('')
    try {
      if (output === 'pdf') {
        close()
        openPdfExport({ kind: 'text', title, text: body })
        return
      }
      if (output === 'paper') {
        close()
        openStudio({ kind: 'document', title, text: body })
        return
      }
      if (output === 'note') {
        const saved = writeNote({ ...fresh(undefined, title, body), tags: ['对话节选'] }, undefined, false)
        close()
        go('library', { noteId: saved.id })
        toast('已保存独立笔记。')
        return
      }
      const bytes =
        output === 'docx'
          ? await (await import('./word')).render(document)
          : new TextEncoder().encode('# ' + title + '\n\n' + body + '\n')
      if (scope() !== owner) return
      const name = '灵元对话节选-' + localStamp() + '.' + output
      const mime =
        output === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'text/markdown'
      const save = isDesktop ? saveNewDesktopFile : platform.saveFile
      await save(name, mime, bytes)
      if (scope() === owner) set('已保存 ' + name)
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="整理对话节选"
      close={exit}
      wide
      extra="ly-dialogue-export"
      hint="从本机已有的完整消息整理副本。不附带附件原件、思考过程、工具调用、审批记录或用量。不向模型发送内容。"
      foot={
        <>
          {review ? (
            <button className="btn" disabled={busy} onClick={() => step(false)}>
              <ArrowLeft size={14} />
              返回选择
            </button>
          ) : (
            <button className="btn" onClick={exit}>
              取消
            </button>
          )}
          <button
            className="btn primary"
            disabled={busy || (review ? !document || oversized : !ids.size || ids.size > 200)}
            onClick={() => (review ? void deliver() : step(true))}
          >
            {busy ? (
              <Spinner />
            ) : review ? (
              output === 'note' ? (
                <NotebookPen size={15} />
              ) : (
                <FileText size={15} />
              )
            ) : (
              <ArrowRight size={15} />
            )}
            {review ? entries[output] : '核对 ' + ids.size + ' 条'}
          </button>
        </>
      }
    >
      <div className="form-stack" ref={top}>
        {!review ? (
          <>
            <div className="lycex-choose">
              <div className="search-box">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="在对话节选里查找"
                  value={query}
                  placeholder="从现有消息查找关键词"
                  onChange={(e) => {
                    more(26)
                    find(e.target.value)
                  }}
                />
              </div>
              <select
                className="input"
                aria-label="消息范围"
                value={kind}
                onChange={(e) => {
                  more(26)
                  who(e.target.value)
                }}
              >
                <option value="all">全部消息</option>
                <option value="user">提问</option>
                <option value="assistant">灵元回复</option>
                <option value="selected">已选消息</option>
              </select>
            </div>
            <div className="row spread wrap">
              <span>
                已选 {ids.size} / {lines.length} 条
              </span>
              <div className="row wrap">
                <button
                  className="text-btn"
                  disabled={!scopeRows.length}
                  onClick={() => select(new Set(scopeRows.map((r) => r.id)))}
                >
                  只选筛选结果
                </button>
                <button
                  className="text-btn"
                  onClick={() => select(new Set(lines.slice(-6).map((r) => r.id)))}
                >
                  最近六条
                </button>
                <button className="text-btn" onClick={() => select(new Set())}>
                  清空
                </button>
              </div>
            </div>
            {thread.origin && (
              <p className="lycex-note">
                来自配对设备的对话只包含这台设备已经收到的文字，较早的消息或过长内容可能不完整。需要时可先取回历史。
              </p>
            )}
            {hidden > 0 && (
              <p className="lycex-note">
                另有 {hidden} 条已选消息未显示在当前筛选内。选择「已选消息」并清空搜索即可核对。
              </p>
            )}
            {ids.size > 200 && <p className="alert-panel">每次最多整理 200 条，请按主题分批选择。</p>}
            <div className="lycex-rows">
              {scopeRows.slice(0, limit).map((row) => (
                <label key={row.id} data-on={ids.has(row.id)}>
                  <input
                    type="checkbox"
                    checked={ids.has(row.id)}
                    onChange={(e) => {
                      const next = new Set(ids)
                      if (e.target.checked) next.add(row.id)
                      else next.delete(row.id)
                      select(next)
                    }}
                  />
                  <span>
                    <b>
                      {row.role === 'user' ? '提问' : '灵元'} · {when(row.at)} · {row.text.length} 字符
                    </b>
                    <span>{short(row.text, 248)}</span>
                  </span>
                </label>
              ))}
              {scopeRows.length > limit && (
                <button className="text-btn" onClick={() => more(limit + 30)}>
                  再显示较早消息
                </button>
              )}
              {!scopeRows.length && <p className="footnote">暂时没有可选的完整消息。</p>}
            </div>
          </>
        ) : (
          <>
            <div className="lycex-columns">
              <div className="form-stack">
                <Field label="交付格式">
                  <select
                    aria-label="交付格式"
                    value={output}
                    disabled={busy}
                    onChange={(e) => {
                      pick(e.target.value as Delivery)
                      set('')
                      fail('')
                    }}
                  >
                    {(Object.entries(entries) as [Delivery, string][]).map(([value, name]) => (
                      <option value={value} key={value}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="节选标题">
                  <input
                    aria-label="节选标题"
                    maxLength={120}
                    value={format.title}
                    disabled={busy}
                    onChange={(e) => change({ title: e.target.value })}
                  />
                </Field>
                <div className="lycex-pair">
                  <Field label="提问方">
                    <input
                      aria-label="提问方称呼"
                      disabled={busy}
                      maxLength={36}
                      value={format.asked}
                      onChange={(e) => change({ asked: e.target.value })}
                    />
                  </Field>
                  <Field label="回复方">
                    <input
                      aria-label="回复方称呼"
                      disabled={busy}
                      maxLength={36}
                      value={format.answered}
                      onChange={(e) => change({ answered: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="row spread">
                  保留消息时间
                  <Toggle
                    label="保留消息时间"
                    disabled={busy}
                    value={format.timed}
                    onChange={(timed) => change({ timed })}
                  />
                </div>
                <div className="row spread">
                  附上网页来源列表
                  <Toggle
                    label="附上网页来源列表"
                    disabled={busy}
                    value={format.links}
                    onChange={(links) => change({ links })}
                  />
                </div>
                <Field label="隐去指定文字" hint="每行一项，按原文逐字匹配，最多 60 项。">
                  <textarea
                    rows={4}
                    value={format.hidden}
                    disabled={busy}
                    maxLength={6100}
                    aria-label="隐去指定文字"
                    placeholder={'例如姓名、学校、内部项目代号'}
                    onChange={(e) => change({ hidden: e.target.value })}
                  />
                </Field>
                <p className="lycex-note">
                  <ShieldCheck size={15} />{' '}
                  常见令牌会被隐藏，正文里的姓名、链接和其他信息仍需人工检查。导出的文件未经加密。
                </p>
              </div>
              <section className="lycex-preview" aria-label="节选预览">
                {document && (
                  <>
                    <header>
                      <BookOpenText size={16} />
                      <b>
                        {ids.size} 条 · 指定隐去 {document.counts} 处
                      </b>
                    </header>
                    <h3>{document.title}</h3>
                    {document.sections.map((row) => (
                      <article key={row.order} data-role={row.role}>
                        <h4>
                          {row.order}　{row.heading}　{row.note}
                        </h4>
                        <p>{row.text}</p>
                      </article>
                    ))}
                  </>
                )}
                {errorCaption(preview?.error || '')}
              </section>
            </div>
            <small className="footnote">
              按对话原顺序整理，含已选消息里的补答和计划文字。Word 以普通文字保留 Markdown、公式和代码。排版
              PDF 或转成文稿时请再核对版面。
            </small>
            {oversized && (
              <p className="alert-panel">文稿和笔记每次最多接收 12 万字符，请缩小范围或改为导出 Word。</p>
            )}
            {notice && (
              <div className="row lycex-saved">
                <Check size={15} />
                {notice}
              </div>
            )}
            {errorCaption(issue)}
          </>
        )}
      </div>
    </Modal>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, Files, Plus, Trash2 } from 'lucide-react'
import { id, patchThread, safeError, scope, threadById, toast, ui, useStoreStatus } from '../../core/app'
import { useProjectChat } from '../../core/project-chat'
import type { Thread } from '../../core/types'
import { Modal, IconButton } from '../../ui/primitives'
import { titleOf, type FileSet } from '../files'
import {
  assemble,
  asItem,
  collect,
  conflicts,
  pathKey,
  sameFiles,
  withoutLocalCopy,
  packed,
  type Choice,
  type Selection,
} from './catalog'
import type { Hint } from './links'
import './arrange.css'

const limitStep = 32
function time(at: number) {
  return new Date(at).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
function sample(text: string) {
  return text.length <= 1200 ? text : text.slice(0, 865) + '\n… 中间省略 …\n' + text.slice(-254)
}

export default function Arrange({
  thread,
  run,
  set,
  close,
}: {
  thread: Thread
  run: string
  set: FileSet
  close: () => void
}) {
  const [session] = useState(useStoreStatus.getState)
  const [base] = useState(() => ({
    thread,
    entry: thread.entries.find((m) => m.id === run),
    set,
    screen: ui().page,
  }))
  const [limit, extend] = useState(limitStep)
  const pool = useMemo(() => collect(base.thread, run, base.set.id, limit), [base, run, limit])
  const [rows, put] = useState<Selection[]>(() => pool.base.map((x) => asItem(x)))
  const [name, rename] = useState(
    () =>
      set.title
        .replace(/(?:\s*·\s*整理版|\.zip)$/iu, '')
        .slice(0, 86)
        .replace(/[\uD800-\uDBFF]$/u, '') + ' · 整理版',
  )
  const [list, choose] = useState(false)
  const [query, find] = useState('')
  const [shown, show] = useState(18)
  const [error, explain] = useState('')
  const [links, setLinks] = useState<Hint[]>([])
  const [moreLinks, expand] = useState(3)
  const available = useMemo(() => {
    const keys = new Set(rows.map((r) => r.key))
    const words = query.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean)
    return pool.list.filter((item) => {
      if (keys.has(item.key)) return false
      const name = (item.title + ' ' + item.source.path).normalize('NFKC').toLowerCase()
      return words.every((w) => name.includes(w))
    })
  }, [pool, rows, query])
  const checks = useMemo(() => conflicts(rows), [rows])
  const { files, error: issue } = useMemo(() => packed(rows), [rows])
  const [saving, wait] = useState(false)
  const [removing, askRemove] = useState(false)
  const duplicate = !!files && !!base.entry?.outputs?.some((s) => sameFiles(s.files, files))
  const change = (next: Selection[]) => {
    put(next)
    explain('')
    setLinks([])
    expand(3)
  }
  const add = (candidate: Choice) => {
    if (rows.length >= 30) return explain('最多选择 30 个文件。')
    if (!rows.some((row) => row.key === candidate.key)) change([...rows, asItem(candidate)])
  }
  const path = (item: Choice, value: string) =>
    change(rows.map((r) => (r.key === item.key ? { ...r, path: value } : r)))
  useEffect(() => {
    if (!files?.some((f) => /\.html?$/i.test(f.path))) return
    let live = true
    const timer = setTimeout(
      () =>
        void import('./links')
          .then((m) => {
            if (live) setLinks(m.missing(files, rows, pool.list))
          })
          .catch(() => {
            if (live) explain('本次静态引用检查不可用，请手动核对文件路径。')
          }),
      160,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [files, rows, pool])
  const keep = (remove = false) => {
    if (saving || (!remove && (issue || !files?.length || duplicate))) return
    try {
      const t = threadById(base.thread.id)
      if (
        !base.entry ||
        !t ||
        t.archived ||
        !session.ready ||
        session !== useStoreStatus.getState() ||
        scope() !== session.scope ||
        ui().page !== base.screen ||
        thread.id !== t.id ||
        t.created !== base.thread.created ||
        t.workspace?.id !== base.thread.workspace?.id ||
        !(base.screen === 'thread'
          ? ui().thread === t.id
          : base.screen === 'code' && useProjectChat.getState().session?.active === t.id)
      )
        throw Error('请在原对话中重新选择。')
      if (remove && ui().attachments.some((a) => a.sourceVersion?.bundle === base.set.id))
        throw Error('当前草稿正在引用这份副本。请先处理草稿。')
      const next = remove
        ? withoutLocalCopy(t, base.entry, base.set)
        : assemble(t, base.entry, base.set, rows, id(), name)
      wait(true)
      patchThread(t.id, (current) => ({
        entries: current.entries.map((e) => (e.id === run ? { ...e, outputs: next } : e)),
      }))
      close()
      toast(remove ? '已从回复移除整理副本。' : '已保留在这条回复下，可另存、预览或审阅写入。')
    } catch (e) {
      wait(false)
      explain(safeError(e))
    }
  }
  if (removing)
    return (
      <Modal
        title="移除整理副本？"
        close={() => askRemove(false)}
        extra="ly-arrange"
        small
        foot={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                askRemove(false)
                explain('')
              }}
            >
              保留
            </button>
            <button type="button" className="btn danger" disabled={saving} onClick={() => keep(true)}>
              确认移除
            </button>
          </>
        }
      >
        <p>只从当前回复移除「{base.set.title}」。已保存到磁盘的文件、生成它的原件和原回复均会保留。</p>
        {!!error && (
          <p role="alert" className="ly-path-problem">
            {error}
          </p>
        )}
      </Modal>
    )
  return (
    <Modal
      title="整理文件"
      hint="从这段对话中选文件，整理成一份副本。"
      close={close}
      extra="ly-arrange"
      foot={
        <>
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={saving || !files || !name.trim() || duplicate}
            onClick={() => keep()}
          >
            <Files size={15} />
            生成副本
          </button>
        </>
      }
    >
      <div className="ly-arrange-body">
        <label className="field">
          <span>副本名称</span>
          <input
            className="input"
            aria-label="副本名称"
            maxLength={96}
            value={name}
            onChange={(e) => {
              rename(e.target.value)
              explain('')
            }}
          />
        </label>
        <div className="ly-arrange-heading">
          <strong>已选 {rows.length} 个文件</strong>
          <button type="button" className="text-btn" aria-expanded={list} onClick={() => choose(!list)}>
            {list ? <ChevronDown size={15} /> : <Plus size={15} />}
            {list ? '收起列表' : '从对话添加'}
          </button>
        </div>
        {list && (
          <section className="ly-choose-source" aria-label="可添加的文件">
            <input
              className="input"
              type="search"
              placeholder="搜索文件名或文件组"
              aria-label="搜索对话交付文件"
              value={query}
              onChange={(e) => {
                find(e.target.value)
                show(18)
              }}
            />
            <div>
              {available.slice(0, shown).map((item) => (
                <button
                  type="button"
                  key={item.key}
                  className="ly-choice"
                  aria-label={'加入 ' + item.source.path}
                  onClick={() => add(item)}
                >
                  <span>
                    <bdi>{item.source.path}</bdi>
                    <small>
                      {item.title} · {time(item.when)} · {item.source.text.length.toLocaleString()} 字符
                    </small>
                  </span>
                  <Plus size={15} />
                </button>
              ))}
              {!available.length && <p>当前范围内没有其他匹配文件。</p>}
              {available.length > shown ? (
                <button type="button" className="text-btn" onClick={() => show(shown + 18)}>
                  显示更多结果
                </button>
              ) : pool.more ? (
                <button type="button" className="text-btn" onClick={() => extend(limit + limitStep)}>
                  查找更早的回复
                </button>
              ) : null}
            </div>
          </section>
        )}
        <div className="ly-arrange-files">
          {rows.map((r, i) => {
            const problem = checks.get(r.key)
            const other = (item: Selection) => item.key !== r.key && pathKey(item.path) === pathKey(r.path)
            return (
              <div className="ly-arrange-file" key={r.key}>
                <div className="ly-arrange-row">
                  <input
                    className="input"
                    spellCheck={false}
                    maxLength={600}
                    dir="ltr"
                    aria-label={'文件 ' + (i + 1) + ' 的相对路径'}
                    aria-invalid={!!problem}
                    value={r.path}
                    onChange={(e) => path(r, e.target.value)}
                  />
                  <IconButton
                    icon={Trash2}
                    size={15}
                    label={'取消选择 ' + r.source.path}
                    onClick={() => change(rows.filter((x) => x.key !== r.key))}
                  />
                </div>
                <details>
                  <summary>
                    {r.entry === run ? '本轮' : time(r.when)} · <bdi>{r.source.path}</bdi> ·{' '}
                    {r.source.text.length.toLocaleString()} 字符
                  </summary>
                  <pre>{sample(r.source.text)}</pre>
                </details>
                {problem && (
                  <div className="ly-path-problem">
                    <span>{problem}</span>
                    {rows.some(other) && (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => change(rows.filter((x) => !other(x)))}
                      >
                        <Check size={14} />
                        同名文件保留这份
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {!!links.length && (
          <section className="ly-missing-files" aria-label="网页引用核对">
            <strong>有 {links.length} 个本地引用未匹配</strong>
            {links.slice(0, moreLinks).map(({ request, file, offer }) => (
              <div key={request}>
                <span>
                  <bdi>{titleOf(file)}</bdi> 引用 <bdi>{request}</bdi>
                </span>
                {offer && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => (offer.kind === 'add' ? add(offer.item) : path(offer.item, request))}
                  >
                    {offer.kind === 'add' ? (
                      '加入对话中的这份文件'
                    ) : (
                      <>
                        {'将 '}
                        <bdi>{titleOf(offer.item.source.path)}</bdi>
                        {' 改为此路径'}
                      </>
                    )}
                  </button>
                )}
              </div>
            ))}
            {links.length > moreLinks && (
              <button type="button" className="text-btn" onClick={() => expand(moreLinks + 6)}>
                更多引用
              </button>
            )}
            <small>仅核对静态网页中的相对路径，不联网加载资源。</small>
          </section>
        )}
        {(error || issue) && (
          <p className="ly-path-problem" role="alert">
            {error || issue}
          </p>
        )}
        <p className="footnote">
          {duplicate
            ? '这组文件在原回复中已有。可修改路径、添加或移除文件。'
            : '保留文件正文与原件。整理时不调用模型，也不执行脚本。'}
        </p>
        {base.set.localCopy && (
          <div>
            <button
              className="text-btn"
              type="button"
              onClick={() => {
                explain('')
                askRemove(true)
              }}
            >
              <Trash2 size={14} />
              移除此整理副本
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}

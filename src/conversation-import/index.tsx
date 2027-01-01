import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, FileUp, History, LockKeyhole, Search, X } from 'lucide-react'
import {
  data,
  openThread,
  saveLocal,
  scope,
  short,
  update,
  useData,
  useStoreStatus,
  ui,
  safeError,
} from '../core/app'
import type { Thread } from '../core/types'
import { Page, Spinner, IconButton, errorCaption } from '../ui/primitives'
import { readArchive } from './read'
import { existing, prepareImports, sourceName, type Candidate, type ParseResult } from './model'
import { day, ReadOne, Review } from './Review'
import './style.css'

const count = (n: number) => n.toLocaleString('zh-CN')
type Copy = Pick<Thread, 'title' | 'id' | 'updated'>
type Operation = 'reading' | 'saving'
const selection = (keys: Set<string>, key: string) => {
  const next = new Set(keys)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}
const more = 40

function Saved({ items }: { items: Copy[] }) {
  const [limit, reveal] = useState(20)
  return (
    <div className="ly-oldchats-saved">
      {items.slice(0, limit).map((item) => (
        <button type="button" key={item.id} onClick={() => openThread(item.id)}>
          <History size={17} />
          <span>{short(item.title, 112)}</span>
          <small>{day(item.updated)}</small>
          <ChevronRight size={15} />
        </button>
      ))}
      {limit < items.length && (
        <button type="button" className="text-btn" onClick={() => reveal((n) => n + more)}>
          显示更多
        </button>
      )}
    </div>
  )
}

export default function ImportChats() {
  const [owner] = useState(scope)
  const threads = useData((s) => s.threads)
  const prior = useMemo(() => existing(threads), [threads])
  const history = useMemo(
    () =>
      threads
        .filter((t) => !t.origin && t.archiveStamp)
        .sort((a, b) => b.archiveStamp!.imported - a.archiveStamp!.imported),
    [threads],
  )
  const [result, display] = useState<ParseResult>()
  const [error, warn] = useState('')
  const [pending, work] = useState<Operation>()
  const [status, progress] = useState('')
  const [query, search] = useState('')
  const filter = useDeferredValue(query.trim().toLocaleLowerCase())
  const [marked, pick] = useState(new Set<string>())
  const [only, reviewOnly] = useState(false)
  const [preview, read] = useState<Candidate>()
  const [review, confirm] = useState(false)
  const [saved, complete] = useState<string[]>()
  const [unwritten, retry] = useState(false)
  const [limit, expand] = useState(more)
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | undefined>(undefined)
  const saving = useRef(false)
  const live = useRef(false)
  const current = () =>
    live.current && scope() === owner && ui().page === 'chatImport' && useStoreStatus.getState().ready
  useEffect(() => {
    live.current = true
    const leave = () => {
      live.current = false
      active.current?.abort()
      active.current = undefined
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    return () => {
      leave()
      window.removeEventListener('lingyuan:scope-leave', leave)
    }
  }, [])
  const already = (row: Candidate) => prior.get(row.key)?.get(row.revision)
  const all = result?.rows
  const matches = useMemo(
    () =>
      all?.filter(
        (t) =>
          !filter ||
          t.title.toLocaleLowerCase().includes(filter) ||
          t.messages.some((m) => m.text.toLocaleLowerCase().includes(filter)),
      ) ?? [],
    [filter, all],
  )
  const chosen = (all ?? []).filter((t) => marked.has(t.key) && !already(t))
  const list = only ? chosen : matches
  const fresh = matches.filter((t) => !already(t))
  const reset = () => {
    display(undefined)
    pick(new Set())
    reviewOnly(false)
    search('')
    expand(more)
    confirm(false)
    read(undefined)
    warn('')
    complete(undefined)
  }
  const load = async (files: File[]) => {
    if (!files.length || active.current || saving.current || !current()) return
    if (
      files.length > 64 ||
      files.some((f) => !/\.(zip|json)$/i.test(f.name)) ||
      (files.length > 1 && files.some((f) => !/\.json$/i.test(f.name)))
    ) {
      warn('请选择一个 ZIP 或最多 64 份对话 JSON。')
      return
    }
    const ctrl = new AbortController()
    active.current = ctrl
    work('reading')
    warn('')
    progress('正在读取')
    try {
      const parsed = await readArchive(files, ctrl.signal, (i) => {
        if (current() && active.current === ctrl)
          progress(files.length > 1 ? '读取文件 ' + i + ' / ' + files.length : '正在读取对话')
      })
      if (!current() || ctrl.signal.aborted || active.current !== ctrl) return
      reset()
      display(parsed)
    } catch (e) {
      if (current() && !ctrl.signal.aborted) warn(safeError(e))
    } finally {
      if (active.current === ctrl) {
        active.current = undefined
        if (current()) work(undefined)
      }
    }
  }
  const commit = async (include: boolean) => {
    if (!current() || saving.current || active.current) return
    saving.current = true
    work('saving')
    warn('')
    try {
      if (!unwritten) {
        if (!review || !chosen.length) throw Error('请选择需要导入的对话。')
        const additions = prepareImports(data().threads, chosen, include, Date.now())
        if (additions.length !== chosen.length) throw Error('本机对话已变化，请重新核对。')
        update((s) => ({ threads: [...s.threads, ...additions] }))
        complete(additions.map((t) => t.id))
        retry(true)
        confirm(false)
      }
      await saveLocal()
      if (current()) {
        retry(false)
        display(undefined)
        pick(new Set())
        read(undefined)
      }
    } catch (e) {
      if (current()) warn(safeError(e))
    } finally {
      saving.current = false
      if (current()) work(undefined)
    }
  }
  const copied = useMemo(() => (saved ? new Set(saved) : undefined), [saved])
  const added = history.filter((t) => copied?.has(t.id))
  const choose = (row: Candidate) => {
    if (already(row)) return
    if (only && marked.size <= 1) reviewOnly(false)
    pick((s) => selection(s, row.key))
  }
  const open = () => input.current?.click()

  return (
    <Page
      title="导入旧对话"
      caption="从 DeepSeek 或 ChatGPT 迁移可见的文字记录。"
      extra={result && !saved ? 'ly-oldchats choosing' : 'ly-oldchats'}
    >
      <input
        ref={input}
        type="file"
        hidden
        multiple
        aria-label="选择对话导出文件"
        accept=".zip,.json,application/json,application/zip,application/x-zip-compressed"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files || [])
          e.currentTarget.value = ''
          void load(files)
        }}
      />
      {errorCaption(!review ? error : '')}
      {pending === 'saving' || unwritten || saved ? (
        <section className="ly-oldchats-complete">
          {pending === 'saving' ? (
            <p role="status">
              <Spinner /> 正在保存本机副本
            </p>
          ) : unwritten ? (
            <div>
              <p>对话还没有完整保存。请保留原文件，重试不会再次添加。</p>
              <button className="btn primary" onClick={() => void commit(false)}>
                重试保存
              </button>
            </div>
          ) : (
            <>
              <header>
                <Check size={19} />
                <strong>已导入 {added.length} 条仅本机对话</strong>
                <button type="button" className="text-btn" onClick={reset}>
                  继续导入
                </button>
              </header>
              <Saved items={added} />
            </>
          )}
        </section>
      ) : !result ? (
        <>
          <section className="ly-oldchats-intake">
            <FileUp size={31} strokeWidth={1.55} />
            <h2>选择导出文件</h2>
            <p>可直接打开 ZIP，或一次选取多份对话 JSON。</p>
            {pending === 'reading' ? (
              <div className="row wrap">
                <span role="status">
                  <Spinner /> {status}
                </span>
                <button type="button" className="btn" onClick={() => active.current?.abort()}>
                  停止读取
                </button>
              </div>
            ) : (
              <button className="btn primary" onClick={open}>
                选择文件
              </button>
            )}
            <small>
              <LockKeyhole size={14} />
              本机预览，确认后才导入
            </small>
          </section>
          <details className="ly-oldchats-help">
            <summary>支持的文件和范围</summary>
            <p>
              DeepSeek 可用数据管理中导出的第 3 版分会话 ZIP，也支持部分旧版对话 JSON。ChatGPT 可用导出
              ZIP、conversations.json 或编号分片。
            </p>
            <p>
              只读取当前分支的可见问答。图片、附件、系统提示、思考过程和工具记录不会转换为可执行内容。文字可能含有个人信息，请在导入前检查。
            </p>
            <p>
              单批预览最多 1,000 条对话、3 万条消息、约 600 万个字符。较大导出可分批选取
              JSON，超限或损坏的部分会提示。
            </p>
          </details>
          {!!history.length && (
            <>
              <h2 className="section-title">本机已导入 {count(history.length)} 条</h2>
              <Saved items={history} />
            </>
          )}
        </>
      ) : (
        <>
          <header className="ly-oldchats-head">
            <strong>找到 {count(result.rows.length)} 条对话</strong>
            <button type="button" className="text-btn" onClick={reset}>
              换一份文件
            </button>
          </header>
          {result.truncated && (
            <p className="alert-panel" role="alert">
              部分内容不完整或超过读取上限。请先预览要保留的对话。
            </p>
          )}
          {!!(result.skipped || result.omitted || result.duplicates || result.failed.length) && (
            <details className="ly-oldchats-help">
              <summary>查看省略和重复内容的统计</summary>
              <p>
                未列入 {count(result.skipped)} 条记录或分片，跨文件重复 {count(result.duplicates)} 条，省略{' '}
                {count(result.omitted)} 处内容。包括未采用分支、工具记录和无法完整读取的文字。
              </p>
              {!!result.failed.length && <p>未能完整读取的文件序号为 {result.failed.join('、')}。</p>}
            </details>
          )}
          {!only && (
            <div className="ly-oldchats-find">
              <Search size={17} />
              <input
                type="search"
                value={query}
                aria-label="查找标题或正文"
                placeholder="查找标题或正文"
                onChange={(e) => {
                  search(e.target.value)
                  expand(more)
                }}
              />
              {query && (
                <IconButton
                  icon={X}
                  label="清空搜索"
                  size={15}
                  onClick={() => {
                    search('')
                    expand(more)
                  }}
                />
              )}
            </div>
          )}
          <div className="ly-oldchats-select">
            {!only && (
              <button
                type="button"
                className="text-btn"
                disabled={!fresh.length || query.trim().toLocaleLowerCase() !== filter}
                onClick={() => pick((s) => new Set([...s, ...fresh.map((v) => v.key)]))}
              >
                选中{filter ? '匹配项' : '可导入项'} {fresh.length}
              </button>
            )}
            <button
              type="button"
              className="text-btn"
              disabled={!chosen.length && !only}
              aria-pressed={only}
              onClick={() => {
                reviewOnly(!only)
                expand(more)
              }}
            >
              {only ? '返回列表' : '已选 ' + count(chosen.length)}
            </button>
            {!!chosen.length && (
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  pick(new Set())
                  reviewOnly(false)
                }}
              >
                清空选择
              </button>
            )}
          </div>
          <div className="ly-oldchats-list" aria-busy={filter !== query.trim().toLocaleLowerCase()}>
            {!list.length && <p>没有符合条件的对话。</p>}
            {list.slice(0, limit).map((row) => {
              const duplicate = already(row),
                mark = !duplicate && marked.has(row.key)
              return (
                <div key={row.key} data-picked={mark}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={'选择 ' + row.title}
                      checked={!!mark}
                      disabled={!!duplicate}
                      onChange={() => choose(row)}
                    />
                  </label>
                  <button type="button" onClick={() => read(row)} title="预览对话">
                    <span>
                      <strong>{row.title}</strong>
                      <small>
                        {sourceName(row.source)} · {day(row.updated)}{' '}
                        <span className="ly-count-messages">· {row.messages.length} 条消息</span>
                      </small>
                    </span>
                    {duplicate ? (
                      <em>已导入</em>
                    ) : prior.has(row.key) ? (
                      <em>不同版本</em>
                    ) : mark ? (
                      <Check size={17} />
                    ) : null}
                    <ChevronRight size={16} />
                  </button>
                </div>
              )
            })}
            {limit < list.length && (
              <button className="text-btn" onClick={() => expand((n) => n + more)}>
                显示更多
              </button>
            )}
          </div>
          <footer className="ly-oldchats-foot">
            <small>{chosen.length ? '已选 ' + chosen.length + ' 条' : '点标题预览，勾选后导入'}</small>
            <button className="btn primary" disabled={!chosen.length} onClick={() => confirm(true)}>
              核对并导入
            </button>
          </footer>
          {preview && (
            <ReadOne
              key={preview.key}
              item={preview}
              close={() => read(undefined)}
              existing={already(preview)}
              chosen={marked.has(preview.key)}
              choose={() => choose(preview)}
            />
          )}
          {review && (
            <Review
              items={chosen}
              close={() => {
                if (!saving.current) {
                  confirm(false)
                  warn('')
                }
              }}
              commit={(include) => void commit(include)}
              busy={!!pending}
              error={error}
            />
          )}
        </>
      )}
    </Page>
  )
}

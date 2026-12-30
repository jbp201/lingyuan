import { useEffect, useRef, useState } from 'react'
import { ExternalLink, LoaderCircle, Search, Square } from 'lucide-react'
import type { Source, SourceType } from '../model'
import { errorText } from '../model'
import { Button, Dialog, Empty, useStudio } from '../shared'
import { findDoi, reference, sourceLabels, sourceUrl } from './citations'
import { newSource } from './exchange'
import { searchCatalog, type SearchQuery } from './catalog'

export function SearchDialog({
  close,
  add,
  update,
  target,
}: {
  close: () => void
  add: (items: Source[]) => void
  update: (item: Source) => void
  target?: Source
}) {
  const { readPublic, openUrl } = useStudio()
  const [query, setQuery] = useState<SearchQuery>({ terms: target?.doi ?? '', provider: 'all' })
  const [results, setResults] = useState<Source[] | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [selected, setSelected] = useState(new Set<string>())
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  async function search() {
    const abort = new AbortController()
    request.current?.abort()
    request.current = abort
    setIssues([])
    setPending(true)
    setResults(null)
    setSelected(new Set())
    try {
      const { items, issues: notices } = await searchCatalog(query, abort.signal, readPublic)
      if (!abort.signal.aborted) {
        setResults(items)
        setIssues(notices)
      }
    } catch (e) {
      if (!abort.signal.aborted) setIssues([errorText(e)])
    } finally {
      if (request.current === abort) setPending(false)
    }
  }
  const patch = (item: Partial<SearchQuery>) => setQuery({ ...query, ...item })
  return (
    <Dialog
      title={target ? '按 DOI 核对题录' : '检索公开文献'}
      onClose={close}
      wide
      footer={
        <>
          <span className="lyx-muted lyx-flex">联网仅发送检索条件。可能的撤稿或更正请回原始来源复核。</span>
          {!target && (
            <Button
              tone="primary"
              disabled={!selected.size}
              onClick={() => add((results ?? []).filter((s) => selected.has(s.key)))}
            >
              收藏 {selected.size || ''}
            </Button>
          )}
        </>
      }
    >
      <div className="lyx-stack">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void search()
          }}
          className="lyx-stack"
        >
          <div className="lyx-inline">
            <input
              autoFocus
              className="lyx-flex"
              aria-label="关键词或 DOI"
              placeholder="题名、关键词或 DOI"
              readOnly={!!target}
              maxLength={500}
              value={query.terms}
              onChange={(e) => patch({ terms: e.target.value })}
            />
            {pending ? (
              <Button icon={Square} onClick={() => request.current?.abort()}>
                取消
              </Button>
            ) : (
              <Button type="submit" tone="primary" icon={Search}>
                {target ? '核对' : '检索'}
              </Button>
            )}
          </div>
          <div className="lyx-wrap">
            <select
              aria-label="检索来源"
              value={query.provider}
              onChange={(e) => patch({ provider: e.target.value as SearchQuery['provider'] })}
            >
              <option value="all">全部来源</option>
              <option value="crossref">Crossref</option>
              <option value="openalex">OpenAlex</option>
              <option value="europe">Europe PMC</option>
            </select>
            {!target && !findDoi(query.terms) && (
              <>
                <input
                  className="lyx-flex"
                  aria-label="作者"
                  placeholder="作者"
                  maxLength={100}
                  value={query.author || ''}
                  onChange={(e) => patch({ author: e.target.value })}
                />
                <input
                  aria-label="发表年份"
                  placeholder="年份"
                  maxLength={4}
                  inputMode="numeric"
                  size={5}
                  value={query.year || ''}
                  onChange={(e) => patch({ year: e.target.value })}
                />
              </>
            )}
          </div>
        </form>
        {target && <p className="lyx-notice">原始题录　{reference(target, 'gb')}</p>}
        {issues.map((note) => (
          <p key={note} className="lyx-error">
            {note}
          </p>
        ))}
        {pending && (
          <div className="lyx-inline">
            <LoaderCircle className="lyx-spin" size={17} />
            正在向公开数据库检索…
          </div>
        )}
        {!pending && results?.length === 0 && (
          <Empty title="没有可用结果">
            <p>可缩短关键词、更换来源，或离线导入题录。</p>
          </Empty>
        )}
        {!pending && !results && !target && (
          <Empty icon={Search} title="先从一个具体问题开始">
            <p>
              Crossref 覆盖多个学科，OpenAlex 补充中文出版物，Europe PMC 侧重生命科学。输入 DOI 可精确查找。
            </p>
          </Empty>
        )}
        {results?.map((item) => (
          <div key={item.key} className="lyx-query-result">
            <label>
              {!target && (
                <input
                  type="checkbox"
                  checked={selected.has(item.key)}
                  onChange={() => {
                    const next = new Set(selected)
                    if (next.has(item.key)) next.delete(item.key)
                    else next.add(item.key)
                    setSelected(next)
                  }}
                />
              )}
              <span>{reference(item, 'gb')}</span>
            </label>
            <div className="lyx-wrap">
              <span className="lyx-cite-status">
                {item.provenance}
                {item.flag && <b>关联更正或撤稿，需核实</b>}
              </span>
              {sourceUrl(item) && (
                <Button
                  icon={ExternalLink}
                  label="在浏览器核对来源"
                  onClick={() => openUrl(sourceUrl(item)!)}
                />
              )}
              {target && (
                <Button
                  tone="primary"
                  onClick={() =>
                    update({
                      ...item,
                      key: target.key,
                      notes: target.notes,
                      tags: target.tags,
                      readings: target.readings,
                    })
                  }
                >
                  采用联网题录
                </Button>
              )}
            </div>
            {item.abstract && (
              <details className="lyx-details">
                <summary>摘要</summary>
                {item.abstract}
              </details>
            )}
          </div>
        ))}
      </div>
    </Dialog>
  )
}

const fields = [
  ['year', '年份'],
  ['doi', 'DOI'],
  ['publication', '期刊或会议录'],
  ['publisher', '出版社或学校'],
  ['place', '出版地'],
  ['volume', '卷'],
  ['issue', '期'],
  ['pages', '页码或文章号'],
  ['url', '来源网址'],
] as const

export function SourceEditor({
  close,
  current,
  save,
  notesOnly,
  error,
  blankFields,
}: {
  close: () => void
  current?: Source
  save: (item: Source) => void
  notesOnly: boolean
  error: string
  /** Editor-local metadata supplement. Existing values, notes and type are immutable. */
  blankFields?: ReadonlySet<string>
}) {
  const [item, setItem] = useState<Source>(() => current ?? newSource())
  const [authors, setAuthors] = useState(item.authors.join('\n'))
  const [problem, setProblem] = useState('')
  const patch = (entry: Partial<Source>) => setItem({ ...item, ...entry })
  const show = (key: string) => !blankFields || blankFields.has(key)
  const submit = () => {
    if (notesOnly) {
      save(item)
      return
    }
    const doi = findDoi(item.doi || '')
    if (show('doi') && item.doi?.trim() && !doi) {
      setProblem('DOI 格式不正确。')
      return
    }
    if (!item.title.trim() && !doi) {
      setProblem('请填写题名或 DOI。')
      return
    }
    if (show('year') && item.year && !/^\d{4}$/.test(item.year)) {
      setProblem('年份需要 4 位数字。')
      return
    }
    if (show('url') && item.url && !/^https?:\/\/\S+$/i.test(item.url)) {
      setProblem('来源网址需要以 http:// 或 https:// 开头。')
      return
    }
    save({
      ...item,
      title: item.title.trim(),
      authors: authors
        .split(/[;；\n]/g)
        .map((name) => name.trim())
        .filter(Boolean),
      doi,
      provenance: 'local',
    })
  }
  return (
    <Dialog
      wide
      title={blankFields ? '补全本稿题录' : notesOnly ? '阅读笔记' : current ? '编辑题录' : '添加题录'}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button tone="primary" onClick={submit}>
            {blankFields ? '预览补全' : '保存'}
          </Button>
        </>
      }
    >
      <div className="lyx-fields">
        {notesOnly ? (
          <h4 className="lyx-full-field">{item.title || item.doi}</h4>
        ) : (
          <>
            {blankFields ? (
              <p className="lyx-full-field">
                [@{current?.key}] · {current?.title || current?.doi || sourceLabels[item.type]}
              </p>
            ) : (
              <label className="lyx-field lyx-full-field">
                类型
                <select value={item.type} onChange={(e) => patch({ type: e.target.value as SourceType })}>
                  {Object.entries(sourceLabels).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {show('title') && (
              <label className="lyx-field lyx-full-field">
                题名
                <textarea
                  autoFocus
                  rows={2}
                  value={item.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </label>
            )}
            {show('authors') && (
              <label className="lyx-field lyx-full-field">
                作者（每行一位，或用分号隔开）
                <textarea
                  rows={2}
                  value={authors}
                  placeholder="保留中文姓名或使用 Family, Given"
                  onChange={(e) => setAuthors(e.target.value)}
                />
              </label>
            )}
            {fields
              .filter(([key]) => show(key))
              .map(([key, label]) => (
                <label className="lyx-field" key={key}>
                  {label}
                  <input value={item[key] ?? ''} onChange={(e) => patch({ [key]: e.target.value })} />
                </label>
              ))}
            {!blankFields && (
              <label className="lyx-field lyx-full-field">
                摘要
                <textarea
                  rows={4}
                  value={item.abstract || ''}
                  onChange={(e) => patch({ abstract: e.target.value })}
                />
              </label>
            )}
          </>
        )}
        {!blankFields && (
          <label className="lyx-field lyx-full-field">
            标签
            <input
              placeholder="综述、核心样本、待读…"
              value={item.tags || ''}
              onChange={(e) => patch({ tags: e.target.value })}
            />
          </label>
        )}
        {!blankFields && (
          <label className="lyx-field lyx-full-field">
            笔记
            <textarea
              rows={6}
              placeholder="研究问题、研究设计、关键证据、局限与启发"
              value={item.notes || ''}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>
        )}
        {blankFields ? (
          <p className="lyx-muted lyx-full-field">只填有依据的空白项。修改仅用于这份文稿，不更新文献库。</p>
        ) : (
          !notesOnly && (
            <p className="lyx-muted lyx-full-field">
              缺失字段可留空。手工录入或修改后的题录会标记为待核对。
            </p>
          )
        )}
        {(error || problem) && (
          <p className="lyx-error lyx-full-field" role="alert">
            {problem || error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

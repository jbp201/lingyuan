import { useEffect, useMemo, useState } from 'react'
import { Download, FilePlus2, LoaderCircle, RefreshCw } from 'lucide-react'
import type { StudioSummary } from '../contract'
import { flushStudioItem, listStudioItems, loadWork } from '../library'
import type { CitationStyle } from '../model'
import { citeLabels } from '../research/citations'
import { Button, Dialog, Tabs, useStudio } from '../shared'
import { useRoom } from './context'
import { check } from './documents'
import type { Clip } from './model'
import { audit, sameAudit, type Audit } from './verify'
import { compose, labelOf, paperOf, workbookOf, type OutputOptions, type Section } from './writing'
import { useTask } from './useTask'

type Destination = 'paper' | 'sheet' | 'append'
export function WritingDialog({ items }: { items: Clip[] }) {
  const { store, study, report, show, leave } = useRoom()
  const { start, save } = useStudio()
  const { busy, progress, error, run, stop } = useTask()
  const [proof, set] = useState<Audit>()
  const [handoff, protect] = useState(false)
  const [dest, change] = useState<Destination>('paper')
  const [docs, list] = useState<StudioSummary[]>()
  const [paperId, insert] = useState('')
  const [details, moreDetails] = useState(40)
  const [limit, more] = useState(32)
  const [options, edit] = useState<OutputOptions>({ quotes: true, personal: false, style: study.style })
  const partial = items.length !== study.clips.length
  const sheet = dest === 'sheet',
    append = dest === 'append'
  const output = useMemo(() => {
    if (!proof) return {}
    try {
      return { data: compose(study, items, proof, options) }
    } catch (e) {
      return { issue: e instanceof Error ? e.message : '无法编排当前题录。' }
    }
  }, [study, items, proof, options])
  const { data, issue } = output
  const rows = data?.sections.flatMap((s) => s.rows) ?? []
  // Keep the collapsed preview small on phones. Counts and export use the entire selection.
  const preview: Section[] = []
  let remaining = limit
  for (const section of data?.sections ?? []) {
    const entries = sheet ? section.rows : section.rows.filter((row) => row.text || row.opinion)
    if (!entries.length && !section.thought) continue
    if (remaining > 0) preview.push({ ...section, rows: entries.slice(0, remaining) })
    remaining -= Math.max(1, entries.length)
  }
  const missing = rows.filter((r) => !r.state.cite)
  const unavailable = !data || (sheet ? !data.count : !data.writable) || (append && !paperId)
  const close = () => {
    if (handoff) return
    stop()
    show()
  }
  function apply(next: Audit) {
    set(next)
    if (!partial) report(next)
  }
  function review() {
    void run('回查原件', async (signal, step) => {
      const next = await audit(study, items, store.owner, signal, step)
      if (!signal.aborted) apply(next)
    })
  }
  useEffect(() => {
    const timer = window.setTimeout(review, 0)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (!append || docs) return
    let live = true
    void listStudioItems(store.owner)
      .then((all) => {
        if (live) list(all.filter((item) => item.kind === 'document'))
      })
      .catch(() => {
        if (live) list([])
      })
    return () => {
      live = false
    }
  }, [append, docs, store])
  function deliver(download: boolean) {
    if (!data || !proof || unavailable) return
    void run('正在编排副本', async (signal, step) => {
      // Leave a file-export recovery path available if the workset store has run out of space.
      if (download) await store.flush().catch(() => {})
      else await store.flush()
      check(signal)
      const scope = store.owner
      if (append) await flushStudioItem(paperId, scope)
      const base = append ? await loadWork(paperId, scope) : undefined
      check(signal)
      if (append && base?.content.kind !== 'document') throw new Error('原文稿已移除，请重新选择。')
      const original = base?.content.kind === 'document' ? base.content : undefined
      const combined = original ? compose(study, items, proof, options, original) : data
      let bytes: Uint8Array | undefined
      if (download)
        bytes = sheet
          ? await (await import('./excel')).writeTable(data)
          : await (await import('./word')).writeNotes(data)
      const content = download ? undefined : sheet ? workbookOf(combined) : paperOf(combined, original)
      check(signal)
      const latest = await audit(study, items, scope, signal, step)
      check(signal)
      if (!sameAudit(proof, latest)) {
        apply(latest)
        throw new Error('原件或题录状态发生变化。已更新核对结果，请检查后重新输出。')
      }
      if (base && (await loadWork(base.id, scope)).revision !== base.revision)
        throw new Error('目标文稿已变动，请重新核对后再生成副本。')
      check(signal)
      if (!store.active || store.read().study !== study)
        throw new Error('工作集已更新，请重新打开写作面板。')
      if (bytes) {
        protect(true)
        step('等待系统保存')
        try {
          await save(data.title, sheet ? 'xlsx' : 'docx', bytes)
        } finally {
          protect(false)
        }
        if (!signal.aborted) show()
      } else if (content) {
        leave()
        start(base ? base.title + ' · 研读副本' : data.title, content)
      }
    })
  }
  return (
    <Dialog
      wide
      title="写作与导出"
      onClose={close}
      footer={
        <>
          {(error || issue) && (
            <p className="lyrd-issue" role="alert">
              {error || issue}
            </p>
          )}
          {busy ? (
            <>
              <span role="status" className="lyrd-progress">
                <LoaderCircle size={16} className="lyx-spin" />
                {progress}
              </span>
              {!handoff && <Button onClick={close}>取消</Button>}
            </>
          ) : (
            <>
              {!append && (
                <Button icon={Download} tone="outline" disabled={unavailable} onClick={() => deliver(true)}>
                  保存 {sheet ? 'Excel' : 'Word'}
                </Button>
              )}
              <Button tone="primary" icon={FilePlus2} disabled={unavailable} onClick={() => deliver(false)}>
                {append ? '生成文稿副本' : '在办公区新建'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lyrd-form lyx-stack" inert={busy}>
        <div className="lyx-line">
          <strong>
            {study.title} · {partial ? '仅勾选' : '全部'} {items.length} 条
          </strong>
          <Button icon={RefreshCw} onClick={review}>
            重新回查
          </Button>
        </div>
        <Tabs<Destination>
          label="成果类型"
          value={dest}
          onChange={change}
          options={[
            ['paper', '研读文稿'],
            ['sheet', '证据表'],
            ['append', '追加至副本'],
          ]}
        />
        {append ? (
          <>
            <label className="lyx-field">
              选择要扩写的文稿
              <select value={paperId} onChange={(e) => insert(e.target.value)}>
                <option value="">请选择</option>
                {docs?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
            <p className="lyrd-tip">
              沿用原稿的引文样式、正文、题录、插图和排版，不带入审阅与历史。追加至独立副本，原稿保持不变。
            </p>
          </>
        ) : (
          <label className="lyx-field">
            引文格式
            <select
              value={options.style}
              onChange={(e) => {
                const style = e.target.value as CitationStyle
                edit({ ...options, style })
                store.update((s) => ({ ...s, style }))
              }}
            >
              {Object.entries(citeLabels).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={options.quotes}
            onChange={(e) => edit({ ...options, quotes: e.target.checked })}
          />
          包含已人工核对并通过回查的原句
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={options.personal}
            onChange={(e) => edit({ ...options, personal: e.target.checked })}
          />
          {partial ? '包含勾选笔记的个人观点，不含整组归纳' : '包含个人观点与主题归纳'}
        </label>
        {data && (
          <>
            <div className="lyrd-tip">
              <strong>
                将写入 {data.verified} 条原句，其中 {data.cited} 条附正式引文
              </strong>
              <p>无可用题录的已核原句只注明本机来源。个人观点与原句分开，不能据此判断论证是否成立。</p>
            </div>
            {!sheet && !data.writable && (
              <p className="lyrd-warning">暂无可写入内容。可先在笔记中核对原句，或勾选包含个人观点。</p>
            )}
            {sheet && (
              <p className="lyx-muted">
                表格含研读笔记、主题归纳、引文题录与回查提示。未通过回查的摘录文字留空。
              </p>
            )}
            {data.sources.some((s) => s.flag === 'correction' || !s.authors.length || !s.year) && (
              <p className="lyrd-warning">有题录带更正标记或缺少作者、年份，请在提交前核对原始出版信息。</p>
            )}
            {!!missing.length && (
              <details>
                <summary>
                  {options.quotes ? '未能生成正式引文' : '回查提示'} · {missing.length} 条
                </summary>
                <div className="lyrd-list lyrd-compact-list">
                  {missing.slice(0, details).map((r) => (
                    <article key={r.number}>
                      <strong>
                        {r.number} · {r.state.title} · 第 {r.item.page} 页
                      </strong>
                      <p>
                        {r.state.quoteStatus} · {r.state.recordStatus}
                      </p>
                    </article>
                  ))}
                  {missing.length > details && (
                    <Button onClick={() => moreDetails(details + 40)}>更多回查提示</Button>
                  )}
                </div>
              </details>
            )}
            {!!preview.length && (
              <details>
                <summary>核对输出文字与位置</summary>
                <div className="lyrd-list">
                  {preview.map((s, i) => (
                    <article key={i}>
                      <strong>{s.title}</strong>
                      {s.thought && (
                        <p className="lyrd-thought">
                          <b>我的归纳</b>
                          {s.thought}
                        </p>
                      )}
                      {s.rows.map((row) => (
                        <div key={row.number}>
                          <small>{labelOf(row)}</small>
                          {row.text && <p className="lyrd-extract">{row.text}</p>}
                          {row.text && (
                            <small>
                              {row.citation
                                ? append
                                  ? '将按原稿格式插入引文，序号随全文重排。'
                                  : '原句出处　' + row.citation
                                : '仅注明本机来源。'}
                            </small>
                          )}
                          {sheet && (
                            <small>
                              {row.state.quoteStatus} · {row.state.recordStatus}
                            </small>
                          )}
                          {row.opinion && (
                            <p className="lyrd-thought">
                              <b>我的观点</b>
                              {row.opinion}
                            </p>
                          )}
                        </div>
                      ))}
                    </article>
                  ))}
                </div>
                {remaining < 0 && <Button onClick={() => more(limit + 32)}>继续预览</Button>}
              </details>
            )}
            {!!data.bibliography.length && !append && (
              <details>
                <summary>参考文献 · {data.bibliography.length} 条</summary>
                {data.bibliography.map((text, i) => (
                  <p key={i}>{text}</p>
                ))}
              </details>
            )}
          </>
        )}
        <p className="lyx-muted">
          输出前会再次回查。成果含工作集名、主题和来源文件名。文件与办公副本将独立保存，请留意未公开的内容。
        </p>
      </div>
    </Dialog>
  )
}

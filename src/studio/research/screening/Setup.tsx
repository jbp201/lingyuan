import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Library, Plus, Search, Trash2, FileUp } from 'lucide-react'
import { Button, Dialog, Tabs, useStudio } from '../../shared'
import type { StudioSummary } from '../../contract'
import { useTask } from '../../reading/useTask'
import { errorText, type CitationStyle, type Source } from '../../model'
import { empty, fork, limits, lists, newProject, reasonsOf, type Project, type Protocol } from './model'
import { append, catalogues, readFeed, type Feed } from './material'
import { protocolOf } from './exchange'
import { Field, Notice, Progress } from './pieces'

export type Input = { work: string; title: string; items: Source[]; chosen: boolean; style: CitationStyle }
function recordOf(work: string, title: string, n: number, items: Source[]): Feed {
  return { id: work, title, label: '来源 ' + (n + 1), date: '', strategy: '', items }
}
function Choose({
  input,
  initial,
  used,
  number,
  close,
  take,
}: {
  input: Input
  initial?: Feed
  used: string[]
  number: number
  close: () => void
  take: (feed: Feed) => void
}) {
  const { scope } = useStudio()
  const [options, show] = useState<StudioSummary[]>([])
  const [id, choose] = useState(initial?.id ?? '')
  const [list, set] = useState<Source[]>([])
  const [selected, pick] = useState(new Set<string>())
  const [query, search] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [limit, more] = useState(32)
  const term = useDeferredValue(query.trim().toLowerCase())
  useEffect(() => {
    let alive = true
    void catalogues(scope, input.work)
      .then((values) => {
        if (alive) show(values)
      })
      .catch((e) => {
        if (alive) fail(errorText(e))
      })
    return () => {
      alive = false
    }
  }, [scope, input.work])
  useEffect(() => {
    const ctl = new AbortController()
    const { signal } = ctl
    set([])
    pick(new Set())
    search('')
    more(32)
    if (!id) return
    wait(true)
    fail('')
    void (
      initial?.raw
        ? Promise.resolve(initial.raw.items)
        : id === input.work
          ? Promise.resolve(input.items)
          : readFeed(scope, id, signal)
    )
      .then((sources) => {
        if (signal.aborted) return
        set(sources)
        if (initial?.id === id) pick(new Set(initial.items?.map((r) => r.key)))
        if (!sources.length) fail('此范围没有题录，请切换文献库。')
      })
      .catch((e) => {
        if (!signal.aborted) fail(errorText(e))
      })
      .finally(() => {
        if (!signal.aborted) wait(false)
      })
    return () => ctl.abort()
  }, [id, input, initial, scope])
  const visible = useMemo(
    () =>
      list.filter(
        (r) => !term || [r.title, r.year, r.doi, ...r.authors].join(' ').toLowerCase().includes(term),
      ),
    [list, term],
  )
  const title =
    id === input.work
      ? input.title
      : options.find((o) => o.id === id)?.title || initial?.title || '其他文献库'
  const rows = list.filter((r) => selected.has(r.key))
  const hidden = rows.length - visible.filter((r) => selected.has(r.key)).length
  return (
    <Dialog
      wide
      title="选择来源题录"
      onClose={close}
      footer={
        <>
          <small className="lyx-flex">已选 {rows.length} 条</small>
          <Button onClick={close}>取消</Button>
          <Button
            icon={Check}
            tone="primary"
            disabled={busy || !rows.length}
            onClick={() => take(initial ? { ...initial, items: rows } : recordOf(id, title, number, rows))}
          >
            确认范围
          </Button>
        </>
      }
    >
      <div className="lysc-stack">
        {initial ? (
          <strong>{title}</strong>
        ) : (
          <label className="lyx-field">
            本机文献库
            <select aria-label="本机文献库" value={id} onChange={(e) => choose(e.target.value)}>
              <option value="">选择一个文献库</option>
              {!used.includes(input.work) && !!input.items.length && (
                <option value={input.work}>{input.title} · 当前范围</option>
              )}
              {options
                .filter((o) => !used.includes(o.id))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
            </select>
          </label>
        )}
        {busy && <small role="status">正在读取本机题录…</small>}
        {error && (
          <p className="lysc-alert" role="alert">
            {error}
          </p>
        )}
        {!!list.length && (
          <>
            <label className="lysc-search">
              <Search size={16} />
              <input
                aria-label="查找来源题录"
                type="search"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  more(32)
                }}
                placeholder="题名、作者、年份或 DOI"
              />
            </label>
            <div className="lysc-line">
              <small>匹配 {visible.length} 条</small>
              <Button
                tone="soft"
                disabled={!visible.length || term !== query.trim().toLowerCase()}
                onClick={() => pick(new Set([...selected, ...visible.map((r) => r.key)]))}
              >
                勾选匹配项
              </Button>
              <Button disabled={!selected.size} onClick={() => pick(new Set())}>
                清空选择
              </Button>
            </div>
            {hidden > 0 && <Notice>筛选隐藏了 {hidden} 条已选题录，这些也将加入。</Notice>}
            <div className="lysc-choose">
              {visible.slice(0, limit).map((r) => (
                <label key={r.key}>
                  <input
                    type="checkbox"
                    checked={selected.has(r.key)}
                    onChange={(e) => {
                      const next = new Set(selected)
                      if (e.target.checked) next.add(r.key)
                      else next.delete(r.key)
                      pick(next)
                    }}
                  />
                  <span>
                    {initial?.raw ? '第 ' + r.key + ' 条 · ' : ''}
                    {r.title || r.doi}
                    <small>{[r.authors[0], r.year, r.doi].filter(Boolean).join(' · ')}</small>
                  </span>
                </label>
              ))}
              {visible.length > limit && <Button onClick={() => more(limit + 32)}>继续显示</Button>}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}

interface Props {
  input: Input
  current?: Project
  mode: 'new' | 'sources' | 'rules'
  close: () => void
  finish: (project: Project, skipped: number, signal: AbortSignal) => Promise<void>
}
export function Setup({ input, current, mode, close, finish }: Props) {
  const original = current?.pool
  const [initial] = useState(() => original ?? empty(input.title.slice(0, 74) + ' · 文献筛选', input.style))
  const [name, rename] = useState(
    mode === 'rules' ? initial.name.slice(0, 100) + ' · 新标准' : initial.name,
  )
  const [rules, edit] = useState<Protocol>(initial.protocol)
  const [reasons, reason] = useState(rules.reasons.join('\n'))
  const [terms, highlight] = useState(rules.terms.join('、'))
  const [step, view] = useState<'rules' | 'sources'>(mode === 'sources' ? 'sources' : 'rules')
  const existing = initial.batches.length
  const [feeds, change] = useState<Feed[]>(() =>
    mode === 'new' && input.items.length ? [recordOf(input.work, input.title, 0, input.items)] : [],
  )
  const [chooser, open] = useState<number>()
  const files = useRef<HTMLInputElement>(null)
  const [picking, mark] = useState(false)
  const count = feeds.reduce((n, f) => n + (f.items?.length ?? 0), 0)
  const task = useTask()
  function importFiles(source: File[]) {
    if (!source.length) return
    void task.run('打开原始题录文件', async (signal, step) => {
      mark(true)
      try {
        if (existing + feeds.length + source.length > limits.batches)
          throw new Error('本轮最多 120 个来源批次，请减少选择的文件。')
        if (source.reduce((n, f) => n + f.size, 0) > limits.material)
          throw new Error('本次选择超过 25 MB，请分批导入。')
        const { rawFeed } = await import('./raw')
        const added: Feed[] = []
        let total = feeds.reduce((n, f) => n + (f.raw?.items.length ?? 0), 0)
        for (const file of source) {
          signal.throwIfAborted()
          const f = await rawFeed(file, existing + feeds.length + added.length, signal, (msg) =>
            step(file.name + ' · ' + msg),
          ).catch((e) => {
            throw new Error(file.name + ' · ' + errorText(e))
          })
          total += f.items?.length ?? 0
          if (total > limits.records)
            throw new Error('暂存的原始文件题录超过 8,000 条，请分批选择较小范围。')
          added.push(f)
        }
        signal.throwIfAborted()
        change([...feeds, ...added])
      } finally {
        mark(false)
      }
    })
  }
  function revise(i: number, fields: Partial<Feed>) {
    task.fail('')
    change(feeds.map((f, n) => (i === n ? { ...f, ...fields } : f)))
  }
  function protocol() {
    if (!name.trim()) throw new Error('请填写筛选项目名称。')
    const codes = reasonsOf(reasons),
      keys = lists(terms)
    if (codes.length > 45 || codes.some((s) => s.length > limits.reason))
      throw new Error('常用理由最多 45 条，每条最多 180 字符。')
    if (keys.length > 50 || keys.some((s) => s.length > 90))
      throw new Error('最多 50 个阅读高亮词，每个最多 90 字符。')
    return protocolOf({ ...rules, reasons: codes, terms: keys })
  }
  function submit() {
    if (mode === 'new' && step === 'rules') {
      try {
        protocol()
        task.fail('')
        view('sources')
      } catch (e) {
        task.fail(errorText(e))
      }
      return
    }
    void task.run('检查题录并创建本机记录', async (signal) => {
      if (mode === 'rules' && current) {
        await finish(fork(current, name.trim(), protocol()), 0, signal)
        return
      }
      const base = current ? initial : { ...initial, name: name.trim(), protocol: protocol() }
      const { pool, skipped } = append(base, feeds)
      await finish(current ? { ...current, pool } : newProject(pool), skipped, signal)
    })
  }
  const locked = task.busy
  return (
    <Dialog
      wide
      title={mode === 'rules' ? '按新标准另建项目' : mode === 'sources' ? '补充题录' : '新建文献筛选'}
      onClose={() => {
        if (!locked) close()
      }}
      footer={
        <>
          <Progress task={task} cancel={picking} />
          {!locked && (
            <>
              <Button onClick={close}>取消</Button>
              {mode === 'new' && step === 'sources' && (
                <Button onClick={() => view('rules')}>上一步</Button>
              )}
              <Button
                tone="primary"
                icon={ArrowRight}
                onClick={submit}
                disabled={step === 'sources' && !count}
              >
                {mode === 'new' && step === 'rules'
                  ? '选择来源'
                  : mode === 'sources'
                    ? '加入项目'
                    : '建立项目'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div inert={locked} className="lysc-stack">
        {mode === 'new' && (
          <Tabs<'rules' | 'sources'>
            label="建立步骤"
            value={step}
            onChange={view}
            options={[
              ['rules', '1  筛选标准'],
              ['sources', '2  来源与范围'],
            ]}
          />
        )}
        {step === 'rules' ? (
          <>
            {mode === 'rules' && (
              <Notice>
                原项目和判断完整保留。新项目沿用题录、已确认重复和本机 PDF 关联，两轮从头判断。
              </Notice>
            )}
            <Field label="项目名称" value={name} change={rename} max={limits.name} />
            <Field
              label="研究问题"
              value={rules.question}
              change={(question) => edit({ ...rules, question })}
              max={limits.question}
              rows={2}
              help="要回答什么问题？"
            />
            <div className="lysc-split">
              <Field
                label="纳入条件"
                value={rules.include}
                change={(include) => edit({ ...rules, include })}
                max={limits.rule}
                rows={4}
                help="适用对象、研究类型、可用证据等"
              />
              <Field
                label="排除条件"
                value={rules.exclude}
                change={(exclude) => edit({ ...rules, exclude })}
                max={limits.rule}
                rows={4}
                help="明确不符合条件的情况"
              />
            </div>
            <small>独立复核任务需要写明纳入和排除条件。已开始的项目可按新标准另建副本。</small>
            <Field label="常用排除理由 · 每行一项" value={reasons} change={reason} rows={4} max={9000} />
            <Field
              label="阅读高亮词"
              value={terms}
              change={highlight}
              max={5000}
              help="用顿号或逗号分隔，仅作阅读标记"
            />
          </>
        ) : (
          <>
            <Notice>
              仅复制所选题录与摘要，不带入私人标签和阅读笔记。来源名称会出现在报告，请填写实际数据库名或可公开的代号。入库时已合并的记录无法还原。
            </Notice>
            {mode === 'sources' && (
              <p className="lysc-warn">
                新增题录会改变复核范围。已发出的旧任务可能不能再比对，请先核对。原有判断会保留。
              </p>
            )}
            <div className="lysc-line lysc-feed-actions">
              <strong className="lyx-flex">
                本次 {count.toLocaleString()} 条 · {feeds.length} 批
              </strong>
              <Button tone="soft" icon={Plus} onClick={() => open(-1)}>
                添加文献库
              </Button>
              <input
                ref={files}
                type="file"
                hidden
                multiple
                aria-label="原始题录文件"
                accept=".ris,.bib,.bibtex,.json"
                onChange={(e) => {
                  const chosen = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  importFiles(chosen)
                }}
              />
              <Button tone="outline" icon={FileUp} onClick={() => files.current?.click()}>
                原始题录文件
              </Button>
            </div>
            <small>
              可直接选 RIS、BibTeX、CSL
              JSON。每份文件单独成批，同一文件中的重复记录也会保留，交由你核对。单份最多 8 MB。
            </small>
            {feeds.map((f, i) => (
              <section className="lysc-batch" key={f.id}>
                <div className="lysc-line">
                  <Library size={17} />
                  <strong className="lyx-flex">{f.title}</strong>
                  <Button onClick={() => open(i)}>已选 {f.items?.length ?? 0} 条</Button>
                  <Button
                    label={'移除 ' + f.title}
                    icon={Trash2}
                    onClick={() => change(feeds.filter((_, j) => i !== j))}
                  />
                </div>
                {f.id === input.work && (
                  <small>{input.chosen ? '以文献库勾选项为范围' : '以当前文献库的筛选结果为范围'}</small>
                )}
                {f.raw && (
                  <small>
                    {f.raw.kind} · 共 {f.raw.total} 项 · 识别题录 {f.raw.items.length} 条
                    {f.raw.skipped ? ' · 已略过非书目 ' + f.raw.skipped + ' 项' : ''}
                    。请核对题名和来源。文件名不会自动作为来源名称。
                  </small>
                )}
                <div className="lysc-split">
                  <Field
                    label="来源名称或代号"
                    value={f.label}
                    change={(label) => revise(i, { label })}
                    max={limits.name}
                  />
                  <label className="lyx-field">
                    检索日期
                    <input
                      aria-label="检索日期"
                      type="date"
                      value={f.date}
                      onChange={(e) => revise(i, { date: e.target.value })}
                    />
                  </label>
                </div>
                <Field
                  label="检索式与范围说明"
                  value={f.strategy}
                  change={(strategy) => revise(i, { strategy })}
                  max={limits.rule}
                  rows={2}
                  help="记录检索式、时间范围、筛选限制和入库前处理等"
                />
              </section>
            ))}
            {!feeds.length && <small>请添加本机文献库，并选择本轮需要的题录。</small>}
            <small>
              同一库中已选入本项目的同一原条目不会再次加入。跨库记录分别保留，由你核对重复。项目最多{' '}
              {limits.records.toLocaleString()} 条、25 MB 题录和摘要。
            </small>
          </>
        )}
      </div>
      {chooser !== undefined && (
        <Choose
          initial={chooser < 0 ? undefined : feeds[chooser]}
          input={input}
          number={feeds.length + existing}
          close={() => open(undefined)}
          used={feeds.map((f) => f.id)}
          take={(next) => {
            if (chooser < 0) change([...feeds, next])
            else revise(chooser, next)
            open(undefined)
          }}
        />
      )}
    </Dialog>
  )
}

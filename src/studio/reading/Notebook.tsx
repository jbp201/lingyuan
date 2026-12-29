import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  CheckCheck,
  Columns2,
  ExternalLink,
  FilePenLine,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { Button } from '../shared'
import { useRoom } from './context'
import { grouped, location, reorderClip, roles, type Clip } from './model'
import { useTask } from './useTask'
import { audit } from './verify'

export function Notebook() {
  const { store, study, selected, select, show, revisit, openOriginal, proof, report, switchTab } =
    useRoom()
  const [query, search] = useState('')
  const [topic, filter] = useState('')
  const [kind, narrow] = useState('all')
  const [expanded, expand] = useState(false)
  const [role, purpose] = useState('')
  const [source, restrict] = useState('')
  const [limit, more] = useState(36)
  const [removing, ask] = useState('')
  const { run, busy, progress, error, stop } = useTask()
  const all = useMemo(() => grouped(study), [study])
  const order = useMemo(() => all.flatMap((group) => group.clips), [all])
  const numbering = useMemo(() => new Map(order.map((c, n) => [c.id, n + 1])), [order])
  const files = useMemo(() => new Map(study.files.map((f) => [f.id, f])), [study.files])
  const sources = useMemo(
    () => [...new Map(order.map((c) => [c.file, files.get(c.file)?.title ?? c.title]))],
    [order, files],
  )
  const sourceName = sources.find(([key]) => key === source)?.[1]
  useEffect(() => {
    if (source && sourceName === undefined) restrict('')
  }, [source, sourceName])
  const chosen = [...selected].flatMap((key) => {
    const n = numbering.get(key)
    return n ? order[n - 1] : []
  })
  const needle = query.trim().toLowerCase()
  const q = useDeferredValue(needle)
  const filtering = !!q || !!role || !!source || kind !== 'all'
  const activeSearch = !!q
  const index = useMemo(() => {
    if (!activeSearch) return
    const data = new Map<string, string>()
    for (const group of all)
      for (const clip of group.clips) {
        const file = files.get(clip.file)
        const ref = file?.record?.source
        data.set(
          clip.id,
          [
            clip.title,
            file?.title,
            location(clip),
            group.topic.title,
            roles[clip.role],
            ref?.title,
            ref?.doi,
            ref?.year,
            ref?.authors.join(' '),
            clip.note,
            clip.quote?.text,
            clip.unplaced,
          ]
            .join(' ')
            .toLowerCase(),
        )
      }
    return data
  }, [activeSearch, all, files])
  const visible = all
    .filter((group) => !topic || group.topic.id === topic)
    .map((group) => ({
      ...group,
      clips: group.clips.filter((clip) => {
        if (source && source !== clip.file) return false
        if (role && role !== clip.role) return false
        if (q && !index?.get(clip.id)?.includes(q)) return false
        if (kind === 'checked') return !!clip.quote?.checked
        if (kind === 'pending') return !!clip.unplaced || (clip.quote && !clip.quote.checked)
        if (kind === 'personal') return !clip.quote && !clip.unplaced
        if (kind === 'problem') return !proof?.get(clip.id)?.cite
        return true
      }),
      all: group.clips,
    }))
  const matching = visible.flatMap((group) => group.clips)
  const hidden = chosen.length - matching.filter((clip) => selected.has(clip.id)).length
  const shown = new Set(matching.slice(0, limit).map((c) => c.id))
  function toggle(clip: Clip) {
    const next = new Set(selected)
    if (next.has(clip.id)) next.delete(clip.id)
    else next.add(clip.id)
    select(next)
  }
  function verify() {
    void run('回查中', async (signal, step) => {
      const result = await audit(study, order, store.owner, signal, step)
      if (!signal.aborted && store.active && store.read().study === study) report(result)
    })
  }
  function remove(clip: Clip) {
    store.update((s) => ({ ...s, clips: s.clips.filter((c) => c.id !== clip.id) }))
    if (selected.has(clip.id)) toggle(clip)
    ask('')
  }

  return (
    <section className="lyrd-notebook">
      <div className="lyrd-filters">
        <label className="lyrd-search">
          <Search size={15} />
          <input
            value={query}
            type="search"
            placeholder="摘录、观点、作者或 DOI"
            aria-label="搜索研读笔记"
            onChange={(e) => {
              search(e.target.value)
              more(36)
            }}
          />
        </label>
        <Button
          icon={SlidersHorizontal}
          label="按来源与用途筛选"
          aria-expanded={expanded}
          tone={expanded || source || role ? 'soft' : 'plain'}
          onClick={() => expand(!expanded)}
        />
        <select
          aria-label="筛选主题"
          value={topic}
          onChange={(e) => {
            filter(e.target.value)
            more(36)
          }}
        >
          <option value="">全部主题</option>
          {study.topics.map((t) => (
            <option value={t.id} key={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <select
          aria-label="筛选笔记状态"
          value={kind}
          onChange={(e) => {
            narrow(e.target.value)
            more(36)
          }}
        >
          <option value="all">全部笔记</option>
          <option value="pending">待核原句</option>
          <option value="checked">已人工核对</option>
          <option value="personal">仅个人记录</option>
          <option value="problem">未回查或无引文</option>
        </select>
        <Button
          icon={Plus}
          disabled={busy}
          onClick={() => {
            filter('')
            show({ kind: 'topics' })
          }}
        >
          新建主题
        </Button>
        {expanded && (
          <div className="lyrd-extra-filters">
            <select
              aria-label="筛选 PDF 来源"
              value={source}
              onChange={(e) => {
                restrict(e.target.value)
                more(36)
              }}
            >
              <option value="">全部 PDF 来源</option>
              {sources.map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
            <select
              aria-label="筛选写作用途"
              value={role}
              onChange={(e) => {
                purpose(e.target.value)
                more(36)
              }}
            >
              <option value="">全部用途</option>
              {Object.entries(roles).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
            <Button
              onClick={() => {
                restrict('')
                purpose('')
                filter('')
                narrow('all')
                search('')
                more(36)
              }}
            >
              清除筛选
            </Button>
          </div>
        )}
      </div>
      <div className="lyrd-compare-line" data-selection={!!chosen.length}>
        {busy ? (
          <>
            <span className="lyrd-progress" role="status">
              <LoaderCircle size={16} className="lyx-spin" />
              {progress}
            </span>
            <Button onClick={stop}>停止回查</Button>
          </>
        ) : (
          <>
            <Button icon={CheckCheck} tone="soft" disabled={!order.length} onClick={verify}>
              回查原件
            </Button>
            <Button
              disabled={!matching.length || q !== needle}
              onClick={() => select(new Set(matching.map((c) => c.id)))}
            >
              勾选结果
            </Button>
            {!!chosen.length && (
              <Button
                tone="soft"
                onClick={() => show({ kind: 'arrange', items: order.filter((c) => selected.has(c.id)) })}
              >
                整理所选
              </Button>
            )}
            {!!chosen.length && <Button onClick={() => select(new Set())}>清空 {chosen.length}</Button>}
            {(!chosen.length || chosen.length === 2) && (
              <Button
                tone="outline"
                icon={Columns2}
                disabled={chosen.length !== 2}
                onClick={() => revisit(chosen)}
              >
                对照两条
              </Button>
            )}
          </>
        )}
      </div>
      <div className="lyrd-note-scroll" inert={busy}>
        {error && (
          <p className="lyrd-issue" role="alert">
            {error}
          </p>
        )}
        {hidden > 0 && (
          <p className="lyrd-warning">
            已勾选 {chosen.length} 条，其中 {hidden} 条被筛选隐藏。整理和写作会包含全部勾选项。
          </p>
        )}
        {(filtering || topic) && (
          <p className="lyx-muted">
            符合条件 {matching.length} 条{sourceName && ' · ' + sourceName}
            {role && ' · ' + roles[role as keyof typeof roles]}
          </p>
        )}
        <p className="lyx-muted">
          {proof
            ? `本次回查 · ${[...proof.values()].filter((r) => r.verified).length} 条核对原句，${[...proof.values()].filter((r) => r.cite).length} 条可生成引文。只校验本机出处，不判断观点是否成立。`
            : '勾选两条笔记即可并排核对原页。未执行回查时，人工核对标记只表示上次保存的状态。'}
        </p>
        {visible.map((group) => {
          const entries = group.clips.filter((clip) => shown.has(clip.id))
          if ((group.clips.length || filtering) && !entries.length) return null
          return (
            <div key={group.topic.id} className="lyrd-section">
              <div className="lyrd-section-title">
                <strong>{group.topic.title}</strong>
                <small>{group.clips.length} 条</small>
                <Button
                  icon={Pencil}
                  onClick={() => {
                    filter('')
                    show({ kind: 'topics', topic: group.topic.id })
                  }}
                >
                  整理主题
                </Button>
              </div>
              {group.topic.thought && (
                <p className="lyrd-thought">
                  <b>我的归纳</b>
                  {group.topic.thought}
                </p>
              )}
              {entries.map((clip) => {
                const index = group.all.indexOf(clip)
                const file = files.get(clip.file)
                const n = numbering.get(clip.id)
                const state = proof?.get(clip.id)
                return (
                  <article key={clip.id} className="lyrd-card" data-current={selected.has(clip.id)}>
                    <header>
                      <label className="lyx-check">
                        <input
                          type="checkbox"
                          checked={selected.has(clip.id)}
                          onChange={() => toggle(clip)}
                          aria-label={`勾选笔记 ${n}`}
                        />
                        <span>
                          <strong>{state?.detached ? clip.title : (file?.title ?? clip.title)}</strong>
                          <small>
                            {location(clip)} · {roles[clip.role]} {clip.region && ' · 框选区域'}
                          </small>
                        </span>
                      </label>
                      <Button
                        icon={FilePenLine}
                        onClick={() =>
                          show({
                            kind: 'capture',
                            from: { file: clip.file, page: clip.page, existing: clip },
                          })
                        }
                      >
                        核对与编辑
                      </Button>
                    </header>
                    {(clip.quote || clip.unplaced) && (
                      <blockquote>
                        <b>
                          {clip.unplaced
                            ? '未定位的旧摘录'
                            : clip.quote?.layer === 'ocr'
                              ? '识别文字摘录'
                              : '原文摘录'}
                        </b>
                        {clip.quote?.text ?? clip.unplaced}
                      </blockquote>
                    )}
                    {clip.note && (
                      <p className="lyrd-thought">
                        <b>我的观点</b>
                        {clip.note}
                      </p>
                    )}
                    <p className="lyrd-verdict" data-ok={state?.cite}>
                      {state
                        ? state.quoteStatus + ' · ' + state.recordStatus
                        : !file
                          ? '已移出工作集，需重新加入原件'
                          : file.missing
                            ? '迁入后缺少原件，请先找回'
                            : clip.quote?.checked
                              ? '已人工核对 · 输出前将重新回查'
                              : clip.quote || clip.unplaced
                                ? '待核对原句'
                                : '个人记录，不是引文'}
                    </p>
                    {removing === clip.id ? (
                      <div className="lyx-wrap">
                        <span>删除这条研读笔记？原件保留。</span>
                        <Button onClick={() => ask('')}>取消</Button>
                        <Button tone="danger" onClick={() => remove(clip)}>
                          确认删除
                        </Button>
                      </div>
                    ) : (
                      <footer>
                        {file && !file.missing && !state?.detached ? (
                          <>
                            <Button icon={BookOpenCheck} tone="soft" onClick={() => revisit([clip])}>
                              回原页
                            </Button>
                            <Button
                              label={`在单篇阅读器打开笔记 ${n}`}
                              icon={ExternalLink}
                              onClick={() => openOriginal(clip.file, { page: clip.page })}
                            />
                            <Button onClick={() => show({ kind: 'bind', file: clip.file })}>
                              {file.record?.confirmed ? '核对题录' : '关联题录'}
                            </Button>
                          </>
                        ) : (
                          <Button tone="soft" onClick={() => show({ kind: 'restore', clip })}>
                            找回原件
                          </Button>
                        )}
                        <span className="lyx-flex" />
                        <Button
                          label={`上移笔记 ${n}`}
                          icon={ArrowUp}
                          disabled={!index}
                          onClick={() => store.update((s) => reorderClip(s, clip, -1))}
                        />
                        <Button
                          label={`下移笔记 ${n}`}
                          icon={ArrowDown}
                          disabled={index === group.all.length - 1}
                          onClick={() => store.update((s) => reorderClip(s, clip, 1))}
                        />
                        <Button label={`删除笔记 ${n}`} icon={Trash2} onClick={() => ask(clip.id)} />
                      </footer>
                    )}
                  </article>
                )
              })}
            </div>
          )
        })}
        {!matching.length && (
          <div className="lyrd-empty">
            <p>
              {order.length
                ? '没有符合条件的研读笔记。'
                : '在阅读窗摘录原句、记下观点，或从已有 PDF 摘注中选取。'}
            </p>
            <Button tone="outline" onClick={() => switchTab('reading')}>
              回到阅读窗
            </Button>
          </div>
        )}
        {matching.length > limit && (
          <Button tone="outline" onClick={() => more(limit + 36)}>
            再显示 36 条
          </Button>
        )}
      </div>
    </section>
  )
}

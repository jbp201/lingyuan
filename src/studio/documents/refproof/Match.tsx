import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog, useStudio } from '../../shared'
import { reference } from '../../research/citations'
import type { Paper } from '../../model'
import { active, choices, shelves, verify } from './catalog'
import { prepare, type Candidate, type Match, type Revision } from './changes'
import { brief, notice, sameDoi, type Proof } from './audit'
import { excerpt } from './Entry'

function Sources({
  proof,
  paper,
  choose,
  disabled,
}: {
  proof: Proof
  paper: Paper
  choose: (c: Candidate) => void
  disabled: boolean
}) {
  const { scope } = useStudio()
  const [saved, other] = useState(false),
    [query, type] = useState('')
  const [books, setBooks] = useState<{ id: string; title: string }[]>([])
  const [id, select] = useState('')
  const [external, setExternal] = useState<Candidate[]>([])
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [limit, more] = useState(12)
  const local = useMemo(() => proof.attached.map((e) => ({ source: e.source!, index: e.index })), [proof])
  useEffect(() => {
    if (!saved) return
    const task = new AbortController()
    wait(true)
    warn('')
    setExternal([])
    void (async () => {
      try {
        if (!id) setBooks(await shelves(scope, task.signal))
        else setExternal(await choices(id, scope, task.signal))
      } catch {
        if (!task.signal.aborted) warn('暂时无法读取，请确认所选文献库仍在本机并已保存。')
      } finally {
        if (!task.signal.aborted) wait(false)
      }
    })()
    return () => task.abort()
  }, [saved, id, scope])
  const text = query.trim().toLowerCase()
  const list = useMemo(
    () =>
      (saved ? external.filter((v) => v.catalog?.id === id) : local).filter(
        ({ source: v }) =>
          !text ||
          [v.key, v.title, v.year, v.doi, v.publication, ...v.authors]
            .join(' ')
            .toLowerCase()
            .includes(text),
      ),
    [saved, external, local, text, id],
  )
  return (
    <>
      <div className="lyrp-tabs">
        <button
          type="button"
          aria-pressed={!saved}
          onClick={() => {
            other(false)
            more(12)
            warn('')
          }}
        >
          本稿题录 {local.length}
        </button>
        <button
          type="button"
          aria-pressed={saved}
          onClick={() => {
            other(true)
            more(12)
          }}
        >
          本机文献库
        </button>
      </div>
      {saved && !!books.length && (
        <label className="lyx-field">
          选择已保存的文献库
          <select
            value={id}
            onChange={(e) => {
              select(e.target.value)
              more(12)
            }}
          >
            <option value="">请选择</option>
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {busy && saved ? (
        <p role="status">正在读取本机题录…</p>
      ) : error ? (
        <p role="alert" className="lyx-error">
          {error}
        </p>
      ) : saved && !id ? (
        <p className="lyx-muted">
          {books.length ? '只读取选中的文献库。' : '当前资料空间还没有已保存的文献库。'}
        </p>
      ) : (
        <>
          <input
            type="search"
            aria-label="查找候选题录"
            placeholder="搜索题名、作者、年份、标识或 DOI"
            value={query}
            onChange={(e) => {
              type(e.target.value)
              more(12)
            }}
          />
          {list.length ? (
            <div className="lyrp-choices">
              {list.slice(0, limit).map((item, i) => {
                const s = item.source
                return (
                  <button
                    type="button"
                    key={item.index ?? i}
                    disabled={disabled}
                    onClick={() => choose(item)}
                  >
                    <strong>
                      {brief(
                        reference(s, paper.citationStyle) || s.title || s.doi || '题录无可用内容',
                        250,
                      )}
                    </strong>
                    <small>
                      {item.index !== undefined ? '本稿第 ' + (item.index + 1) + ' 条 · ' : ''}[@{s.key}] ·{' '}
                      {s.provenance === 'local' ? '本机录入' : s.provenance}
                      {s.flag && <b className="lyrp-caution"> · {notice(s)}</b>}
                    </small>
                  </button>
                )
              })}
              {limit < list.length && (
                <Button onClick={() => more(limit + 20)}>继续显示 · 还有 {list.length - limit} 条</Button>
              )}
            </div>
          ) : (
            <p className="lyx-muted">
              {!saved && !local.length ? '此稿还没有可用题录。可从本机文献库选择。' : '没有匹配的题录。'}
            </p>
          )}
        </>
      )}
    </>
  )
}

function Locations({ pick, set }: { pick: Match; set: (v: Match) => void }) {
  const { row, selected } = pick
  const group = row.calls
  const [limit, more] = useState(12)
  const available = group.filter((c) => !c.lock)
  const single = group.find((c) => selected.has(c.at)) ?? group[0]
  return (
    <>
      <div className="lyrp-origin">
        <small>原句 · 第 {single.line} 行</small>
        <p>{excerpt(single)}</p>
        {single.lock && <p className="lyrp-caution">{single.lock}</p>}
      </div>
      {!!row.written.length && (
        <div className="lyrp-peers">
          <b>文末同号书目，仅供人工比对</b>
          {row.written.slice(0, 3).map((item) => (
            <small key={item.at}>
              第 {item.line} 行 · {brief(item.raw, 180)}
            </small>
          ))}
          <small>匹配后会另外生成参考文献。原有手写书目不会删除，请复查是否重复。</small>
        </div>
      )}
      {group.length > 1 && (
        <details className="lyrp-pick">
          <summary>
            已选 {selected.size} / {group.length} 处相同标记 · 选择原句
          </summary>
          <div className="lyrp-line">
            <Button
              tone="soft"
              onClick={() => set({ ...pick, selected: new Set(available.map((c) => c.at)) })}
            >
              全选可改的 {available.length} 处
            </Button>
            <Button onClick={() => set({ ...pick, selected: new Set() })}>清空选择</Button>
          </div>
          {group.slice(0, limit).map((c) => (
            <label key={c.at}>
              <input
                type="checkbox"
                checked={selected.has(c.at)}
                disabled={!!c.lock}
                onChange={(e) => {
                  const next = new Set(selected)
                  if (e.target.checked) next.add(c.at)
                  else next.delete(c.at)
                  set({ ...pick, selected: next })
                }}
              />
              <span>
                第 {c.line} 行 · {excerpt(c)}
                {c.lock && <small>{c.lock}</small>}
              </span>
            </label>
          ))}
          {limit < group.length && <Button onClick={() => more(limit + 20)}>继续显示原句</Button>}
        </details>
      )}
      {available.length < group.length && group.length > 1 && (
        <small>另有 {group.length - available.length} 处需在原文单独核对，已跳过。</small>
      )}
      {!selected.size && (
        <p role="status" className="lyx-muted">
          请至少选择一处可以修改的原句。
        </p>
      )}
    </>
  )
}

function Proposed({
  plan,
  choice,
  proof,
  choose,
}: {
  plan: Revision
  choice: Candidate
  proof: Proof
  choose: (v: Candidate) => void
}) {
  const { source } = plan
  const [limit, more] = useState(10)
  return (
    <>
      <div className="lyrp-proposal">
        <small>
          {choice.catalog ? brief(choice.catalog.title, 50) : plan.added ? '来自插入引文候选' : '本稿题录'}{' '}
          · [@{source.key}]
        </small>
        <p>{plan.formatted}</p>
        {plan.added && <small>仅把此条题录的著录字段加入文稿，不复制摘要、笔记、标签或原页。</small>}
        {plan.added && choice.source.key !== source.key && (
          <small>为避免误关联其余位置，使用新标识 {source.key}。</small>
        )}
        {plan.duplicate && (
          <div className="lyrp-peers">
            <p className="lyrp-caution">本稿已有相同 DOI。请先比较，避免重复加入。</p>
            {proof.attached
              .filter((v) => sameDoi(v.source!) === sameDoi(source))
              .slice(0, 3)
              .map((v) => (
                <div key={v.index}>
                  <small>{brief(v.formatted, 210)}</small>
                  <Button tone="outline" onClick={() => choose({ index: v.index, source: v.source! })}>
                    改用本稿 [@{v.key}]
                  </Button>
                </div>
              ))}
          </div>
        )}
        {source.flag && (
          <p className="lyrp-caution">{notice(source)}。请核对原始公告和资料后再决定是否使用。</p>
        )}
      </div>
      {!!plan.renamed.length && (
        <div className="lyrp-caution">
          同一标识存在歧义，确认时也将区分下列本稿题录。未选原句保留原来使用的来源。
          {plan.renamed.map((v) => (
            <small key={v.to}>
              [@{v.from}] → [@{v.to}] · {brief(v.title)}
            </small>
          ))}
        </div>
      )}
      {!!plan.reordered && (
        <p className="lyx-muted">
          按首次引用顺序，另有 {plan.reordered} 处引文的显示序号将随之变化。原标记保留。
        </p>
      )}
      {plan.edits.some((e) => e.after.locator) && (
        <p className="lyx-muted">保留已填页码或章节。原题录的研读链接不会转给新来源，请核对位置。</p>
      )}
      {!!plan.reordered && proof.manual.length > plan.edits.filter((e) => e.before.manual).length && (
        <p className="lyrp-caution">手写的数字不会随自动序号改变，请核对尚未关联的位置。</p>
      )}
      <ol className="lyrp-lines">
        {plan.edits.slice(0, limit).map(({ before, after }) => (
          <li key={before.at}>
            <small>
              第 {before.line} 行 ·{' '}
              {before.label === after.label
                ? '显示仍为 ' + brief(after.label)
                : brief(before.label) + ' → ' + brief(after.label)}
            </small>
            <p>{excerpt(after)}</p>
            {after.pageNote && <small>{after.pageNote}</small>}
          </li>
        ))}
      </ol>
      {plan.edits.length > limit && (
        <Button onClick={() => more(limit + 20)}>继续显示 · 还有 {plan.edits.length - limit} 处</Button>
      )}
    </>
  )
}

interface Props {
  paper: Paper
  proof: Proof
  pick: Match
  set: (v: Match) => void
  back: () => void
  inserting: boolean
  apply: (plan: Revision) => void
}
export default function MatchView({ paper, proof, pick, set, back, apply, inserting }: Props) {
  const { scope } = useStudio()
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const task = useRef<AbortController | null>(null)
  const value = useMemo(() => {
    if (!pick.choice || !pick.selected.size) return
    try {
      return prepare(paper, proof, pick)
    } catch (e) {
      return e instanceof Error ? e.message : '无法确认引用关系，请重新选择。'
    }
  }, [paper, proof, pick])
  useEffect(() => {
    const stop = () => task.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    window.addEventListener('lingyuan:sign-out', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
      window.removeEventListener('lingyuan:sign-out', stop)
    }
  }, [])
  const change = (next: Match) => {
    if (!busy) {
      warn('')
      set(next)
    }
  }
  const choose = (choice?: Candidate) => change({ ...pick, choice })
  const cancel = () => {
    task.current?.abort()
    back()
  }
  async function confirm() {
    if (!pick.choice || !value || typeof value === 'string' || task.current) return
    const job = new AbortController()
    task.current = job
    wait(true)
    warn('')
    try {
      await verify(pick.choice, scope, job.signal)
      active(scope, job.signal)
      apply(value)
    } catch {
      if (!job.signal.aborted) warn('未写入文稿。请确认所选文献库没有变化，再重新选择来源。')
    } finally {
      if (!job.signal.aborted) {
        wait(false)
        task.current = null
      }
    }
  }
  return (
    <Dialog
      title={pick.choice ? '确认引文关联' : '匹配题录'}
      wide
      onClose={cancel}
      footer={
        <>
          <Button onClick={cancel}>{inserting ? '返回引文' : '返回核对'}</Button>
          {pick.choice && (
            <>
              <Button disabled={busy} onClick={() => choose()}>
                更换题录
              </Button>
              <Button
                tone="primary"
                disabled={busy || !value || typeof value === 'string'}
                onClick={() => void confirm()}
              >
                {busy ? '核对中…' : '确认关联 ' + pick.selected.size + ' 处'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lyrp">
        <Locations pick={pick} set={change} />
        {error && (
          <p role="alert" className="lyx-error">
            {error}
          </p>
        )}
        {pick.choice ? (
          typeof value === 'string' ? (
            <p role="alert" className="lyx-muted">
              {value}
            </p>
          ) : (
            value && <Proposed plan={value} choice={pick.choice} proof={proof} choose={choose} />
          )
        ) : (
          <Sources proof={proof} paper={paper} choose={choose} disabled={!pick.selected.size} />
        )}
      </div>
    </Dialog>
  )
}

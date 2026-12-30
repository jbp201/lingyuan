import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FileCheck2 } from 'lucide-react'
import { Button, Dialog, Empty, useStudio } from '../../shared'
import type { Paper } from '../../model'
import { citeLabels } from '../../research/citations'
import { inspect, type Entry, type Proof } from './audit'
import { active } from './catalog'
import EntryView, { issueCount, nameOf } from './Entry'
import MatchView from './Match'
import Supplement from './Supplement'
import type { Match, Start } from './changes'
import type { Evidence } from './word'
import './refproof.css'

interface Props {
  paper: Paper
  title: string
  preset?: Start
  resume?: () => void
  close: () => void
  locate: (at: number, end: number) => void
  apply: (v: { next: Paper; at?: number; end?: number; notice: string }) => void
}
type Tab = '待核' | '已引' | '未引' | '手写'
const labels: Tab[] = ['待核', '已引', '未引', '手写']
const pageSize = 9
function pendingRows(proof: Proof, word?: Evidence) {
  const rank = (row: Entry) =>
    row.source?.flag === 'withdrawn' ? 0 : row.source?.flag === 'correction' ? 1 : row.source ? 3 : 2
  return proof.entries.filter((row) => issueCount(row, word) > 0).sort((a, b) => rank(a) - rank(b))
}

function earlier(proof: Proof, preset?: Start): Match | undefined {
  if (!preset) return
  const row = proof.entries.find((v) => !v.manual && !v.source && v.key === preset.key)
  if (!row) return
  const chosen = proof.attached.find((v) => v.source === preset.source)
  return {
    row,
    choice: { index: chosen?.index, source: preset.source },
    selected: new Set(row.calls.filter((c) => !c.lock).map((c) => c.at)),
  }
}
function matches(v: Entry, text: string) {
  if (!text) return true
  if (
    [
      v.key,
      nameOf(v),
      v.formatted,
      ...v.problems,
      v.source?.doi,
      v.source?.year,
      ...(v.source?.authors ?? []),
    ]
      .join(' ')
      .toLowerCase()
      .includes(text)
  )
    return true
  return (
    v.calls.some((c) => (c.left + c.raw + c.right).toLowerCase().includes(text)) ||
    v.written.some((e) => e.raw.toLowerCase().includes(text))
  )
}

function WordResult({ proof, data }: { proof: Proof; data: Evidence }) {
  const listed = [...data.listed.values()].filter((v) => v.state === 'match').length
  const unresolved = new Set(proof.compiled.unresolved)
  const missing = proof.calls.filter(
    (c) => data.positions.get(c.at)?.state === 'match' && unresolved.has(c.key),
  ).length
  const mismatch = listed !== proof.compiled.references.length || listed !== data.entries
  return (
    <div className="lyrp-word" role="status">
      <b className={mismatch || data.changed ? 'lyrp-caution' : ''}>
        DOCX ·{' '}
        {proof.compiled.references.length
          ? '自动书目 ' + listed + '/' + proof.compiled.references.length + ' 条文字与顺序一致'
          : '没有自动生成的书目'}
      </b>
      {mismatch && <span>实际读到 {data.entries} 条自动生成的参考文献，请核对差异。</span>}
      {!!proof.calls.length && (
        <span>
          已关联且原句文字一致 {data.matched - missing} 处
          {data.changed ? ' · 差异 ' + data.changed + ' 处' : ''}
          {data.unclear ? ' · 需人工核对 ' + data.unclear + ' 处' : ''}
        </span>
      )}
      {!!data.written.size && (
        <span>
          另有手写书目 {data.written.size} 条，唯一比对到{' '}
          {[...data.written.values()].filter((v) => v.state === 'match').length} 条。
        </span>
      )}
      {!!missing && <span className="lyrp-caution">另有 {missing} 处未关联标记按原文写入 Word。</span>}
    </div>
  )
}

function Desk({ paper, title, close, locate, apply, preset, proof, resume }: Props & { proof: Proof }) {
  const { scope } = useStudio()
  const [pick, match] = useState<Match | undefined>(() => earlier(proof, preset))
  const [supplement, fill] = useState<Entry>()
  const [word, show] = useState<Evidence>()
  const [busy, wait] = useState(false)
  const [failure, fail] = useState('')
  const pending = useRef<AbortController | null>(null)
  const groups = useMemo(() => {
    const result: Record<Tab, Entry[]> = { 待核: pendingRows(proof, word), 已引: [], 未引: [], 手写: [] }
    for (const row of proof.entries) {
      if (row.manual) result.手写.push(row)
      else if (row.order) result.已引.push(row)
      else if (row.source) result.未引.push(row)
    }
    return result
  }, [proof, word])
  const initial = labels.find((tab) => groups[tab].length) ?? '已引'
  const [tab, choose] = useState<Tab>(initial)
  const [open, toggle] = useState<Entry | undefined>(groups[initial][0])
  const [query, type] = useState('')
  const [page, move] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const filtered = useMemo(
    () => groups[tab].filter((v) => matches(v, query.trim().toLowerCase())),
    [groups, query, tab],
  )
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1))
  const start = current * pageSize
  function reset(n = 0) {
    move(n)
    toggle(undefined)
    requestAnimationFrame(() => list.current?.closest('.lyx-dialog-content')?.scrollTo(0, 0))
  }
  function cancel() {
    pending.current?.abort()
    pending.current = null
    wait(false)
  }
  async function read() {
    if (pending.current) return
    const job = new AbortController()
    pending.current = job
    wait(true)
    fail('')
    show(undefined)
    try {
      active(scope, job.signal)
      const { checkWord } = await import('./word')
      active(scope, job.signal)
      const result = await checkWord(title, paper, proof, job.signal)
      active(scope, job.signal)
      show(result)
      const ranked = pendingRows(proof, result)
      const issue = ranked.find(
        (r) =>
          (r.order && result.listed.get(r.order)?.state === 'difference') ||
          r.calls.some((c) => result.positions.get(c.at)?.state === 'difference'),
      )
      if (issue) {
        choose('待核')
        type('')
        reset(Math.floor(ranked.indexOf(issue) / pageSize))
        toggle(issue)
      }
    } catch (e) {
      if (!job.signal.aborted)
        fail(
          e instanceof Error && /^(本稿超出|未能完整回读)/.test(e.message)
            ? e.message
            : '未能完成 Word 回读，请稍后重试。',
        )
    } finally {
      if (pending.current === job) cancel()
    }
  }
  useEffect(() => {
    const leave = () => {
      cancel()
      close()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      pending.current?.abort()
      pending.current = null
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [scope])

  if (supplement)
    return (
      <Supplement
        paper={paper}
        row={supplement}
        back={() => fill(undefined)}
        apply={(next) => {
          const first = supplement.calls[0]
          apply({
            next,
            at: first?.at,
            end: first ? first.at + first.raw.length : undefined,
            notice: '已补全本稿题录，可一次撤销。',
          })
        }}
      />
    )
  if (pick)
    return (
      <MatchView
        pick={pick}
        set={match}
        proof={proof}
        paper={paper}
        back={preset && resume ? resume : () => match(undefined)}
        inserting={!!preset && !!resume}
        apply={({ next, at, end, edits }) =>
          apply({ next, at, end, notice: '已关联 ' + edits.length + ' 处引文，可一次撤销。' })
        }
      />
    )
  return (
    <Dialog
      title="核对引文和参考文献"
      wide
      onClose={resume ?? close}
      footer={
        <>
          {(!!proof.calls.length || !!proof.written.length) &&
            (busy ? (
              <Button tone="outline" onClick={cancel}>
                取消检查
              </Button>
            ) : (
              <Button tone="outline" icon={FileCheck2} onClick={() => void read()}>
                {word ? '重新检查 Word' : '检查 Word 引文'}
              </Button>
            ))}
          <Button tone="primary" onClick={resume ?? close}>
            {resume ? '返回引文' : '完成'}
          </Button>
        </>
      }
    >
      <div className="lyrp" ref={list}>
        <div className="lyrp-summaryline">
          <b>{citeLabels[paper.citationStyle]}</b>
          <span>
            引文标记 {proof.calls.length} 处 · 自动书目 {proof.compiled.references.length} 条
          </span>
        </div>
        <details className="lyrp-scope">
          <summary>核对范围</summary>
          <p>
            按当前编辑稿和所选样式列出引文。待核项目可能也在已引或未引中。手写数字不用于自动认定来源。只展示已有撤稿、更正与来源记录，不联网查证。
          </p>
          <p>
            同一标识重复时，现有编排按本稿最后一条显示。匹配前请核对作者、题名和年份。书目信息相似也可能属于不同版本。
          </p>
          <p>
            「检查 Word 引文」在本机临时生成默认
            DOCX，比较自动书目的文字、顺序和能唯一核对的原句。复杂排版、图片和重复段落请人工确认。不保存文件，不请求模型。
          </p>
        </details>
        {busy && (
          <p role="status" className="lyx-muted">
            正在本机生成并回读当前文稿的 Word 文件…
          </p>
        )}
        {failure && (
          <p role="alert" className="lyx-error">
            {failure}
          </p>
        )}
        {word && <WordResult proof={proof} data={word} />}
        {!!proof.written.length && !!proof.compiled.references.length && (
          <p className="lyrp-caution">
            文末另有 {proof.written.length} 条手写书目。请在「手写」中核对是否与自动书目重复。
          </p>
        )}
        <div className="lyrp-controls">
          <div className="lyrp-tabs" role="group" aria-label="题录范围">
            {labels
              .filter((k) => k !== '手写' || groups.手写.length)
              .map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={tab === k}
                  onClick={() => {
                    reset()
                    choose(k)
                    type('')
                    toggle(groups[k][0])
                  }}
                >
                  {k} <small>{groups[k].length}</small>
                </button>
              ))}
          </div>
          {(groups[tab].length > 5 || !!query) && (
            <input
              type="search"
              aria-label="查找引文"
              placeholder="查找题名、原句或 DOI"
              value={query}
              onChange={(e) => {
                type(e.target.value)
                reset()
              }}
            />
          )}
        </div>
        {tab === '手写' && <p className="lyx-muted">以下普通文字按数字分组，同号不代表来源相同。</p>}
        {!filtered.length ? (
          <Empty
            title={
              query
                ? '没有匹配项'
                : tab === '待核'
                  ? '本次未查到待核项目'
                  : tab === '未引'
                    ? '没有未引用的本稿题录'
                    : '还没有已关联的引文'
            }
          >
            {!proof.entries.length && <p>请先从文稿「引文」中选取题录。</p>}
          </Empty>
        ) : (
          <ol className="lyrp-list">
            {filtered.slice(start, start + pageSize).map((row) => (
              <EntryView
                key={(row.manual ? 'n' : row.source ? 's' + row.index : 'm') + ':' + row.key}
                row={row}
                paper={paper}
                proof={proof}
                word={word}
                expanded={open === row}
                toggle={() => toggle(open === row ? undefined : row)}
                locate={(call) => locate(call.at, call.at + call.raw.length)}
                supplement={() => {
                  cancel()
                  fill(row)
                }}
                match={(c) => {
                  cancel()
                  match({ row, selected: new Set([c.at]) })
                }}
              />
            ))}
          </ol>
        )}
        {filtered.length > pageSize && (
          <div className="lyrp-pager">
            <Button
              icon={ChevronLeft}
              label="上一页"
              disabled={!current}
              onClick={() => reset(current - 1)}
            />
            <span>
              {start + 1}–{Math.min(filtered.length, start + pageSize)} / {filtered.length}
            </span>
            <Button
              icon={ChevronRight}
              label="下一页"
              disabled={start + pageSize >= filtered.length}
              onClick={() => reset(current + 1)}
            />
          </div>
        )}
      </div>
    </Dialog>
  )
}

export default function RefProof(props: Props) {
  const [initial, update] = useState({ paper: props.paper, title: props.title })
  const snapshot = useMemo(() => {
    try {
      return inspect(initial.paper)
    } catch (e) {
      return e instanceof Error && /(分章核对|拆分文稿)/.test(e.message)
        ? e.message
        : '无法完整核对本稿，请核对题录和正文后再试。'
    }
  }, [initial])
  const stale = initial.paper !== props.paper || initial.title !== props.title
  if (stale || typeof snapshot === 'string')
    return (
      <Dialog
        title="核对引文和参考文献"
        onClose={props.close}
        footer={
          <>
            <Button onClick={props.close}>返回编辑器</Button>
            {stale && (
              <Button tone="primary" onClick={() => update({ paper: props.paper, title: props.title })}>
                重新核对
              </Button>
            )}
          </>
        }
      >
        <p role="alert">
          {stale ? '文稿已有变化，原先的匹配选择没有写入，请重新核对。' : String(snapshot)}
        </p>
      </Dialog>
    )
  return <Desk {...props} proof={snapshot} />
}

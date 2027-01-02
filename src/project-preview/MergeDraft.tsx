import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Circle, CircleCheck } from 'lucide-react'
import { safeError } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import type { FileSnapshot } from '../code/contracts'
import { DiffView } from '../code/DiffView'
import { fileDiff } from '../code/patch'
import { sourceBytes } from '../code/files'
import { contextRange, lineCount } from '../code/timeline'
import { compareDrafts, resolveDraft, type Choice, type Conflict } from './reconcile'
import './merge.css'

export type MergeActions = {
  desktop: boolean
  apply: (text: string, line: number) => Promise<void>
  refresh: () => Promise<void>
}

type Props = MergeActions & {
  base: string
  mine: string
  saved: FileSnapshot
  back: () => void
  close: () => void
}

function ending(text: string) {
  return !text ? '此处留空' : text.endsWith('\n') ? '末尾有换行' : '末尾无换行'
}

function Original({ base, row }: { base: string; row: Conflict }) {
  const { from, to } = contextRange(base, { ...row, count: lineCount(row.original) }, 1)
  return (
    <details>
      <summary>查看原文</summary>
      <pre tabIndex={0}>
        {base.slice(from, row.from)}
        <mark>{row.original || '〔插入位置〕\n'}</mark>
        {base.slice(row.to, to)}
      </pre>
    </details>
  )
}

export default function MergeDraft({ base, mine, saved, desktop, apply, refresh, back, close }: Props) {
  const analysis = useMemo(() => {
    try {
      return { plan: compareDrafts(base, mine, saved.text) }
    } catch (e) {
      return { error: safeError(e) }
    }
  }, [base, mine, saved])
  const { plan } = analysis
  const [index, go] = useState(0)
  const [choices, choose] = useState(new Map<number, Choice>())
  const [preview, show] = useState(false)
  const [againstMine, contrast] = useState(false)
  const [busy, hold] = useState(false)
  const [error, issue] = useState('')
  const selected = choices.get(index)
  const manual = useRef(new Map<number, string>())
  const top = useRef<HTMLDivElement>(null)
  const count = plan?.conflicts.length || 0
  const editing = !preview && count > 0
  const row = editing ? plan?.conflicts[index] : undefined
  const pending = count - choices.size
  const missingBreak =
    typeof selected === 'object' &&
    selected.text &&
    !selected.text.endsWith('\n') &&
    row &&
    row.to < base.length
  const disk = desktop ? '磁盘' : '项目'
  const result = useMemo(() => {
    if (editing || !plan) return
    try {
      const { text, line } = resolveDraft(plan, choices)
      sourceBytes(text, saved)
      return { text, line }
    } catch (e) {
      return { error: safeError(e) }
    }
  }, [plan, choices, editing, saved])
  const before = againstMine ? mine : saved.text
  const patch = useMemo(() => {
    if (result?.text === undefined || before === result.text) return ''
    return fileDiff({ path: saved.path, before, text: result.text, previous: saved.version })
  }, [before, result, saved])
  useLayoutEffect(() => {
    const el = top.current
    if (el?.parentElement) el.parentElement.scrollTop = 0
    el?.focus({ preventScroll: true })
  }, [index, editing])
  const pick = (value: Choice) => {
    if (typeof value === 'object') manual.current.set(index, value.text)
    choose((prev) => new Map(prev).set(index, value))
    issue('')
  }
  function forward() {
    if (!plan) return
    if (!pending) {
      contrast(false)
      show(true)
    } else {
      const next = plan.conflicts.findIndex((_, i) => i > index && !choices.has(i))
      go(next < 0 ? plan.conflicts.findIndex((_, i) => !choices.has(i)) : next)
    }
  }
  async function submit() {
    if (busy || pending || result?.text === undefined) return
    hold(true)
    issue('')
    try {
      if (error) {
        await refresh()
        hold(false)
      } else {
        await apply(result.text, result.line)
        close()
      }
    } catch (e) {
      issue(safeError(e))
      hold(false)
    }
  }
  const problem = analysis.error || result?.error || error
  return (
    <Modal
      title={editing ? '选择要保留的内容' : '核对合并结果'}
      hint={saved.path}
      wide
      extra="lyc-modal lypf-compare lypf-merge"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => {
              if (!editing && count) {
                show(false)
                issue('')
              } else back()
            }}
          >
            <ArrowLeft size={15} />
            {!editing && count ? '重新选择' : '返回比较'}
          </button>
          {editing ? (
            <button type="button" className="btn primary" disabled={!selected} onClick={forward}>
              {pending > (selected ? 0 : 1) ? '继续选择' : '核对结果'}
              <ArrowRight size={15} />
            </button>
          ) : (
            plan && (
              <button
                className="btn primary"
                type="button"
                disabled={busy || result?.text === undefined}
                onClick={() => void submit()}
              >
                {busy ? <Spinner /> : <Check size={15} />}
                {error ? '重新比较' : '更新草稿'}
              </button>
            )
          )}
        </>
      }
    >
      <div ref={top} className="lypf-merge-top" tabIndex={-1}>
        {row ? (
          <>
            <strong aria-live="polite">
              {count > 1 && index + 1 + ' / ' + count + ' · '}
              {row.from === base.length
                ? '在文末插入'
                : '原文第 ' + row.line + ' 行' + (row.from === row.to ? '前插入' : '')}
            </strong>
            {count > 1 && (
              <span>
                <button className="text-btn" type="button" disabled={!index} onClick={() => go(index - 1)}>
                  上一处
                </button>
                <button
                  className="text-btn"
                  type="button"
                  disabled={index + 1 === count}
                  onClick={() => go(index + 1)}
                >
                  下一处
                </button>
              </span>
            )}
          </>
        ) : (
          plan && (
            <strong>
              {result?.text === saved.text ? '更新后将与已保存版一致' : '只更新草稿，保存后才写入文件'}
            </strong>
          )
        )}
      </div>
      {row ? (
        <>
          <div className="lypf-merge-options" role="group" aria-label="两边都改了这里">
            {(['mine', 'saved'] as const).map((side) => (
              <div key={side} data-picked={selected === side}>
                <button type="button" aria-pressed={selected === side} onClick={() => pick(side)}>
                  {selected === side ? <CircleCheck size={16} /> : <Circle size={16} />}
                  {side === 'mine' ? '保留我的修改' : '用' + disk + '上的内容'}
                </button>
                {row[side] && <pre tabIndex={0}>{row[side]}</pre>}
                {(!row[side] || row.mine.endsWith('\n') !== row.saved.endsWith('\n')) && (
                  <small>{ending(row[side])}</small>
                )}
              </div>
            ))}
          </div>
          <div className="lypf-merge-tools">
            <Original key={index} base={base} row={row} />
            <button
              className="text-btn"
              type="button"
              aria-pressed={typeof selected === 'object'}
              onClick={() =>
                pick({ text: manual.current.get(index) ?? row[selected === 'saved' ? 'saved' : 'mine'] })
              }
            >
              手动修改
            </button>
          </div>
          {typeof selected === 'object' && (
            <div className="lypf-merge-manual">
              <textarea
                aria-label="修改选中片段"
                autoFocus
                key={index}
                spellCheck={false}
                value={selected.text}
                onChange={(e) => pick({ text: e.target.value })}
              />
              {missingBreak ? (
                <small>
                  末尾无换行，可能与下一行相连。
                  <button
                    className="text-btn"
                    type="button"
                    onClick={() => pick({ text: selected.text + '\n' })}
                  >
                    补上换行
                  </button>
                </small>
              ) : (
                <small>{ending(selected.text)}</small>
              )}
            </div>
          )}
          <p className="footnote" role="status">
            {pending ? '还有 ' + pending + ' 处待选。' : '已选完，可核对结果。'}其他位置的改动会一起保留。
          </p>
        </>
      ) : (
        plan &&
        result?.text !== undefined && (
          <>
            <p className="footnote">
              {count ? '已按你的选择处理 ' + count + ' 处。' : '两边的修改可以一起保留。'}
              {result.text === saved.text ? '草稿将替换为已保存版，可在继续编辑前撤销。' : '可继续编辑。'}
            </p>
            <div className="lypf-merge-switch" role="group" aria-label="比较来源">
              <button type="button" aria-pressed={!againstMine} onClick={() => contrast(false)}>
                对比已保存版
              </button>
              <button type="button" aria-pressed={againstMine} onClick={() => contrast(true)}>
                对比我的草稿
              </button>
            </div>
            {patch ? (
              <div className="lyc-patch-wrap">
                <DiffView patch={patch} key={String(againstMine)} />
              </div>
            ) : (
              <p className="lypf-same">与{againstMine ? '我的草稿' : '已保存版'}文字相同。</p>
            )}
            <details className="lypf-merge-info">
              <summary>合并详情</summary>
              <p>
                我的修改 {plan.mine} 处，{disk}上的修改 {plan.saved} 处，两边相同 {plan.shared} 处，手动选择{' '}
                {count} 处。
              </p>
              <p>
                保留当前文件格式 · UTF-8{saved.bom ? ' BOM' : ''} · {saved.eol.toUpperCase()}
                。继续修改、保存或关闭标签前，可撤销这次合并。
              </p>
            </details>
          </>
        )
      )}
      {problem && (
        <p className="lyc-error" role="alert">
          {problem}
        </p>
      )}
      {error && <p className="footnote">如果文件已更新，重新比较时需按新内容重选。</p>}
    </Modal>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-react'
import type { CardFace } from '../types'
import { fieldNames, fields, limits, type Field, type Included, type Privacy } from './cards'
import { cellValue, literal } from './tables'
import type { Format } from './delivery'

export const pageSize = 6

// A preview belongs only to its original local profile.
export function useProfileExit(leave: () => void) {
  const latest = useRef(leave)
  latest.current = leave
  useEffect(() => {
    const exit = () => latest.current()
    window.addEventListener('lingyuan:scope-leave', exit)
    window.addEventListener('lingyuan:sign-out', exit)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', exit)
      window.removeEventListener('lingyuan:sign-out', exit)
    }
  }, [])
}

export function Toggle({
  value,
  onChange,
  children,
  disabled,
}: {
  value: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <label className="lycard-toggle">
      <input
        type="checkbox"
        checked={value}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span>{children}</span>
    </label>
  )
}

export function Disclosure({
  value,
  set,
  counts,
}: {
  value: Privacy
  set: (key: keyof Privacy, checked: boolean) => void
  counts: Record<keyof Privacy, number>
}) {
  if (!counts.source && !counts.quote) return null
  return (
    <section className="lycard-privacy" aria-label="来源与原句">
      <h3>
        <ShieldCheck size={17} />
        来源与原句
      </h3>
      <div className="lycard-toggles">
        {!!counts.source && (
          <Toggle value={value.source} onChange={(on) => set('source', on)}>
            带入来源 · {counts.source} 张
          </Toggle>
        )}
        {!!counts.quote && (
          <Toggle value={value.quote} onChange={(on) => set('quote', on)}>
            带入原句 · {counts.quote} 张
          </Toggle>
        )}
      </div>
      <small>默认不带入。勾选时请核对隐私与引用。</small>
    </section>
  )
}

export function Title({ value, set }: { value: string; set: (value: string) => void }) {
  return (
    <label className="lycard-title">
      <span>
        卡组标题{' '}
        <small>
          {value.length} / {limits.title}
        </small>
      </span>
      <input
        type="text"
        className="input"
        aria-label="卡组标题"
        value={value}
        onChange={(e) => set(e.currentTarget.value)}
        maxLength={limits.title}
      />
    </label>
  )
}

export function Range({
  total,
  start,
  end,
  change,
  children,
}: {
  total: number
  start: string
  end: string
  change: (start: string, end: string) => void
  children?: ReactNode
}) {
  return (
    <div className="lycard-range">
      <label>
        从第
        <input
          className="input"
          type="number"
          inputMode="numeric"
          aria-label="起始序号"
          value={start}
          min="1"
          max={total}
          onChange={(e) => change(e.currentTarget.value, end)}
        />
      </label>
      <label>
        到第
        <input
          className="input"
          type="number"
          inputMode="numeric"
          aria-label="结束序号"
          value={end}
          min="1"
          max={total}
          onChange={(e) => change(start, e.currentTarget.value)}
        />
        张
      </label>
      {children}
    </div>
  )
}

export function positions(n: number, a: string, b: string) {
  const start = Number(a),
    end = Number(b)
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b) || start < 1 || start > end || end > n)
    throw new Error('请按顺序输入 1 至 ' + n + ' 的有效序号。')
  return [start - 1, end] as const
}

export function Pager({ total, page, set }: { total: number; page: number; set: (n: number) => void }) {
  const pages = Math.ceil(total / pageSize)
  if (pages <= 1) return null
  const current = Math.min(pages, page + 1)
  return (
    <nav className="lycard-pager" aria-label="预览分页">
      <button
        type="button"
        className="icon-btn"
        aria-label="上一页"
        disabled={current <= 1}
        onClick={() => set(current - 2)}
      >
        <ChevronLeft size={18} />
      </button>
      <label>
        第{' '}
        <input
          key={current}
          aria-label="预览页码"
          type="number"
          inputMode="numeric"
          defaultValue={current}
          min={1}
          max={pages}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const value = Number(e.currentTarget.value)
            if (Number.isInteger(value) && value > 0 && value <= pages) set(value - 1)
            else e.currentTarget.value = String(current)
          }}
        />{' '}
        / {pages} 页
      </label>
      <button
        className="icon-btn"
        type="button"
        aria-label="下一页"
        disabled={current >= pages}
        onClick={() => set(current)}
      >
        <ChevronRight size={18} />
      </button>
    </nav>
  )
}

function displayValue(card: CardFace, field: Field, format?: Format) {
  if (format === 'xlsx' || format === 'tsv' || format === 'csv') {
    const value = cellValue(card, field)
    return format === 'xlsx' ? value : literal(value)
  }
  return field === 'tags' ? card.tags.join('、') : card[field]
}

function short(text: string) {
  if (text.length <= 170 && text.split(/\r\n?|\n/).length <= 3) return text
  const first = text.slice(0, 170).replace(/[\ud800-\udbff]$/u, '')
  return first
    .split(/\r\n?|\n/)
    .slice(0, 3)
    .join('\n')
}

export function Preview({ card, include, format }: { card: CardFace; include: Included; format?: Format }) {
  const [expanded, toggle] = useState(false)
  const quiz = format === 'docx'
  let clipped = false
  const content: ReactNode[] = []
  for (const field of fields) {
    if (field !== 'front' && field !== 'back' && !include[field]) continue
    const value = displayValue(card, field, format)
    if (!value) continue
    const small = short(value)
    if (small !== value) clipped = true
    const label =
      quiz && field === 'front' ? '题目' : quiz && field === 'back' ? '答案页' : fieldNames[field]
    content.push(
      <div key={field} className="lycard-line" data-field={field}>
        <small>{label}</small>
        <span>{expanded || small === value ? value : small + '…'}</span>
      </div>,
    )
  }
  return (
    <div className="lycard-preview">
      {content}
      {clipped && (
        <button
          type="button"
          className="text-btn"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          {expanded ? '收起内容' : '展开完整内容'}
        </button>
      )}
    </div>
  )
}

export function ExistingAnswers({ answers }: { answers: readonly string[] }) {
  const [limit, show] = useState(0)
  return (
    <details className="lycard-comparison" onToggle={(e) => show(e.currentTarget.open ? 3 : 0)}>
      <summary>对照当前卡组的答案 · {answers.length} 条</summary>
      {!!limit && (
        <>
          <small>仅供对照，不会带入新卡组。</small>
          {answers.slice(0, limit).map((value, i) => (
            <p key={i}>{value}</p>
          ))}
          {answers.length > limit && (
            <button type="button" className="text-btn" onClick={() => show(limit + 3)}>
              继续显示
            </button>
          )}
        </>
      )}
    </details>
  )
}

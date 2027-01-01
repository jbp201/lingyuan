import { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Quote } from 'lucide-react'
import { useStoreStatus } from '../../core/app'
import { copyText } from '../../core/clipboard'
import { ReadButton } from '../../text-reader'
import { boundary, cropBoundary, maxRanges, maxSpan, positions, type Range } from './positions'
import './results.css'

export type ResultsProps = { name: string; text: string; ranges: Range[] }

const receiptLimit = 42 * maxRanges
function excerpt(text: string, range: Range, map: ReturnType<typeof positions>) {
  const { from, to } = range
  const start = map.point(from)
  if (start.line !== range.line || start.column !== range.column) return
  const initial = { from: start.reader, to: map.point(to).reader }
  const marker = map.pageAt(from)
  const page = marker.page && to <= marker.to ? '第 ' + marker.page + ' 页标记 · ' : ''
  // Keep the complete disclosed range selected in TextReader. A short
  // quote is a consecutive, visible slice with its own precise location.
  const body = text.slice(from, to)
  let a = from + body.length - body.trimStart().length
  const end = from + body.trimEnd().length
  const hit =
    range.hit !== undefined && range.hit >= a && range.hit < end && boundary(text, range.hit)
      ? range.hit
      : undefined
  const point = hit === undefined ? undefined : map.point(hit)
  if (a >= end) {
    return { initial, page, label: 'L' + start.line + ':' + start.column, quote: '', short: false }
  }
  const beginning = a
  let b = end
  if (hit !== undefined && hit > a + 240) a = Math.max(a, cropBoundary(text)(hit - 100))
  if (b - a > 560) {
    const crop = cropBoundary(text)
    b = crop(a + 310)
    const part = text.slice(a, b)
    const stop = Math.max(...['。', '！', '？', '\n'].map((mark) => part.lastIndexOf(mark)))
    if (stop >= 150) b = crop(a + stop + 1)
    b = a + text.slice(a, b).trimEnd().length
  }

  const first = map.point(a),
    last = map.point(Math.max(a, b - 1))
  const label =
    'L' +
    first.line +
    ':' +
    first.column +
    (first.line === last.line
      ? first.column === last.column
        ? ''
        : '–' + last.column
      : '–L' + last.line + ':' + last.column)
  return { initial, page, label, quote: text.slice(a, b), short: b < end || a !== beginning, point }
}

type Excerpt = NonNullable<ReturnType<typeof excerpt>>
function Passage({ name, text, value }: { name: string; text: string; value: Excerpt }) {
  const [status, set] = useState<'done' | 'error'>()
  const [owner] = useState(useStoreStatus.getState)
  const { initial, page, label, quote, short } = value
  const location = page + label
  async function copy() {
    if (!owner.ready || useStoreStatus.getState() !== owner || !quote) return
    try {
      await copyText('【' + name + ' · 副本 ' + location + '】\n' + quote)
      set('done')
    } catch {
      set('error')
    }
  }
  return (
    <>
      <div className="ly-seg-where">
        {value.point && (
          <strong>
            本机命中第 {value.point.line} 行第 {value.point.column} 列 ·{' '}
          </strong>
        )}
        {location}
        {short ? ' · 节选' : ''}
      </div>
      <div className="ly-seg-lines" dir="auto" tabIndex={0}>
        {quote || '此处没有可复制的短引文。'}
      </div>
      <div className="ly-seg-tools">
        <ReadButton
          name={name}
          text={text}
          origin="材料副本"
          initial={initial}
          note="高亮为本次定位的完整片段。行列按所选文字副本计算。"
        />
        {quote && (
          <button
            type="button"
            className="text-btn"
            title="复制上方引文、材料名和副本行列"
            onClick={() => void copy()}
          >
            {status === 'done' ? <Check size={15} /> : <Copy size={15} />}
            <span aria-live="polite">{status === 'done' ? '已复制' : '复制引文'}</span>
          </button>
        )}
      </div>
      {status === 'error' && <small role="alert">没有复制成功，请手动选择引文。</small>}
    </>
  )
}

function invalid(text: string, r: Range) {
  return (
    !r ||
    !boundary(text, r.from) ||
    !boundary(text, r.to) ||
    r.to <= r.from ||
    r.to - r.from > maxSpan ||
    !Number.isSafeInteger(r.line) ||
    !Number.isSafeInteger(r.column) ||
    r.line < 1 ||
    r.column < 1
  )
}

function Stale() {
  return <small role="status">片段位置与当前材料副本不符，请重新定位。</small>
}

function Panel({ name, text, ranges }: ResultsProps) {
  const [selected, pick] = useState<Range>()
  const map = useMemo(() => positions(text), [text])
  const active = Math.max(
    0,
    ranges.findIndex((r) => r.from === selected?.from && r.to === selected?.to),
  )
  const item = ranges[active]
  const shown = useMemo(() => excerpt(text, item, map), [text, item, map])
  const label = name.replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ').trim() || '所选材料'

  const counter = (
    <span aria-live="polite">
      {active + 1} / {ranges.length}
    </span>
  )
  return (
    <section className="ly-seg" aria-label="核对材料片段">
      <div className="ly-seg-head">
        <Quote size={15} aria-hidden="true" />
        <strong dir="auto" title={label}>
          {label}
        </strong>
        {ranges.length > 1 && (
          <div role="group" aria-label="切换材料片段">
            <button
              type="button"
              aria-label="上一段"
              disabled={active === 0}
              onClick={() => pick(ranges[active - 1])}
            >
              <ChevronLeft size={17} />
            </button>
            {ranges.length > maxRanges ? (
              <label className="ly-seg-index">
                {counter}
                <ChevronDown size={13} aria-hidden="true" />
                <select
                  aria-label="跳到材料片段"
                  value={active}
                  onChange={(e) => pick(ranges[Number(e.target.value)])}
                >
                  {ranges.map((r, i) => (
                    <option key={i} value={i}>
                      第 {i + 1} 段 · L{r.line}:{r.column}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              counter
            )}
            <button
              type="button"
              aria-label="下一段"
              disabled={active === ranges.length - 1}
              onClick={() => pick(ranges[active + 1])}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
      {shown ? (
        <Passage key={item.from + '-' + item.to} name={label} text={text} value={shown} />
      ) : (
        <Stale />
      )}
    </section>
  )
}

/** One disclosure may have up to eight ranges. The caller can combine
 * receipts from the same verified snapshot in their original turn order. */
export default function Results({ name, text, ranges }: ResultsProps) {
  const [owner] = useState(useStoreStatus.getState)
  const live = useStoreStatus((s) => s === owner && s.ready)
  const key = useMemo(() => crypto.randomUUID(), [name, text])
  if (!live || !ranges?.length) return null
  if (
    !Array.isArray(ranges) ||
    ranges.length > receiptLimit ||
    typeof text !== 'string' ||
    typeof name !== 'string' ||
    [...ranges].some((r) => invalid(text, r))
  )
    return <Stale />
  return <Panel key={key} name={name} text={text} ranges={ranges} />
}

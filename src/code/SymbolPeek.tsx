import { useLayoutEffect, useRef } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { SymbolSpot } from './compiler/protocol'

type Props = {
  text: string
  row: SymbolSpot
  choose?: (row: SymbolSpot) => void
}

// The displayed line is always taken from the analyzed text. A bounded slice
// also keeps a single minified line from flooding the DOM on a phone.
function excerpt(text: string, row: SymbolSpot) {
  let start = Math.max(0, row.start - row.column + 1)
  let number = row.line
  for (let i = 0; i < 4 && start > 0; i++) {
    start = start > 1 ? text.lastIndexOf('\n', start - 2) + 1 : 0
    number--
  }
  const lines = []
  while (number <= row.line + 8 && start <= text.length) {
    const newline = text.indexOf('\n', start)
    const end = newline < 0 ? text.length : newline
    const selected = number === row.line
    const from = selected ? Math.max(start, row.start - 64) : start
    const to = Math.min(end, from + Math.max(210, selected ? Math.min(256, row.length) + 110 : 0))
    const value = (from > start ? '…' : '') + text.slice(from, to) + (end > to ? '…' : '')
    const offset = selected ? row.start - from + Number(from > start) : 0
    lines.push({ number, selected, value, offset })
    if (newline < 0) break
    start = end + 1
    number++
  }
  return lines
}

export function SymbolPeek({ row, text, choose }: Props) {
  const current = useRef<HTMLSpanElement>(null)
  const source = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = source.current
    if (panel && current.current)
      panel.scrollTop = Math.max(0, current.current.offsetTop - panel.clientHeight * 0.36)
  }, [row])
  return (
    <section className="lyc-sym-peek" aria-label="附近代码">
      <header>
        <strong title={row.path}>{row.path}</strong>
        <small>
          {row.line}:{row.column}
        </small>
        {choose && (
          <button type="button" className="text-btn" onClick={() => choose(row)}>
            定位 <ArrowUpRight size={14} />
          </button>
        )}
      </header>
      <div dir="ltr" ref={source}>
        {excerpt(text, row).map(({ number, selected, value, offset }) => (
          <span key={number} ref={selected ? current : undefined} data-selected={selected}>
            <small aria-hidden>{number}</small>
            <code>
              {selected ? (
                <>
                  {value.slice(0, offset)}
                  <mark>{value.slice(offset, offset + row.length)}</mark>
                  {value.slice(offset + row.length)}
                </>
              ) : (
                value
              )}
            </code>
          </span>
        ))}
      </div>
    </section>
  )
}

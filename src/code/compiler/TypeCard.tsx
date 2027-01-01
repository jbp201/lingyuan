import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { TypeHint } from './protocol'

const shorten = (text: string, size: number) =>
  text.length > size
    ? text
        .slice(0, size - 1)
        .replace(/[\uD800-\uDBFF]$/u, '')
        .trimEnd() + '…'
    : text

/** Display as plain text, including JSDoc links or markup. */
export function TypeCard({ hint }: { hint: TypeHint }) {
  const [open, expand] = useState(false)
  const { signature, documentation, tags = [], limited } = hint
  const head = shorten(signature.replace(/\s+/g, ' '), 164)
  const body = documentation && shorten(documentation.replace(/\s+/g, ' '), 134)
  const more = head !== signature || body !== documentation || tags.length > 0
  return (
    <section className="lyc-type-card" aria-label="类型与文档">
      <div className="lyc-type-content">
        <code dir="ltr">{open ? signature : head}</code>
        {body && <p>{open ? documentation : body}</p>}
        {open &&
          tags.map((tag, index) => (
            <p key={index} className="lyc-type-tag">
              {tag}
            </p>
          ))}
        {limited && <small>较长或不适合展示的部分已省略。</small>}
      </div>
      {more && (
        <button type="button" aria-expanded={open} onClick={() => expand(!open)}>
          {open ? '收起' : '展开类型与说明'}
          <ChevronDown size={14} />
        </button>
      )}
    </section>
  )
}

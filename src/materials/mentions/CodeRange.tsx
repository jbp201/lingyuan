import { useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import type { QuoteRange } from '../../ui/MaterialPreview'
import { IconButton } from '../../ui/primitives'
import type { ProjectQuote } from './project'

const number = (text: string) =>
  /^\d+$/.test(text.normalize('NFKC').trim()) ? Number(text.normalize('NFKC').trim()) : NaN

export function CodeRange({ source, control }: { source: ProjectQuote; control: QuoteRange }) {
  const [applied, save] = useState(source.first)
  const [from, start] = useState(String(applied.from))
  const [to, end] = useState(String(applied.to))
  const [problem, fail] = useState('')
  const altered = from !== String(applied.from) || to !== String(applied.to)
  const locked = control.busy
  const reset = (a: string, b: string) => {
    start(a)
    end(b)
    fail('')
    control.pending(a !== String(applied.from) || b !== String(applied.to))
  }
  function apply(a = number(from), b = number(to)) {
    if (!source.portion || locked) return
    try {
      const file = source.portion(a, b)
      control.replace(file)
      save({ from: a, to: b })
      start(String(a))
      end(String(b))
      fail('')
    } catch (e) {
      fail(e instanceof Error ? e.message : '请检查所选范围。')
    }
  }
  const step = Math.min(120, applied.to - applied.from + 1)
  const previous = applied.from > 1
  const next = applied.to < source.lines
  return (
    <section className="ly-at-code-range" aria-label="项目文件范围">
      <div className="ly-at-code-heading">
        <span title={source.path} dir="ltr">
          {source.path}
        </span>
        {source.lines > 0 && <small>{source.lines.toLocaleString('zh-CN')} 行</small>}
      </div>
      {source.portion && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
        >
          <label>
            从
            <input
              aria-label="起始行"
              inputMode="numeric"
              maxLength={8}
              value={from}
              disabled={locked}
              onChange={(e) => reset(e.currentTarget.value, to)}
            />
          </label>
          <label>
            至
            <input
              aria-label="结束行"
              inputMode="numeric"
              maxLength={8}
              value={to}
              disabled={locked}
              onChange={(e) => reset(from, e.currentTarget.value)}
            />
            行
          </label>
          <button type="submit" className="btn sm" disabled={locked || !altered}>
            {control.changed ? '替换并预览' : '更新预览'}
          </button>
          {altered ? (
            <IconButton
              label="取消范围调整"
              icon={RefreshCw}
              size={14}
              disabled={locked}
              onClick={() => reset(String(applied.from), String(applied.to))}
            />
          ) : !control.changed && (previous || next) ? (
            <div>
              <IconButton
                label="上一段"
                icon={ChevronLeft}
                size={15}
                disabled={locked || !previous}
                onClick={() => apply(Math.max(1, applied.from - step), applied.from - 1)}
              />
              <IconButton
                label="下一段"
                icon={ChevronRight}
                size={15}
                disabled={locked || !next}
                onClick={() => apply(applied.to + 1, Math.min(source.lines, applied.to + step))}
              />
            </div>
          ) : null}
        </form>
      )}
      {problem ? (
        <p role="alert">{problem}</p>
      ) : altered ? (
        <p role="status">
          {control.changed ? '更新范围会替换对副本的编辑。' : '请先更新预览，再引用这几行。'}
        </p>
      ) : (
        source.note && (!source.limited || control.file === source.file) && <p>{source.note}</p>
      )}
    </section>
  )
}

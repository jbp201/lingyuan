import { useState } from 'react'
import { LocateFixed, Quote as QuoteIcon, X } from 'lucide-react'
import { Button, Dialog } from '../../shared'
import { around, type Quote, type Resolution } from './target'
import './proof.css'

interface Props {
  result: Resolution
  current?: Quote
  page: number
  body: string
  blocked: boolean
  selected: boolean
  fallback: boolean
  mode: 'page' | 'text' | 'notes'
  layer: Quote['layer']
  choose: (q: Quote) => void
  go: () => void
  quote: () => void
  clear: () => void
}

export function ProofBar({
  result,
  current,
  page,
  body,
  blocked,
  selected,
  fallback,
  mode,
  layer,
  choose,
  go,
  quote,
  clear,
}: Props) {
  const [view, show] = useState<Resolution>()
  const [visible, limit] = useState(12)
  const close = () => {
    show(undefined)
    limit(12)
  }
  if (!current && result.state === 'idle') return null
  const opened = result === view
  const ocr = current?.layer === 'ocr'
  const mismatch = !!current && mode !== 'page' && layer !== current.layer
  const alternate = mismatch || (!!current && (ocr || fallback) && mode === 'page')
  return (
    <>
      <div className="lypq-bar">
        {current ? (
          <>
            <button
              type="button"
              className="lypq-locate"
              onMouseDown={(e) => e.preventDefault()}
              onClick={go}
              title={alternate ? '切到文字核对' : '回到原句'}
              aria-label={alternate ? '切到文字核对' : '回到原句'}
            >
              <LocateFixed size={16} aria-hidden />
              <span>
                {alternate
                  ? ocr
                    ? 'OCR · 看文字'
                    : mismatch
                      ? '回原始文字层'
                      : '看文字核对'
                  : selected
                    ? '已选 ' + current.text.length + ' 字符'
                    : ocr
                      ? 'OCR · 第 ' + page + ' 页'
                      : result.state === 'located' && result.exact
                        ? '回到原句 · 第 ' + page + ' 页'
                        : '本页唯一匹配'}
              </span>
            </button>
            {!blocked && (
              <Button
                tone="primary"
                icon={QuoteIcon}
                disabled={alternate}
                onMouseDown={(e) => e.preventDefault()}
                onClick={quote}
              >
                引用
              </Button>
            )}
            {blocked && <small>原件限制复制</small>}
          </>
        ) : blocked ? (
          <span>原件限制复制。</span>
        ) : result.state === 'multiple' ? (
          <>
            <span role="status">同页有 {result.choices.length} 处相同文字</span>
            <Button tone="outline" onClick={() => show(result)}>
              选择位置
            </Button>
          </>
        ) : result.state === 'warning' ? (
          <>
            <span className="lypq-caution" role="status">
              {result.reason}
            </span>
            {result.stored && !blocked && (
              <Button tone="outline" onClick={() => show(result)}>
                看摘录
              </Button>
            )}
          </>
        ) : (
          <span role="status">正在核对原句…</span>
        )}
        <Button icon={X} label="关闭定位" onClick={clear} />
      </div>
      {opened && result.state === 'warning' && (
        <Dialog title="历史摘录" onClose={close}>
          <div className="lyx-stack">
            <p className="lypq-caution">{result.reason}</p>
            <p className="lypq-past">{result.stored}</p>
            <p className="lyx-muted">请在当前原件中重新选取。历史摘录不会直接带入草稿。</p>
          </div>
        </Dialog>
      )}
      {opened && result.state === 'multiple' && (
        <Dialog title={'核对位置 · 第 ' + page + ' 页'} onClose={close}>
          <div className="lypq-options">
            <p className="lyx-muted">请选择与摘录相符的上下文。</p>
            {result.choices.slice(0, visible).map((item, index) => (
              <button
                key={item.at}
                type="button"
                onClick={() => {
                  close()
                  choose(item)
                }}
              >
                <strong>
                  第 {index + 1} 处 · {item.layer === 'ocr' ? 'OCR 识别文字' : '原始文字层'}
                </strong>
                {around(body, item).left}{' '}
                <mark>
                  {item.text.length > 104 ? item.text.slice(0, 50) + '…' + item.text.slice(-50) : item.text}
                </mark>{' '}
                {around(body, item).right}
              </button>
            ))}
            {visible < result.choices.length && (
              <Button tone="outline" onClick={() => limit((n) => n + 12)}>
                查看更多位置
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}

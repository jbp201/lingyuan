import { useEffect, useRef, useState } from 'react'
import { Columns2, Copy, Highlighter, MessageSquarePlus, TextSelect } from 'lucide-react'
import { Button, Dialog, useCopy, useStudio } from '../../shared'
import { errorText } from '../../model'
import { quoteText, sendToDraft } from './draft'
import { around, fromTextArea, type Quote, type Route } from './target'

type Props = {
  id: string
  title: string
  quote: Quote
  body: string
  back?: Route
  close: () => void
  mark: (value: Quote) => void
  read: (value: Quote) => void
}

export default function QuoteDialog({ id, title, quote, body, back, close, mark, read }: Props) {
  const { scope: owner, askChat } = useStudio()
  const copy = useCopy()
  const [picked, change] = useState(quote)
  const [question, ask] = useState('')
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const operation = useRef<AbortController | null>(null)
  const output = quoteText(title, picked, question)
  const context = around(body, picked)
  const problem = !body.startsWith(picked.text, picked.at)
    ? '当前文字已变化，请关闭后重新划选。'
    : picked.text.length > 6000
      ? '选区超过 6,000 字符，请缩短。'
      : ''
  const disabled = !!problem || busy
  useEffect(() => {
    const stop = () => operation.current?.abort()
    window.addEventListener('lingyuan:scope-leave', stop)
    window.addEventListener('lingyuan:sign-out', stop)
    return () => {
      stop()
      window.removeEventListener('lingyuan:scope-leave', stop)
      window.removeEventListener('lingyuan:sign-out', stop)
    }
  }, [])
  function trim() {
    const node = box.current
    if (!node) return
    const q = fromTextArea(picked, node.selectionStart, node.selectionEnd)
    if (!q) {
      report('请在原句中选中要保留的一段。')
      return
    }
    change(q)
    report('')
  }
  async function toDraft() {
    if (disabled || operation.current) return
    const job = new AbortController()
    operation.current = job
    wait(true)
    report('')
    try {
      await sendToDraft(owner, id, picked, output, job.signal, back, askChat)
      if (!job.signal.aborted) close()
    } catch (e) {
      if (!job.signal.aborted) report(errorText(e))
    } finally {
      if (operation.current === job) operation.current = null
      if (!job.signal.aborted) wait(false)
    }
  }
  return (
    <Dialog
      title={'引用 · PDF 第 ' + quote.page + ' 页'}
      onClose={close}
      footer={
        <>
          <Button disabled={disabled} icon={Copy} onClick={() => void copy(quoteText(title, picked))}>
            复制引文
          </Button>
          {(back || askChat) && (
            <Button
              tone="primary"
              icon={MessageSquarePlus}
              disabled={disabled}
              onClick={() => void toDraft()}
            >
              {busy ? '正在核对…' : back ? '加入原对话草稿' : '新建对话草稿'}
            </Button>
          )}
        </>
      }
    >
      <div className="lyx-stack lypq-quote">
        <strong>{title}</strong>
        <p className={picked.layer === 'ocr' ? 'lypq-caution' : 'lyx-muted'}>
          {picked.layer === 'ocr'
            ? 'OCR 识别文字，可能有误，请与原页核对。'
            : '原始文字层 · 请结合上下文核对。'}
          {(back || askChat) && '仅写入草稿，不自动发送。'}
        </p>
        <div className="lypq-context">
          <span>{context.left}</span>
          <textarea
            ref={box}
            aria-label="待引用的原句"
            value={picked.text}
            readOnly
            rows={Math.min(7, Math.max(2, Math.ceil(picked.text.length / 28)))}
          />
          <span>{context.right}</span>
        </div>
        <div className="lypq-row">
          <Button
            icon={TextSelect}
            tone="outline"
            disabled={busy}
            onMouseDown={(e) => e.preventDefault()}
            onClick={trim}
          >
            仅取选区
          </Button>
          {picked !== quote && (
            <Button
              disabled={busy}
              onClick={() => {
                change(quote)
                report('')
              }}
            >
              还原
            </Button>
          )}
          <small>已取 {picked.text.length} 字符</small>
        </div>
        <div className="lypq-row">
          <Button icon={Highlighter} tone="soft" disabled={disabled} onClick={() => mark(picked)}>
            存为摘录
          </Button>
          <Button icon={Columns2} tone="soft" disabled={disabled} onClick={() => read(picked)}>
            带去研读
          </Button>
        </div>
        {(back || askChat) && (
          <>
            <label className="lyx-field">
              对话问题（可选）
              <textarea
                rows={2}
                value={question}
                onChange={(e) => ask(e.target.value)}
                maxLength={3000}
                disabled={busy}
                placeholder="与原句分开填写"
              />
            </label>
            <details>
              <summary>查看将加入草稿的文字</summary>
              <pre>{output}</pre>
            </details>
            <p className="lyx-muted">
              {back ? '追加到原对话末尾，保留原草稿和附件。' : '打开新的对话草稿。'}
              只带入标题、页码、所选文字和问题，不附 PDF。发送后按对话设置处理。
            </p>
          </>
        )}
        {(problem || error) && (
          <p className="lyx-error" role="alert">
            {problem || error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

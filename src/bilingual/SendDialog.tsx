import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Send } from 'lucide-react'
import { asRanges } from '../scan/ranges'
import { IconButton, Modal } from '../ui/primitives'
import type { BilingualProps } from './contract'
import { label, type Reading, type Term } from './model'
import { planFor, type Batch, type Plan } from './translation'
import { modelKey } from './useTranslation'

function batchName(batch: Batch, index: number) {
  return `第 ${index + 1} 批 · 第 ${asRanges(batch.records.map((r) => r.index + 1))} 段`
}

function BatchPreview({ batches }: { batches: Batch[] }) {
  const [selected, select] = useState(0)
  const current = Math.min(selected, batches.length - 1)
  return (
    <div className="lybi-batches">
      <strong>逐批查看发送内容</strong>
      {batches.length <= 6 ? (
        batches.map((batch, i) => (
          <details key={i}>
            <summary>{batchName(batch, i)}</summary>
            <pre>{batch.prompt}</pre>
          </details>
        ))
      ) : (
        <>
          <div className="lybi-inline">
            <IconButton
              icon={ChevronLeft}
              label="查看上一批"
              disabled={!current}
              onClick={() => select(current - 1)}
            />
            <select
              className="input"
              aria-label="查看指定批次"
              value={current}
              onChange={(e) => select(Number(e.target.value))}
            >
              {batches.map((batch, i) => (
                <option key={i} value={i}>
                  {batchName(batch, i)}
                </option>
              ))}
            </select>
            <IconButton
              icon={ChevronRight}
              label="查看下一批"
              disabled={current === batches.length - 1}
              onClick={() => select(current + 1)}
            />
          </div>
          <pre key={current}>{batches[current].prompt}</pre>
        </>
      )}
    </div>
  )
}

export function SendDialog({
  book,
  checked,
  props,
  terms,
  submit,
  close,
  retry,
}: {
  book: Reading
  checked: Set<number>
  props: BilingualProps
  terms: Term[]
  submit: (plan: Plan, key: string) => void
  close: () => void
  retry: boolean
}) {
  const [useTerms, include] = useState(false)
  const [redo, replace] = useState(retry)
  const [approved] = useState(() => modelKey(props))
  const changed = modelKey(props) !== approved
  const plan = useMemo(
    () => planFor(book, checked, terms, useTerms, redo),
    [book, checked, terms, useTerms, redo],
  )
  const count = plan.batches.length
  return (
    <Modal
      title={retry ? '核对重试内容' : '核对翻译内容'}
      extra="lybi-modal lybi-send"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          {approved ? (
            <button
              className="btn primary"
              disabled={changed || !count || !!plan.problem}
              onClick={() => submit(plan, approved)}
            >
              <Send size={15} />
              {count ? `确认发送 ${count} 批` : '暂无可发送段落'}
            </button>
          ) : (
            props.chooseModel && (
              <button
                className="btn primary"
                onClick={() => {
                  close()
                  props.chooseModel?.()
                }}
              >
                选择模型
                <ChevronRight size={15} />
              </button>
            )
          )}
        </>
      }
    >
      <div className="stack">
        <div className="lybi-excerpt">
          <strong>{props.model?.name || '尚未选择模型'}</strong>
          <p>
            {label(book.direction)} · {plan.count} 段 · 原文 {plan.characters} 字符
          </p>
          {count > 0 && (
            <p className={count > 6 ? 'lybi-caution' : undefined}>
              预计调用模型 {count} 次，逐批发送。模型服务可能联网并按用量计费。
            </p>
          )}
        </div>
        {changed && (
          <p role="alert" className="lybi-error">
            模型已切换，请关闭后重新预览。
          </p>
        )}
        {!approved && (
          <p className="lybi-caution">请先选择可用模型，再回来重新确认。手动阅读和校改不需要模型。</p>
        )}
        {!!plan.fixed && <p className="lybi-hint">跳过 {plan.fixed} 段仅含公式、引文或非文字的内容。</p>}
        {!!plan.candidates && <p className="lybi-hint">跳过 {plan.candidates} 段尚未处理的候选译文。</p>}
        {!!plan.translated && (
          <label className="lybi-check">
            <input type="checkbox" checked={redo} onChange={(e) => replace(e.target.checked)} />
            将已有译文的 {plan.translated} 段原文也送译，只生成候选
          </label>
        )}
        {(!!plan.matched.length || useTerms) && (
          <div>
            <label className="lybi-check">
              <input type="checkbox" checked={useTerms} onChange={(e) => include(e.target.checked)} />
              附带命中的 {plan.matched.length} 条中英术语
            </label>
            {useTerms && (
              <p className="lybi-term-preview">
                {plan.matched.map((t) => t.en + ' → ' + t.zh).join(' · ')}
              </p>
            )}
          </div>
        )}
        {plan.problem && (
          <p role="alert" className="lybi-error">
            {plan.problem}
          </p>
        )}
        {!!plan.protectedCount && (
          <p className="lybi-hint">
            已用占位符保护 {plan.protectedCount} 处公式、引文等内容，收到译文后在本机还原。
          </p>
        )}
        <p className="lybi-hint">
          本工具不附加文件、标题、未勾段落、已有译文或个人笔记。工作台还会应用你的自定义指令。请核对内容，避免发送未获授权或敏感资料。
        </p>
        <p className="lybi-hint">
          离开精读、进入后台或主动停止后，不再发起后续批次。已发送的请求可能计费。
        </p>
        {!!count && <BatchPreview key={String(useTerms) + String(redo)} batches={plan.batches} />}
      </div>
    </Modal>
  )
}

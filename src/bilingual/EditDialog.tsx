import { useState } from 'react'
import { ArrowUpRight, Check, Pencil, RotateCcw } from 'lucide-react'
import { safeError } from '../core/app'
import { Modal } from '../ui/primitives'
import type { BilingualProps } from './contract'
import type { Library } from './library'
import {
  locationOf,
  maxTarget,
  sourceLabel,
  sourceOf,
  targetLabel,
  type Passage,
  type Reading,
} from './model'
import { correctSource, marksDiffer } from './passages'
import { missingTerms, numbersDiffer, type Matcher } from './terms'
import { Marked } from './ReadingText'

export function EditDialog({
  library,
  book,
  index,
  match,
  openStudio,
  close,
}: {
  library: Library
  book: Reading
  index: number
  match: Matcher
  openStudio: BilingualProps['openStudio']
  close: () => void
}) {
  const initial = book.rows[index]
  const [row, setRow] = useState(initial)
  const [source, changeSource] = useState(sourceOf(initial))
  const [editing, toggle] = useState(false)
  const [discard, confirm] = useState(false)
  const [problem, issue] = useState('')
  const different = source.trim() !== sourceOf(initial)
  const dirty = row !== initial || different
  const missing = row.target.trim() ? missingTerms(source, row.target, match, book.direction) : []
  function edit(changes: Partial<Passage>) {
    setRow((r) => ({ ...r, ...changes }))
  }
  function setTarget(target: string) {
    edit({ target, reviewed: false, failure: undefined, example: false })
  }
  function save() {
    if (!source.trim()) return
    const next = correctSource(row, source)
    library.edit(index, {
      ...next,
      target: next.target.trim(),
      note: next.note?.trim() || undefined,
      reviewed: next.reviewed && !!next.target.trim(),
    })
    close()
  }
  async function original() {
    if (dirty || !book.itemId) return
    try {
      await library.flush()
      if (library.live)
        openStudio({
          itemId: book.itemId,
          kind: initial.page ? 'pdf' : 'document',
          locator: initial.page
            ? { page: initial.page }
            : { offset: initial.offset, length: initial.length },
        })
    } catch (e) {
      issue(safeError(e))
    }
  }
  function requestClose() {
    if (discard) confirm(false)
    else if (dirty) confirm(true)
    else close()
  }
  return (
    <Modal
      title={`校改第 ${index + 1} 段`}
      extra="lybi-modal lybi-edit"
      close={requestClose}
      foot={
        discard ? (
          <>
            <p className="lybi-caution">尚有未保存的修改，确定放弃吗？</p>
            <button className="btn" onClick={() => confirm(false)}>
              继续编辑
            </button>
            <button className="btn negative" onClick={close}>
              放弃修改
            </button>
          </>
        ) : (
          <>
            {problem && (
              <p className="lybi-error" role="alert">
                {problem}
              </p>
            )}
            <button className="btn" onClick={requestClose}>
              取消
            </button>
            <button className="btn primary" disabled={!source.trim()} onClick={save}>
              <Check size={16} />
              保存校改
            </button>
          </>
        )
      }
    >
      <div
        className="stack"
        inert={discard}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            save()
          }
        }}
      >
        <div className="lybi-inline">
          <strong>
            {sourceLabel(book.direction)} · {locationOf(initial)}
          </strong>
          <button className="text-btn" onClick={() => toggle(!editing)}>
            <Pencil size={14} />
            {editing ? '收起' : '校正原文'}
          </button>
        </div>
        {editing ? (
          <>
            <textarea
              className="input"
              spellCheck={false}
              aria-label="校正原文"
              rows={5}
              maxLength={9000}
              value={source}
              onChange={(e) => changeSource(e.target.value)}
            />
            <div className="lybi-inline">
              <span className="lybi-hint">校正仅影响精读副本和之后的翻译。</span>
              <button className="text-btn" onClick={() => changeSource(initial.original)}>
                恢复原文
              </button>
            </div>
          </>
        ) : (
          <p className="lybi-text lybi-original">
            <Marked value={source} match={match} direction={book.direction} />
          </p>
        )}
        {different && (
          <p className="lybi-caution">原文已更改。保存后会保留当前译文，清除候选并取消校对标记。</p>
        )}
        {initial.ocr && <p className="lybi-caution">本段来自已保存的识别文字，请核对数字、标点与公式。</p>}
        {book.itemId && !dirty && (
          <div>
            <button className="text-btn" onClick={() => void original()}>
              定位科研办公原件
              <ArrowUpRight size={15} />
            </button>
          </div>
        )}
        <label className="field">
          <span>{targetLabel(book.direction)}</span>
          <textarea
            aria-label="编辑译文"
            rows={6}
            maxLength={maxTarget}
            value={row.target}
            placeholder={row.keep ? '留空时按原文保留' : '在这里填写或修改译文'}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        {row.draft && row.draft !== row.target && (
          <div>
            <button className="text-btn" onClick={() => setTarget(row.draft!)}>
              <RotateCcw size={14} />
              恢复模型初译
            </button>
          </div>
        )}
        {!!row.target.trim() && numbersDiffer(source, row.target) && (
          <p className="lybi-caution">原文与译文中的数字有差异，请核对。</p>
        )}
        {!!row.target.trim() && marksDiffer(source, row.target) && (
          <p className="lybi-caution">原文中的公式、引文等内容有变化，请核对是否完整。</p>
        )}
        {row.failure && (
          <div className="lybi-inline">
            <span className="lybi-caution">{row.failure}</span>
            <button className="text-btn" onClick={() => edit({ failure: undefined })}>
              清除失败标记
            </button>
          </div>
        )}
        {!!missing.length && (
          <p className="lybi-caution">译文未见术语表中的用词，请核对「{missing.join('」「')}」。</p>
        )}
        {row.candidate && !different && (
          <div className="lybi-excerpt">
            <strong>候选译文</strong>
            <p className="lybi-text">{row.candidate}</p>
            <div className="lybi-inline">
              <button className="text-btn" onClick={() => edit({ candidate: undefined })}>
                保留当前译文
              </button>
              <button
                className="btn sm"
                onClick={() =>
                  edit({
                    draft: row.candidate,
                    target: row.candidate!,
                    candidate: undefined,
                    failure: undefined,
                    reviewed: false,
                    example: false,
                  })
                }
              >
                采纳候选
              </button>
            </div>
          </div>
        )}
        <label className="field">
          <span>个人笔记</span>
          <textarea
            aria-label="个人笔记"
            rows={2}
            maxLength={2500}
            value={row.note ?? ''}
            placeholder="只在本机保存，不随翻译发送"
            onChange={(e) => edit({ note: e.target.value })}
          />
        </label>
        <label className="lybi-check">
          <input
            type="checkbox"
            checked={!!row.reviewed && !different}
            disabled={!row.target.trim() || different}
            onChange={(e) => edit({ reviewed: e.target.checked })}
          />
          已核对译文
        </label>
      </div>
    </Modal>
  )
}

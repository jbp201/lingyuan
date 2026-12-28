import { useState } from 'react'
import { Download, LibraryBig } from 'lucide-react'
import { safeError } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import type { BilingualProps } from './contract'
import { output, type Format } from './delivery'
import type { Library } from './library'
import { pending, type Reading } from './model'

export function ExportDialog({
  book,
  library,
  checked,
  props,
  close,
}: {
  book: Reading
  library: Library
  checked: Set<number>
  props: BilingualProps
  close: () => void
}) {
  const [format, change] = useState<Format>('document')
  const [only, limit] = useState(false)
  const [notes, include] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, issue] = useState('')
  const indices = book.rows.flatMap((_, i) => (only && !checked.has(i) ? [] : [i]))
  const incomplete = indices.filter((i) => pending(book.rows[i])).length
  const sheet = format === 'sheet'
  async function deliver(office: boolean) {
    if (busy || !library.live || !indices.length) return
    setBusy(true)
    issue('')
    try {
      const result = output(book, indices, format, notes)
      if (office) {
        await library.flush()
        if (!library.live) return
        if (result.kind === 'document')
          props.openStudio({ kind: 'document', title: result.title, text: result.text })
        else
          props.openStudio({
            kind: 'sheet',
            title: result.title,
            file: { name: result.name, bytes: result.bytes },
          })
      } else {
        await props.saveFile(result.name, result.mime, result.bytes)
      }
      close()
    } catch (error) {
      issue(safeError(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="导出精读副本"
      extra="lybi-modal"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          {problem && (
            <p className="lybi-error" role="alert">
              {problem}
            </p>
          )}
          {busy ? (
            <Spinner />
          ) : (
            <>
              <button className="btn" onClick={() => void deliver(false)}>
                <Download size={16} />
                保存 {sheet ? 'CSV' : 'TXT'}
              </button>
              <button className="btn primary" onClick={() => void deliver(true)}>
                <LibraryBig size={16} />
                导入科研办公
              </button>
            </>
          )}
        </>
      }
    >
      <div className="stack" inert={busy}>
        <label className="field">
          <span>内容与格式</span>
          <select value={format} onChange={(e) => change(e.target.value as Format)}>
            <option value="document">原文与译文 · 对照文稿</option>
            <option value="sheet">对照表格 · 含位置与校对状态</option>
            <option value="translation">仅译文 · 保留位置</option>
          </select>
        </label>
        <label className="lybi-check">
          <input
            type="checkbox"
            checked={only}
            disabled={!checked.size}
            onChange={(e) => limit(e.target.checked)}
          />
          仅导出勾选的 {checked.size} 段
        </label>
        <label className="lybi-check">
          <input type="checkbox" checked={notes} onChange={(e) => include(e.target.checked)} />
          附带个人笔记
        </label>
        <div className="lybi-excerpt">
          <strong>
            {book.title} · {indices.length} 段
          </strong>
          <p>使用当前原文与译文，未采纳的候选不会导出。</p>
          {!!incomplete && (
            <p className="lybi-caution">
              有 {incomplete} 段待译，{sheet ? '相应译文列将留空' : '文稿将保留待译标记'}。
            </p>
          )}
        </div>
        <p className="lybi-hint">
          将在科研办公新建独立{sheet ? '表格' : '文稿'}，不会改写原件。保存到文件的副本未加密。
        </p>
      </div>
    </Modal>
  )
}

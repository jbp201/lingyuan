import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronRight, FilePenLine } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import { DiffView } from '../DiffView'
import { fileDiff } from '../patch'
import type { CodeState } from '../workspace'
import { changed } from './scan'
import { stageReplacement, type Preview, type Replacement } from './replace'

function display(text: string) {
  return text.replaceAll('\t', '⇥').replace(/^ +| +$/g, (run) => '·'.repeat(run.length))
}

export default function ReplacePreview({
  preview,
  state,
  close,
  applied,
}: {
  preview: Preview
  state: CodeState
  close: () => void
  applied: (row: Replacement) => void
}) {
  const { session, changes, hits, skipped, value } = preview
  const [focused, focus] = useState(changes[0])
  const patch = useMemo(
    () =>
      fileDiff({
        path: focused.change.path,
        before: focused.change.before,
        text: focused.change.text,
        previous: focused.file.version,
      }),
    [focused],
  )
  const [error, issue] = useState('')
  const [busy, wait] = useState(false)
  const [acknowledged, accept] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const earlier = state.draftBatch ?? state.undoneBatch
  const hasDrafts = changes.some(({ file }) => file.origin === '草稿' || file.origin === '新草稿')
  const stale = changes.find(({ file }) =>
    changed(
      file,
      state.tabs.find((t) => t.path === file.path),
    ),
  )
  const requiresCheck = !value.trim() || !!earlier
  const disabled =
    !!stale ||
    !!error ||
    (requiresCheck && !acknowledged) ||
    state.opening ||
    state.writing ||
    state.running
  useEffect(() => {
    accept(false)
  }, [earlier])
  useEffect(() => () => pending.current?.abort(), [])
  const cancel = () => {
    pending.current?.abort()
    close()
  }
  async function stage() {
    if (disabled || pending.current) return
    const controller = (pending.current = new AbortController())
    wait(true)
    try {
      const target = await stageReplacement(preview, controller.signal)
      if (!controller.signal.aborted) applied(target)
    } catch (e) {
      if (!controller.signal.aborted)
        issue(e instanceof Error ? e.message : '没有更改任何草稿，请重新查找。')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) wait(false)
    }
  }
  return (
    <Modal
      wide
      extra="lyc-modal lyc-find-preview"
      title="核对替换位置"
      hint="下方对比查找时的内容和替换结果。先放入草稿，确认写入后项目文件才会改变。"
      close={cancel}
      foot={
        <>
          <button className="btn" onClick={cancel}>
            {busy ? '停止核对' : '返回选择'}
          </button>
          <button className="btn primary" disabled={busy || disabled} onClick={() => void stage()}>
            {busy ? <Spinner /> : <Check size={15} />}放入草稿
          </button>
        </>
      }
    >
      <div className="lyc-find-overview">
        <div>
          <code title={session.spec.query}>{display(session.spec.query)}</code>
          <ArrowRight size={15} />
          <code>{value ? display(value) : '删除所选文字'}</code>
        </div>
        <p>
          {changes.length} 个文件 · {hits} 处改动
          {skipped ? ' · 跳过 ' + skipped + ' 处相同文字' : ''}
        </p>
      </div>
      {hasDrafts && (
        <p className="lyc-find-message">
          包含未保存的编辑。这里仅对比本次替换，保存前还可核对这些文件的全部差异。
        </p>
      )}
      <div className="lyc-review">
        <div className="lyc-review-files">
          {changes.map((row) => (
            <div key={row.file.path} data-current={row === focused}>
              <button
                type="button"
                onClick={() => focus(row)}
                title={row.file.path}
                aria-pressed={row === focused}
              >
                <FilePenLine size={15} />
                <span>{row.file.path}</span>
                <small>{row.change.occurrences} 处</small>
                <ChevronRight size={13} />
              </button>
            </div>
          ))}
        </div>
        <DiffView key={focused.file.path} patch={patch} />
      </div>
      <div className="lyc-find-path">
        <span>
          {focused.file.origin} · 首处 {focused.line}:{focused.column}
        </span>
        <bdi>{focused.file.path}</bdi>
      </div>
      {requiresCheck && (
        <label className="lyc-find-agree">
          <input
            type="checkbox"
            disabled={busy}
            checked={acknowledged}
            onChange={(e) => accept(e.target.checked)}
          />
          <span>
            {!value ? '确认删除所选文字。' : !value.trim() ? '确认将所选文字替换为空白。' : ''}
            {earlier && '之前的草稿内容会保留，本次将替代上一次整批撤销或重做的入口。'}
          </span>
        </label>
      )}
      {(stale || error) && (
        <p className="lyc-error" role="alert">
          {error || '「' + stale!.file.path + '」的草稿已变化，请返回重新查找。'}
        </p>
      )}
    </Modal>
  )
}

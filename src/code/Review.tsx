import { useMemo, useState } from 'react'
import { Check, ChevronRight, FilePlus2, FilePenLine } from 'lucide-react'
import { Modal } from '../ui/primitives'
import type { ChangePlan, FilePatch } from './contracts'
import type { CodeWorkspace, DraftBatch } from './workspace'
import { fileDiff } from './patch'
import { DiffView, type Locate } from './DiffView'

export type Review = { plan: ChangePlan; editor: boolean; batch?: DraftBatch['kind'] }

function Delta({
  file,
  editor,
  navigate,
}: {
  file: FilePatch
  editor: boolean
  navigate: (line: number) => void
}) {
  const patch = useMemo(() => fileDiff(file), [file])
  return (
    <DiffView
      patch={patch}
      target={editor ? 'after' : 'before'}
      navigate={editor || file.before !== null ? navigate : undefined}
    />
  )
}

export function ReviewChanges({
  review,
  workspace,
  locate,
  dismiss,
  check,
  saved,
}: {
  review: Review
  workspace: CodeWorkspace
  locate: Locate
  dismiss: () => void
  check?: () => boolean
  saved?: () => void
}) {
  const [plan, setPlan] = useState(review.plan)
  const [selected, setSelected] = useState(new Set(plan.files.map((file) => file.path)))
  const [focused, setFocused] = useState(plan.files[0])
  const [busy, setBusy] = useState(false)
  const [error, issue] = useState('')
  const [written, count] = useState(0)
  function close() {
    if (busy) return
    void workspace.discard(plan).catch(() => undefined)
    dismiss()
  }
  function toggle(path: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }
  async function commit() {
    if (!selected.size || busy) return
    setBusy(true)
    issue('')
    try {
      if (check && !check()) throw Error('项目或文件权限已变化，请重新审阅。')
      await workspace.apply(plan, [...selected], review.editor)
      saved?.()
      count((n) => n + selected.size)
      const remaining = plan.files.filter((file) => !selected.has(file.path))
      if (!remaining.length) {
        dismiss()
        return
      }
      setSelected(new Set())
      setFocused(remaining[0])
      setPlan({ ...plan, files: remaining })
      const next = await workspace.prepare(plan.title, remaining, plan.runId, plan.lease)
      setPlan(next)
      setSelected(new Set(next.files.map((file) => file.path)))
      setFocused(next.files[0])
    } catch (error) {
      issue(error instanceof Error ? error.message : '变更未能完成，请重新审阅。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={plan.title}
      hint={
        (written ? '已写入 ' + written + ' 个文件。' : '') +
        (review.batch === 'restore'
          ? '差异包含恢复的历史片段和文件中其他未保存的修改。'
          : review.batch === 'replace'
            ? '请核对替换结果和所选文件中原有的未保存修改，写入时会一并保存。'
            : review.batch === 'rename'
              ? '已有的草稿修改也会随重命名一起写入。建议同时保存关联文件。'
              : '') +
        '勾选要写入的文件，每次写入单独保存备份。定位将退出审阅，不写入剩余内容。'
      }
      wide
      extra={review.batch === 'replace' ? 'lyc-modal lyc-find-saving' : 'lyc-modal'}
      close={close}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            关闭
          </button>
          <button
            className="btn primary"
            disabled={!selected.size || busy || !!error}
            onClick={() => void commit()}
          >
            <Check size={15} />
            写入 {selected.size} 个文件
          </button>
        </>
      }
    >
      <div className="lyc-review">
        <div className="lyc-review-files">
          <div className="lyc-review-toggle">
            <button
              disabled={busy}
              onClick={() =>
                setSelected(
                  selected.size === plan.files.length
                    ? new Set()
                    : new Set(plan.files.map((file) => file.path)),
                )
              }
            >
              {selected.size === plan.files.length ? '取消全选' : '全选'}
            </button>
            <small>
              {selected.size}/{plan.files.length}
            </small>
          </div>
          {plan.files.map((file) => (
            <div key={file.path} data-current={file.path === focused.path}>
              <input
                type="checkbox"
                aria-label={'选择 ' + file.path}
                checked={selected.has(file.path)}
                disabled={busy}
                onChange={() => toggle(file.path)}
              />
              <button onClick={() => setFocused(file)} title={file.path}>
                {file.before === null ? <FilePlus2 size={15} /> : <FilePenLine size={15} />}
                <span>{file.path}</span>
                <ChevronRight size={13} />
              </button>
            </div>
          ))}
        </div>
        <Delta
          key={focused.path}
          file={focused}
          editor={review.editor}
          navigate={(line) => {
            if (!busy) {
              close()
              locate(focused.path, line, 1)
            }
          }}
        />
      </div>
      {error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}

export function NewFile({ workspace, close }: { workspace: CodeWorkspace; close: () => void }) {
  const [path, setPath] = useState('')
  const [message, show] = useState('')
  function create() {
    try {
      workspace.newFile(path)
      close()
    } catch (error) {
      show(error instanceof Error ? error.message : '无法新建文件。')
    }
  }
  return (
    <Modal
      title="新建文件"
      hint="可以输入子目录。保存后才会写入项目。"
      small
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" type="submit" form="lyc-new-file" disabled={!path.trim()}>
            新建
          </button>
        </>
      }
    >
      <form
        id="lyc-new-file"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <label className="field">
          <span>项目相对路径</span>
          <input
            autoFocus
            value={path}
            onChange={(e) => setPath(e.currentTarget.value)}
            placeholder="src/app.js"
          />
        </label>
        {message && (
          <p className="lyc-error" role="alert">
            {message}
          </p>
        )}
      </form>
    </Modal>
  )
}

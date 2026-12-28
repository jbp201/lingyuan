import { useMemo, useState } from 'react'
import { Check, ChevronRight, FilePlus2, FilePenLine } from 'lucide-react'
import { Modal } from '../ui/primitives'
import type { ChangePlan, FilePatch } from './contracts'
import type { CodeWorkspace } from './workspace'
import { fileDiff } from './patch'

export type Review = { plan: ChangePlan; editor: boolean }

function Delta({ file }: { file: FilePatch }) {
  const lines = useMemo(() => fileDiff(file).split('\n'), [file])
  return (
    <pre className="lyc-diff">
      {lines.map((line, i) => (
        <span
          key={i}
          className={
            line.startsWith('@@')
              ? 'lyc-range'
              : line.startsWith('+')
                ? 'lyc-add'
                : line.startsWith('-')
                  ? 'lyc-del'
                  : ''
          }
        >
          {line + '\n'}
        </span>
      ))}
    </pre>
  )
}

export function ReviewChanges({
  review,
  workspace,
  dismiss,
}: {
  review: Review
  workspace: CodeWorkspace
  dismiss: () => void
}) {
  const [plan, setPlan] = useState(review.plan)
  const [selected, setSelected] = useState(new Set(plan.files.map((file) => file.path)))
  const [focused, setFocused] = useState(plan.files[0])
  const [busy, setBusy] = useState(false)
  const [error, issue] = useState('')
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
      await workspace.apply(plan, [...selected], review.editor)
      const remaining = plan.files.filter((file) => !selected.has(file.path))
      if (!remaining.length) {
        dismiss()
        return
      }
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
      hint="勾选要写入的文件。每次提交都会单独保留撤销记录。"
      wide
      extra="lyc-modal"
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
          {plan.files.map((file) => (
            <div key={file.path} data-current={file.path === focused.path}>
              <input
                type="checkbox"
                aria-label={'选择 ' + file.path}
                checked={selected.has(file.path)}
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
        <Delta file={focused} />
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

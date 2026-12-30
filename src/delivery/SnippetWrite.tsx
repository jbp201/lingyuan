import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { FileDiff, FolderOpen } from 'lucide-react'
import { safeError, scope, threadById, toast, useData } from '../core/app'
import { chooseAccess, fileAccess } from '../core/file-access'
import { useCode } from '../core/workspace'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import FileAccessSwitch from '../ui/FileAccessSwitch'
import { prepareOutput, type ProjectReview } from './prepare-output'
import WriteToProject from './WriteToProject'

export type CodeTarget = { thread: string; entry: string; folder: string }
export default function SnippetWrite({
  target,
  text,
  initial,
  close,
}: {
  target: CodeTarget
  text: string
  initial: string
  close: () => void
}) {
  const [owner] = useState(scope)
  const [name, change] = useState(initial)
  const [issue, fail] = useState('')
  const [loading, wait] = useState(false)
  const [review, show] = useState<ProjectReview>()
  const active = useRef(true)
  const input = useRef<HTMLInputElement>(null)
  const thread = useData((s) => s.threads.find((t) => t.id === target.thread))
  const folder = thread?.workspace
  const labels = useCode((s) =>
    s.workspace?.project?.id === target.folder ? s.workspace.getState().files : undefined,
  )
  const replace = labels?.find((item) => item.path === name.trim().replaceAll('\\', '/'))
  const readOnly = fileAccess(folder?.access) === 'read'
  const valid = () => {
    const current = threadById(target.thread)
    const turn = current?.entries.find((m) => m.id === target.entry)
    return (
      active.current &&
      scope() === owner &&
      current?.workspace?.id === target.folder &&
      !current.origin &&
      fileAccess(current.workspace?.access) !== 'read' &&
      turn?.state === 'done' &&
      turn.role === 'assistant' &&
      !turn.windowTask
    )
  }
  useEffect(() => {
    active.current = true
    const field = input.current
    if (field && window.innerWidth > 760) {
      field.focus()
      field.setSelectionRange(0, Math.max(0, name.lastIndexOf('.')) || name.length)
    }
    return () => {
      active.current = false
    }
  }, [])
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (loading || !thread || !valid() || !name.trim()) return
    fail('')
    wait(true)
    try {
      const result = await prepareOutput(thread, [{ path: name, text }], target.entry, valid)
      if (!result || !valid()) return
      show(result)
    } catch (e) {
      if (active.current) fail(safeError(e))
    } finally {
      if (active.current) wait(false)
    }
  }
  if (!thread || thread.origin || !folder || folder.id !== target.folder || scope() !== owner) return null
  return createPortal(
    review ? (
      <WriteToProject
        {...review}
        close={close}
        check={valid}
        saved={() => toast('已写入 ' + review.plan.files[0].path)}
      />
    ) : (
      <Modal
        title="将代码写入项目"
        close={close}
        small
        extra="ly-snippet-file"
        foot={
          <>
            <button className="btn" type="button" onClick={close}>
              取消
            </button>
            <button
              className="btn primary"
              type="submit"
              form="ly-review-snippet"
              disabled={loading || !name.trim() || readOnly}
            >
              {loading ? <Spinner /> : <FileDiff size={15} />}查看差异
            </button>
          </>
        }
      >
        <form id="ly-review-snippet" onSubmit={submit}>
          <div className="ly-code-to">
            <FolderOpen size={16} />
            <bdi>{folder.name}</bdi>
          </div>
          <label>
            项目内路径
            <input
              aria-label="项目内路径"
              className="input"
              ref={input}
              autoComplete="off"
              spellCheck={false}
              value={name}
              disabled={loading}
              onChange={(event) => {
                change(event.currentTarget.value)
                fail('')
              }}
            />
          </label>
          <div className="ly-code-read">
            <p>当前对话的文件权限</p>
            <FileAccessSwitch
              value={fileAccess(folder.access)}
              disabled={loading}
              label="当前对话的文件权限"
              pick={(access) => chooseAccess(thread.id, folder.id, access)}
            />
          </div>
          {readOnly ? (
            <p className="footnote">这条对话处于只读状态，允许修改后才可以写入。</p>
          ) : (
            <p className="footnote">
              {replace
                ? '项目已有同名文件。确认后将替换整个文件，请检查差异。'
                : '可填写子目录。核对差异并确认后才会保存，不会运行代码。'}
            </p>
          )}
          {errorCaption(issue)}
        </form>
      </Modal>
    ),
    document.body,
  )
}

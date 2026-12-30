import { useEffect } from 'react'
import { ChevronDown, Folder, FolderOpen } from 'lucide-react'
import type { Thread } from '../core/types'
import { useUI } from '../core/app'
import { chooseAccess, fileAccess } from '../core/file-access'
import { openFolders, useFolderState } from '../folders/state'
import { isDesktop } from '../platform'
import { FolderGuideButton } from '../folder-guides/Button'
import { RepositoryButton } from '../code/repository/agent/Entry'
import FileAccessSwitch from './FileAccessSwitch'
import './code-scope.css'

export function CodeScope({
  thread,
  open,
  setOpen,
  windowTask = false,
}: {
  thread?: Thread
  open: boolean
  setOpen: (visible: boolean) => void
  windowTask?: boolean
}) {
  const { selected, active, status, pending } = useFolderState(thread)
  const mode = useUI((s) => s.mode)
  const materials = useUI((s) =>
    s.attachments.some((a) => a.analysis || a.work?.focused || a.sourceVersion),
  )
  const online = useUI((s) => s.web && s.web !== 'off')
  useEffect(() => {
    if (!open) return
    if (!thread?.origin) openFolders({ threadId: thread?.id, intent: 'bind' })
    setOpen(false)
  }, [open, setOpen, thread?.id, thread?.origin])
  if (!selected || thread?.origin) return null
  const notice = materials
    ? '本次只用附件'
    : mode === 'chat'
      ? '仅对话'
      : mode === 'plan'
        ? '只读规划'
        : online && mode === 'auto'
          ? '本次联网'
          : undefined
  const hint = active
    ? ''
    : status === 'reopen'
      ? '发送时打开'
      : isDesktop && /^[a-f0-9]{64}$/i.test(selected.id)
        ? '需授权'
        : '需导入'
  return (
    <div className="ly-folder-context">
      <div className="ly-chat-project-path">
        <button
          className="ly-code-scope"
          type="button"
          disabled={pending}
          data-ready={active && !notice}
          aria-haspopup="dialog"
          title={selected.name}
          aria-label={'查看项目文件夹 ' + selected.name}
          onClick={() => setOpen(true)}
        >
          {active ? <FolderOpen size={15} /> : <Folder size={15} />}
          <strong>{selected.name}</strong>
          {hint && <span>{hint}</span>}
          <ChevronDown size={14} />
        </button>
        <RepositoryButton id={thread?.id} folder={selected} />
        <FolderGuideButton
          folder={selected}
          disabled={pending}
          paused={materials || mode === 'chat' || (online && mode === 'auto') || windowTask}
        />
      </div>
      {notice ? (
        <span className="ly-folder-notice">{notice}</span>
      ) : (
        <FileAccessSwitch
          value={fileAccess(selected.access)}
          disabled={pending}
          pick={(access) => chooseAccess(thread?.id, selected.id, access)}
        />
      )}
    </div>
  )
}

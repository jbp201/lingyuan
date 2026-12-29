import { useEffect } from 'react'
import { ArrowRight, Folder, FolderOpen } from 'lucide-react'
import type { Thread } from '../core/types'
import { useUI } from '../core/app'
import { openFolders, useFolderState } from '../folders/state'
import { isDesktop } from '../platform'
import './code-scope.css'

export function CodeScope({
  thread,
  open,
  setOpen,
}: {
  thread?: Thread
  open: boolean
  setOpen: (visible: boolean) => void
}) {
  const { selected, active, status, pending } = useFolderState(thread)
  const mode = useUI((s) => s.mode)
  const analysis = useUI((s) => s.attachments.some((a) => a.analysis))
  useEffect(() => {
    if (!open) return
    if (!thread?.origin) openFolders({ threadId: thread?.id, intent: 'bind' })
    setOpen(false)
  }, [open, setOpen, thread?.id, thread?.origin])
  if (!selected || thread?.origin) return null
  const hint = !active
    ? status === 'reopen'
      ? '可重新打开'
      : isDesktop && /^[a-f0-9]{64}$/i.test(selected.id)
        ? '需重新授权'
        : '需导入副本'
    : analysis
      ? '本次未启用'
      : mode === 'chat'
        ? '仅对话'
        : mode === 'auto'
          ? '智能 · 写入需确认'
          : mode === 'execute'
            ? '执行需审核'
            : '只读规划'
  return (
    <button
      className="ly-code-scope"
      type="button"
      disabled={pending}
      data-ready={active && mode !== 'chat' && !analysis}
      aria-haspopup="dialog"
      title={selected.name}
      aria-label={'查看项目文件夹 ' + selected.name + ' · ' + hint}
      onClick={() => setOpen(true)}
    >
      {active ? <FolderOpen size={16} /> : <Folder size={16} />}
      <strong>{selected.name}</strong>
      <span>{hint}</span>
      <ArrowRight size={13} />
    </button>
  )
}

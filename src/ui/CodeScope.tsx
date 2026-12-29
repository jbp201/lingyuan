import { useSyncExternalStore } from 'react'
import { ArrowRight, CodeXml, FileCode2, FolderOpen, Link2Off, ShieldCheck } from 'lucide-react'
import { go, patchThread, show, toast, useUI } from '../core/app'
import type { Thread } from '../core/types'
import { busy } from '../core/runner'
import { useCode } from '../core/workspace'
import { Modal, Row } from './primitives'
import './code-scope.css'

const none = () => undefined
const ignore = () => none

export function CodeScope({
  thread,
  open,
  setOpen,
}: {
  thread?: Thread
  open: boolean
  setOpen: (visible: boolean) => void
}) {
  const code = useCode((s) => s.workspace)
  const live = useSyncExternalStore(code?.subscribe ?? ignore, code?.getContext ?? none)
  const draft = useUI((s) => s.nextWorkspace)
  const mode = useUI((s) => s.mode)
  const analysis = useUI((s) => s.attachments.some((a) => a.analysis))
  const chosen = thread ? thread.workspace : draft
  const linked = !!chosen && live?.projectId === chosen.id
  const frozen = !!busy(thread) || thread?.entries.some((e) => e.state === 'queued')
  const close = () => setOpen(false)
  const apply = (ref: Thread['workspace']) => {
    if (frozen) return
    if (thread) patchThread(thread.id, () => ({ workspace: ref }))
    else show({ nextWorkspace: ref })
    if (ref && mode === 'chat') show({ mode: 'plan', web: 'off' })
    close()
    toast(ref ? '已为当前对话选择代码项目。发送后生效。' : '已解除代码关联，之前的消息仍保留。')
  }
  const showDesk = () => {
    close()
    go('code')
  }
  const status = !linked
    ? '需重新打开'
    : analysis
      ? '本次未启用'
      : mode === 'chat'
        ? '当前只对话'
        : mode === 'execute'
          ? '执行需审核'
          : '只读规划'
  return (
    <>
      {chosen && (
        <button
          className="ly-code-scope"
          data-ready={linked && mode !== 'chat' && !analysis}
          title={chosen.name}
          aria-label="查看代码范围"
          onClick={() => setOpen(true)}
        >
          <CodeXml size={16} />
          <strong>{chosen.name}</strong>
          <span>{status}</span>
          <ArrowRight size={13} />
        </button>
      )}
      {open && (
        <Modal
          title="代码项目范围"
          small
          close={close}
          hint="仅对这条对话生效，可随时查看关联的项目。"
          foot={
            <>
              {chosen && (
                <button className="btn" disabled={frozen} onClick={() => apply(undefined)}>
                  <Link2Off size={15} />
                  解除关联
                </button>
              )}
              {!chosen && live?.projectId ? (
                <button
                  className="btn primary"
                  disabled={frozen || analysis}
                  onClick={() => {
                    if (live.projectId && code?.project?.id === live.projectId)
                      apply({ id: live.projectId, name: live.projectName })
                  }}
                >
                  {mode === 'chat' ? '关联并切换到规划' : '关联当前项目'}
                </button>
              ) : (
                <button className="btn primary" onClick={showDesk}>
                  <FolderOpen size={15} />
                  前往编程工作台
                </button>
              )}
            </>
          }
        >
          <div className="group-list">
            <Row
              icon={FolderOpen}
              title={chosen?.name || live?.projectName || '尚未打开代码项目'}
              note={
                chosen
                  ? status
                  : live?.projectId
                    ? live.kind === 'desktop'
                      ? '本机目录'
                      : '沙盒项目'
                    : '先进入编程工作台选择项目，返回后再关联。'
              }
            />
            {live?.currentFile && (!chosen || linked) && (
              <Row
                icon={FileCode2}
                title={live.currentFile}
                note={live.dirty ? '编辑器包含未保存修改' : '当前打开的文件'}
              />
            )}
            <Row
              icon={ShieldCheck}
              title="规划可只读查看"
              note="关联后，规划与执行可将所需项目文件片段交给当前模型。写文件和运行命令仍需确认。"
            />
          </div>
          <p className="footnote">
            普通对话和本机分析不会读取代码。请在分享前核对项目范围。配对设备的回复沿用这条对话的设置。
          </p>
          {frozen && <p className="footnote">当前有任务执行或排队中，结束后可以更改关联。</p>}
          {chosen && !linked && (
            <p className="alert-panel">当前打开的不是这个项目。请先重新打开原项目，或解除关联。</p>
          )}
        </Modal>
      )}
    </>
  )
}

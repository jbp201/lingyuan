import { useEffect, useMemo, useState } from 'react'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { scope, threadById } from '../../core/app'
import { ensureFolderReady, getWorkspace, useCode } from '../../core/workspace'
import { openFolders, type FolderRef } from '../../folders/state'
import { Modal, Spinner } from '../../ui/primitives'
import type { CodeWorkspace } from '../workspace'
import type { TurnMode, TurnQuery, TurnReport } from './contracts'
import TurnTable from './TurnTable'
import '../code.css'
import './turn.css'

type Props = {
  initialPath?: string
  owner: string
  threadId: string
  folder?: FolderRef
  runId: string
  references: string[]
  close: () => void
}
type Loaded = { data: TurnReport; workspace: CodeWorkspace; lease: string; key: number }
export type Notice = { message: string; failure?: boolean; prefer?: TurnMode }
export type ReviewProps = Omit<Loaded, 'key'> & {
  query: TurnQuery
  title: string
  close: () => void
  valid: () => boolean
  initialPath?: string
  notice?: Notice
  reload: (message?: Notice) => void
}

export default function TurnReview({
  owner,
  threadId,
  runId,
  folder,
  references,
  close,
  initialPath,
}: Props) {
  const [request, retry] = useState(0)
  const [notice, tell] = useState<Notice>()
  const [loaded, load] = useState<Loaded>()
  const [error, fail] = useState('')
  const id = folder?.id ?? ''
  const signature = references.join(',')
  const query = useMemo<TurnQuery>(
    () => ({ projectId: id, runId, references: signature ? signature.split(',') : [] }),
    [runId, id, signature],
  )
  function belongs() {
    const thread = threadById(threadId)
    return (
      scope() === owner &&
      !!thread &&
      !thread.origin &&
      thread.workspace?.id === id &&
      thread.entries.some((m) => m.role === 'assistant' && m.id === runId)
    )
  }
  function refresh(next?: Notice) {
    tell(next)
    fail('')
    load(undefined)
    retry((n) => n + 1)
  }
  useEffect(() => {
    const signal = new AbortController()
    const check = () => {
      signal.signal.throwIfAborted()
      if (!belongs()) throw Error('对话或项目关联已变更，请回到原对话核对。')
    }
    async function read() {
      if (!id || !folder) throw Error('请先为这条对话关联原项目，再查看本轮记录。')
      check()
      await ensureFolderReady(folder, signal.signal)
      check()
      const workspace = await getWorkspace()
      check()
      const project = workspace.project
      if (!project || project.id !== id) throw Error('当前打开的项目与对话关联不符。')
      const data = await workspace.turnHistory(query, project.lease)
      check()
      workspace.assertCurrent(project.lease)
      if (!data.records.length)
        throw Error(
          '当前项目没有本轮的本机写入记录。预览或另存副本不计入项目写入。请检查是否更换过文件夹，或早期记录已移出保留范围。',
        )
      load({ data, workspace, lease: project.lease, key: request })
    }
    const timer = setTimeout(
      () =>
        void read().catch((e) => {
          if (!signal.signal.aborted) fail(e instanceof Error ? e.message : '无法读取变更记录。')
        }),
      0,
    )
    return () => {
      clearTimeout(timer)
      signal.abort()
    }
  }, [request, id, query, owner, threadId])
  function choose() {
    if (scope() !== owner) return
    close()
    openFolders({ threadId, intent: 'bind', folderId: id || undefined })
  }
  if (loaded && loaded.key === request && loaded.data.runId === runId && loaded.data.projectId === id) {
    const { workspace, lease } = loaded
    return (
      <TurnTable
        key={request}
        query={query}
        workspace={workspace}
        lease={lease}
        data={loaded.data}
        title={workspace.project?.location || folder?.name || '项目'}
        notice={notice}
        initialPath={request === 0 ? initialPath : undefined}
        close={close}
        reload={refresh}
        valid={() =>
          belongs() && workspace === useCode.getState().workspace && workspace.project?.lease === lease
        }
      />
    )
  }
  return (
    <Modal
      title="本轮项目变更"
      hint={folder?.name}
      close={close}
      foot={
        <>
          {error && (
            <button type="button" className="btn" onClick={choose}>
              <FolderOpen size={15} />
              项目文件夹
            </button>
          )}
          <button type="button" className="btn" onClick={close}>
            关闭
          </button>
        </>
      }
    >
      {notice && <p role={notice.failure ? 'alert' : 'status'}>{notice.message}</p>}
      {error ? (
        <div className="lyc-turn-empty" role="alert">
          <p>{error}</p>
          {folder && (
            <button type="button" className="text-btn" onClick={() => refresh()}>
              <RefreshCw size={15} />
              重新读取
            </button>
          )}
        </div>
      ) : (
        <div className="lyc-turn-empty" role="status">
          <Spinner />
          正在核对本机项目记录…
        </div>
      )}
    </Modal>
  )
}

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { safeError, scope, toast, useData, when } from '../../core/app'
import type { Thread } from '../../core/types'
import { Modal, Spinner } from '../../ui/primitives'
import { conversationAccess, useHub } from '../coordinator'
import { terminal } from '../dispatch'
import { peerKey, type HandOff } from '../wire'
import { renewing, shareHint, sharePath } from './authority'
import './renew.css'

function useExpired(at?: number) {
  const [, update] = useState(0)
  useEffect(() => {
    if (!at) return
    const left = at + 180000 - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => update((n) => n + 1), left + 10)
    return () => clearTimeout(timer)
  }, [at])
  return !!at && Date.now() - at >= 180000
}

export function RenewCopy({ thread }: { thread: Thread }) {
  const [busy, wait] = useState(false)
  const [issue, problem] = useState('')
  const origin = thread.origin!
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(origin)))
  const latest = useHub((s) =>
    s.reports.find(
      (r) =>
        r.thread === thread.id &&
        peerKey(r.peer) === peerKey(origin) &&
        r.key === renewing(origin.originalId),
    ),
  )
  const stale = useExpired(latest?.at)
  const pending = latest && !terminal(latest.stage) && !stale
  async function ask() {
    if (!peer || busy || pending) return
    wait(true)
    problem('')
    try {
      await conversationAccess.ask(thread)
    } catch (e) {
      problem(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="ly-reopen-copy">
      <div>
        <p>{shareHint}</p>
        <small>{issue || (pending ? '等待对方在任务列表中核对，旧回复不会重发。' : sharePath)}</small>
      </div>
      {peer && (
        <button className="btn sm" disabled={busy || pending} onClick={() => void ask()}>
          {busy ? <Spinner /> : <RefreshCw size={14} />}
          {pending ? '等待确认' : '申请重新共享'}
        </button>
      )}
    </section>
  )
}

export function ApproveShare({ request, close }: { request: HandOff; close: () => void }) {
  const [owner] = useState(scope)
  const [busy, wait] = useState(false)
  const [issue, problem] = useState('')
  const thread = useData((s) => s.threads.find((t) => t.id === request.thread))
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(request.peer)))
  const pending = useHub((s) =>
    s.requests.some(
      (r) =>
        r.id === request.id &&
        r.thread === request.thread &&
        r.renew === request.renew &&
        peerKey(r.peer) === peerKey(request.peer),
    ),
  )
  const expired = useExpired(request.when)
  const allowed =
    scope() === owner &&
    !expired &&
    pending &&
    thread &&
    thread.created === request.renew &&
    !thread.private &&
    !thread.origin &&
    !thread.archived &&
    peer?.permission.share
  useEffect(() => {
    if (expired) conversationAccess.prune()
  }, [expired])
  async function decide(allow: boolean) {
    if (!pending || busy || owner !== scope() || (allow && !allowed)) return
    wait(true)
    problem('')
    try {
      await conversationAccess.respond(request, allow)
      if (scope() !== owner) return
      toast(allow ? '已安排同步这条对话。' : '已拒绝这次共享申请。')
      close()
    } catch (e) {
      problem(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="重新共享这条对话？"
      hint={
        (peer?.name || request.peer.name) + ' · ' + (request.peer.channel === 'lan' ? '局域网' : '账号接力')
      }
      close={() => {
        if (!busy) close()
      }}
      foot={
        pending ? (
          <>
            <button className="btn" disabled={busy} onClick={() => void decide(false)}>
              拒绝
            </button>
            <button className="btn primary" disabled={busy || !allowed} onClick={() => void decide(true)}>
              {busy && <Spinner />}同步这一条
            </button>
          </>
        ) : (
          <button className="btn" onClick={close}>
            关闭
          </button>
        )
      }
    >
      <div className="ly-reopen-review">
        {allowed ? (
          <>
            <strong>{thread!.title}</strong>
            <small>
              {thread!.entries.length} 条消息 · {when(thread!.updated)} 更新
            </small>
            <p>这条连接缺少原来的同步记录。确认后，对方可以查看本对话和早期消息，并继续回复。</p>
            <p>旧回复不会重发。此操作不改变自动执行和审核权限，文件副本仍需另行确认。</p>
          </>
        ) : (
          <p>对话、设备权限或申请已变更，请重新核对。</p>
        )}
        {issue && (
          <p className="alert-panel" role="alert">
            {issue}
          </p>
        )}
      </div>
    </Modal>
  )
}

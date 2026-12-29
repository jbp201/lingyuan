import { useEffect, useState } from 'react'
import { Send } from 'lucide-react'
import { safeError, scope, toast, useData, when } from '../../core/app'
import type { FileSet } from '../../delivery/files'
import { formatBytes } from '../../shared/lan'
import { Modal, Spinner } from '../../ui/primitives'
import { fileSender, useHub } from '../coordinator'
import { peerKey, redactShare, type HandOff } from '../wire'
import { expires } from './protocol'
import { Reader, useExpiry } from './Reader'
import { matching } from './sender'

export default function OfferFiles({ request, close }: { request: HandOff; close: () => void }) {
  const [owner] = useState(scope)
  const [source, store] = useState<FileSet>()
  const [checked, accept] = useState(false)
  const [issue, problem] = useState('')
  const [rejecting, stopping] = useState(false)
  const [working, wait] = useState(false)
  const current = useHub((s) => s.requests.find((r) => matching(request, r)))
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(request.peer)))
  const thread = useData((s) => s.threads.find((t) => t.id === request.thread))
  const grant = request.files!
  const { offer } = grant
  const entry = thread?.entries.find((m) => m.id === grant.entry)
  const expired = useExpiry(expires(request.when, offer))
  const live = !!current && !expired && owner === scope()
  const allowed = live && !!peer?.permission.share && !!entry && !thread?.private && !thread?.origin
  const upload = current?.upload
  const transferred = upload && upload.sent === upload.parts.length
  const sensitive = source?.files.some(
    (f) => redactShare(f.path) !== f.path || redactShare(f.text) !== f.text,
  )
  const target = peer?.name || request.peer.name

  useEffect(() => {
    if (!allowed) return
    let active = true
    void fileSender
      .review(request)
      .then((set) => {
        if (active) {
          store(set)
          accept(false)
          problem('')
        }
      })
      .catch((e) => {
        if (active) problem(safeError(e))
      })
    return () => {
      active = false
    }
  }, [request, allowed])
  useEffect(() => {
    if (expired) fileSender.prune()
  }, [expired])

  const submit = async () => {
    if (working || rejecting || !allowed || !source || sensitive || (!checked && !transferred)) return
    wait(true)
    problem('')
    try {
      await fileSender.approve(request, source)
      if (scope() !== owner) return
      toast(transferred ? '已补发回执。' : '已向' + target + '发送这份交付副本。')
      close()
    } catch (e) {
      accept(false)
      problem(safeError(e))
    } finally {
      wait(false)
    }
  }
  const decline = async () => {
    if (!live || rejecting || transferred) return
    stopping(true)
    try {
      await fileSender.refuse(request)
      if (scope() !== owner) return
      toast(upload || working ? '已停止后续传输。' : '已拒绝这次申请。')
      close()
    } catch (e) {
      problem(safeError(e))
    } finally {
      stopping(false)
    }
  }
  return (
    <Modal
      title="核对文件副本"
      wide
      extra="ly-copy-modal"
      hint={
        target +
        ' · ' +
        (request.peer.channel === 'lan' ? '局域网' : '账号接力') +
        ' · ' +
        when(request.when) +
        ' 申请'
      }
      close={() => {
        if (!working && !rejecting) close()
      }}
      foot={
        !live ? (
          <button className="btn" onClick={close}>
            关闭
          </button>
        ) : (
          <>
            {!transferred && (
              <button className="btn" disabled={rejecting} onClick={() => void decline()}>
                {rejecting && <Spinner />}
                {upload || working ? '停止传送' : '拒绝'}
              </button>
            )}
            <button
              className="btn primary"
              disabled={
                !allowed || !source || working || rejecting || sensitive || (!checked && !transferred)
              }
              onClick={() => void submit()}
            >
              {working ? <Spinner /> : <Send size={15} />}
              {transferred ? '补发回执' : upload ? '继续传送' : '发送 ' + offer.count + ' 个文件'}
            </button>
          </>
        )
      }
    >
      <div className="ly-copy-stack">
        {!live ? (
          <p className="alert-panel" role="status">
            申请已结束、已撤回或已过期。
          </p>
        ) : !allowed ? (
          <p className="alert-panel">对话或设备共享已暂停。请核对配对与共享设置。</p>
        ) : source ? (
          <>
            <div className="ly-copy-head">
              <strong>{source.title}</strong>
              <small>
                {offer.count} 个文件 · {formatBytes(offer.size)}
              </small>
              <small>
                来自「{thread?.title}」 · {when(entry!.at)} 的交付版本
              </small>
            </div>
            <p>请核对个人资料和访问凭据，在清单下方勾选同意。只发送这次交付的版本，不读取项目文件夹。</p>
            <Reader files={source.files} />
            {upload && (
              <p role="status">
                {transferred
                  ? '文件已传完，补发回执不会重发文件。'
                  : '已传 ' +
                    upload.sent +
                    ' / ' +
                    upload.parts.length +
                    ' 段。停止后无法收回已发出的内容。'}
              </p>
            )}
            {sensitive ? (
              <p className="alert-panel">内容疑似包含访问令牌，不能发送。请先在本机生成脱敏副本。</p>
            ) : (
              !transferred && (
                <label className="ly-copy-agree">
                  <input
                    type="checkbox"
                    disabled={working || rejecting}
                    checked={checked}
                    onChange={(e) => accept(e.target.checked)}
                  />
                  <span>
                    我已核对清单，同意把全部 {offer.count} 个文件发给「{target}」。
                  </span>
                </label>
              )
            )}
          </>
        ) : (
          !issue && <Spinner />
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

import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, CircleCheck, Laptop, Radio, RefreshCw, Smartphone } from 'lucide-react'
import { safeError, useData } from '../core/app'
import { isAndroid } from '../platform'
import { checkLink } from '../sync/coordinator'
import { permissionsFor, type LinkResult } from '../sync/pair-check'
import { peerKey, type Peer, type Permissions } from '../sync/wire'
import { Modal, Spinner } from './primitives'
import './link-check.css'

function AccessTable({ local, remote }: { local: Permissions; remote: Permissions }) {
  const rows = (access: Permissions) => [
    access.share ? '可回复、停止' : '未开启',
    !access.share ? '未开启' : access.autoStart ? '可自动执行' : '需确认',
    !access.share ? '未开启' : access.recent ? '允许取回' : '需确认',
    access.review ? '允许' : '未授权',
  ]
  const incoming = rows(local)
  const outgoing = rows(remote)
  return (
    <table className="ly-link-rights">
      <caption>两端的任务权限</caption>
      <thead>
        <tr>
          <th>操作</th>
          <th>本机发起</th>
          <th>对方发起</th>
        </tr>
      </thead>
      <tbody>
        {['已有任务', '交办新任务', '取回历史', '代为审批'].map((action, i) => (
          <tr key={action}>
            <th scope="row">{action}</th>
            <td>{outgoing[i]}</td>
            <td>{incoming[i]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type State = { result?: LinkResult; error?: string }
export default function LinkCheck({ peer }: { peer: Peer }) {
  const enabled = useData((s) => s.syncConversations)
  const [state, display] = useState<State>()
  const controller = useRef<AbortController | undefined>(undefined)
  const key = peerKey(peer)
  useEffect(() => () => controller.current?.abort(), [key])
  const close = () => {
    controller.current?.abort()
    display(undefined)
  }
  const run = async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    display({})
    try {
      const result = await checkLink(peer, request.signal)
      if (!request.signal.aborted) display({ result })
    } catch (error) {
      if (!request.signal.aborted) display({ error: safeError(error) })
    }
  }
  const Here = isAndroid ? Smartphone : Laptop
  const There = peer.platform === 'desktop' ? Laptop : Smartphone
  const waiting = !state?.result && !state?.error
  const online = state?.result
  return (
    <>
      <button className="text-btn" onClick={() => void run()}>
        <Radio size={15} />
        检查接力
      </button>
      {state && (
        <Modal
          title="检查接力"
          small
          hint={peer.name + ' · ' + (peer.channel === 'lan' ? '局域网' : '账号连接')}
          close={close}
          foot={
            <>
              {!waiting && (
                <button className="btn" onClick={() => void run()}>
                  <RefreshCw size={15} />
                  重新检查
                </button>
              )}
              <button className="btn primary" onClick={close}>
                {waiting ? '停止等待' : '完成'}
              </button>
            </>
          }
        >
          <div className="ly-link-check" role="status" data-ok={!!online}>
            <div>
              <Here />
              <span />
              {waiting ? <Spinner /> : online ? <CircleCheck /> : <ArrowLeftRight />}
              <span />
              <There />
            </div>
            <strong>
              {online
                ? '双向连接正常 · ' +
                  (online.seconds < 0.1 ? '不到 0.1' : online.seconds.toFixed(1)) +
                  ' 秒收到回信'
                : state.error || '等待另一台设备回信…'}
            </strong>
          </div>
          {online ? (
            <>
              <AccessTable local={permissionsFor(peer, enabled)} remote={online.access} />
              <p className="footnote">
                按处理任务的设备显示权限。需要执行模型任务时，原设备还应有可用方案。仅本机对话不会同步。
              </p>
            </>
          ) : (
            <p className="footnote">
              {waiting
                ? '请保持两端工作台打开，最多等待 30 秒。'
                : '请确认两端已升级到 3.0 正式版、使用同一种连接并保持唤醒。跨网时两端都需开启账号连接。'}
            </p>
          )}
          <p className="footnote">本次检查只交换连接回信和配对权限，不发送对话或文件，不消耗模型额度。</p>
        </Modal>
      )}
    </>
  )
}

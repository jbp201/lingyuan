import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, MonitorSmartphone, Send } from 'lucide-react'
import { create } from 'zustand'
import { safeError, scope, toast, useData, warn } from '../core/app'
import { platform } from '../platform'
import { formatBytes, MAX_TRANSFER } from '../shared/lan'
import { hub, sendFile, sendText, setQuickRecipient, useHub } from '../sync/coordinator'
import { peerKey, redactShare, type Peer } from '../sync/wire'
import { Confirm, errorCaption, Modal, Row, Spinner, Toggle } from './primitives'
import './QuickSend.css'

const label = (peer: Peer) => peer.name + ' · ' + (peer.channel === 'lan' ? '局域网' : '账号')
const fits = (file: File) => file.size > 0 && file.size <= MAX_TRANSFER

const usePublished = create<{ status: 'loading' | 'enabled' | 'off' | 'unsupported' | 'limited' }>(() => ({
  status: 'loading',
}))
export function useQuickRecipient() {
  const ready = useHub((s) => s.loaded)
  const saved = useHub((s) => s.quickRecipient)
  const sync = useData((s) => s.sync)
  // An initial or temporarily incomplete roster is not evidence of revocation. Only
  // confirmed pairings can be used by the send button, even while a shortcut is cached.
  const id = saved?.peer.startsWith('account/') && !sync ? undefined : saved?.id
  const owner = scope()
  useEffect(() => {
    if (!platform.quickTarget || !ready) return
    let live = true
    usePublished.setState({ status: 'loading' })
    void platform
      .quickTarget(id)
      .then(({ status }) => {
        if (live) usePublished.setState({ status })
      })
      .catch(() => {
        if (live) usePublished.setState({ status: 'unsupported' })
      })
    return () => {
      live = false
    }
  }, [ready, id, owner])
}
window.addEventListener('lingyuan:scope-leave', () => {
  usePublished.setState({ status: 'loading' })
  void platform.quickTarget?.().catch(() => {})
})
export function QuickTarget({ peer }: { peer: Peer }) {
  const preferred = useHub((s) => s.quickRecipient?.peer)
  const chosen = preferred === peerKey(peer)
  const status = usePublished((s) => s.status)
  const [asking, ask] = useState(false)
  if (!platform.quickTarget || (!chosen && (status === 'unsupported' || status === 'loading'))) return null
  const note =
    status === 'limited'
      ? '系统暂时限制快捷入口，仍可从灵元的收件页投递。'
      : status === 'unsupported'
        ? '桌面暂无空余位置，仍可从灵元的收件页投递。'
        : chosen
          ? '系统可显示“常用设备”。每次投递前仍需确认。'
          : '允许从安卓分享面板直接打开这台设备的发送确认页。'
  return (
    <>
      <Row icon={MonitorSmartphone} title="系统分享常用设备" note={note}>
        <Toggle
          value={chosen}
          label="设为系统分享常用设备"
          disabled={status === 'loading'}
          onChange={(value) => (value ? ask(true) : void setQuickRecipient().catch(warn))}
        />
      </Row>
      {asking && (
        <Confirm
          title="设为常用设备？"
          action="设为常用"
          close={() => ask(false)}
          confirm={() => setQuickRecipient(peer)}
        >
          <p>{label(peer)}</p>
          <p>
            安卓分享面板和桌面可能显示“常用设备”入口。不会向系统提供设备名称、账号或任务内容。是否显示由系统决定。
            {preferred ? '此设置会替换原来的常用设备。' : ''}
          </p>
        </Confirm>
      )}
    </>
  )
}

export function QuickEntry({ open }: { open: () => void }) {
  const peers = useHub((s) => s.peers)
  if (!peers.length) return null
  return (
    <Row
      icon={MonitorSmartphone}
      title="发送到配对设备"
      note={peers.length === 1 ? '核对后发给 ' + label(peers[0]) : '选择接收设备，只传递内容'}
      onClick={open}
    />
  )
}

type Props = {
  target: string
  files: File[]
  text: string
  issue?: string
  after: number
  back: (sent: Set<File>, remaining: string, queued: boolean) => void
}
const limit = 60000

export function QuickSend({ target, files, text: initial, issue, after, back }: Props) {
  const peers = useHub((s) => s.peers)
  const loaded = useHub((s) => s.loaded)
  const service = useHub((s) => s.online)
  const saved = useHub((s) => s.quickRecipient)
  const [choice, choose] = useState(() => (peers.length === 1 ? peerKey(peers[0]) : ''))
  const key = target ? (saved?.id === target ? saved.peer : '') : choice
  const peer = peers.find((p) => peerKey(p) === key)
  const [text, edit] = useState(initial)
  const [include, attach] = useState(!files.length)
  const [checked, select] = useState(() => new Set(files.filter(fits)))
  const [sent, mark] = useState<Set<File>>(new Set())
  const [problem, error] = useState('')
  const [progress, report] = useState('')
  const [stopping, stop] = useState(false)
  const active = useRef(false)
  const cancelled = useRef(false)
  const live = useRef(true)
  const [owner] = useState(scope)
  const available = () => live.current && scope() === owner
  const chosen = files.filter((file) => checked.has(file) && !sent.has(file))
  const withText = include && !!text.trim()
  const busy = !!progress
  const over = withText && text.length > limit
  const blocked = chosen.length > 0 && peer?.channel === 'account' && !service
  useEffect(() => {
    live.current = true
    const leave = () => {
      live.current = false
      cancelled.current = true
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    return () => {
      leave()
      window.removeEventListener('lingyuan:scope-leave', leave)
    }
  }, [])
  function exit() {
    if (active.current) {
      cancelled.current = true
      stop(true)
    } else back(sent, text, false)
  }
  async function send() {
    if (!peer || active.current || !available() || over || blocked || (!chosen.length && !withText)) return
    const selected = peer
    const recipient = label(selected)
    const done = new Set(sent)
    const current = () => {
      if (!available()) throw new Error('资料空间已切换。')
      if (!hub().peers.some((p) => peerKey(p) === key))
        throw new Error('这台设备的配对已变化，已停止投递。')
      if (target && (hub().quickRecipient?.id !== target || hub().quickRecipient?.peer !== key))
        throw new Error('快捷投递目标已变更，请重新核对设备。')
      if (cancelled.current) throw new Error('已停止发送后续内容。')
    }
    active.current = true
    cancelled.current = false
    error('')
    try {
      for (const [index, file] of chosen.entries()) {
        current()
        const title = '第 ' + (index + 1) + ' / ' + chosen.length + ' 份'
        report(title + ' · 读取中')
        const bytes = new Uint8Array(await file.arrayBuffer())
        current()
        await sendFile(
          selected,
          file.name,
          file.type || 'application/octet-stream',
          bytes,
          (part, total) => {
            if (available()) report(title + ' · ' + Math.round((part / total) * 100) + '%')
          },
        )
        if (!available()) return
        done.add(file)
        mark(new Set(done))
      }
      if (withText) {
        current()
        report('文字正在排队')
        await sendText(selected, text)
      }
      if (!available()) return
      const summary = [
        chosen.length ? chosen.length + ' 份文件已发出' : '',
        withText ? '文字已加入队列' : '',
      ]
        .filter(Boolean)
        .join('，')
      toast(summary + ' · ' + recipient)
      back(done, withText ? '' : text, withText)
    } catch (e) {
      if (available()) error(safeError(e))
    } finally {
      active.current = false
      if (available()) {
        report('')
        stop(false)
      }
    }
  }
  const title = target ? '投递到常用设备' : '发送到配对设备'
  return (
    <Modal
      title={title}
      close={exit}
      extra="ly-quick-send"
      hint={
        '在对方的设备接力中接收。不会发给模型或新建任务。' + (after ? ' · 还有 ' + after + ' 批待处理' : '')
      }
      foot={
        <>
          <button type="button" className="btn" onClick={exit} disabled={stopping}>
            {!busy && <ArrowLeft size={15} />}
            {busy ? (stopping ? '等待当前项完成' : '停止后续') : '返回处理'}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => void send()}
            disabled={!peer || busy || over || blocked || (!chosen.length && !withText)}
          >
            {busy ? <Spinner /> : <Send size={16} />}
            {busy ? progress : sent.size ? '发送剩余所选' : '确认发送'}
          </button>
        </>
      }
    >
      <div className="lyq-body">
        {target ? (
          <div className="lyq-destination">
            <MonitorSmartphone size={19} />
            <strong>
              {peer
                ? label(peer)
                : !loaded
                  ? '正在读取配对信息…'
                  : '此快捷目标暂不可用，请返回后重新选择。'}
            </strong>
          </div>
        ) : (
          <label className="lyq-label">
            接收设备
            <select
              className="input"
              aria-label="接收设备"
              disabled={busy}
              value={peer ? key : ''}
              onChange={(e) => {
                choose(e.currentTarget.value)
                error('')
              }}
            >
              <option value="" disabled>
                {choice ? '配对已变更，请重新选择' : '请选择设备'}
              </option>
              {peers.map((p) => (
                <option key={peerKey(p)} value={peerKey(p)}>
                  {label(p) + (p.online ? '' : ' · 离线')}
                </option>
              ))}
            </select>
          </label>
        )}
        {!peer && !target && loaded && !peers.length && (
          <p className="footnote">尚未配对设备，请先返回保留或处理这批内容。</p>
        )}
        {peer && !peer.online && (
          <p className="footnote">
            {peer.channel === 'lan'
              ? '电脑暂时离线。文字可先排队，发送文件时请保持两端在同一网络。'
              : '对方暂时离线，连接后可以接收。'}
          </p>
        )}
        {blocked && <p className="lyq-warning">发送文件前请先连上账号设备服务。可以只选文字排队。</p>}
        {issue && errorCaption(issue)}
        {!!files.length && (
          <>
            <div className="lyq-summary">
              <strong>
                已选 {chosen.length} / {files.length} 份
              </strong>
              <span>{formatBytes(chosen.reduce((sum, f) => sum + f.size, 0))}</span>
            </div>
            <div className="lyq-files">
              {files.map((file, i) => {
                const done = sent.has(file)
                return (
                  <label key={i}>
                    <input
                      type="checkbox"
                      checked={!done && checked.has(file)}
                      disabled={busy || !fits(file) || done}
                      onChange={(e) => {
                        const next = new Set(checked)
                        if (e.currentTarget.checked) next.add(file)
                        else next.delete(file)
                        select(next)
                        error('')
                      }}
                    />
                    <span>{file.name}</span>
                    {done ? (
                      <small className="lyq-done">
                        <Check size={14} />
                        已发出
                      </small>
                    ) : !fits(file) ? (
                      <small className="lyq-warning">{!file.size ? '空文件' : '超过 16 MB'}</small>
                    ) : (
                      <small>{formatBytes(file.size)}</small>
                    )}
                  </label>
                )
              })}
            </div>
            <p className="footnote">文件将原样发送，每份最多 16 MB。未发送的内容会留在当前收件页。</p>
          </>
        )}
        {(!files.length || !!initial.trim()) && (
          <>
            {!!files.length && (
              <label className="lyq-include">
                <input
                  type="checkbox"
                  checked={include}
                  disabled={busy}
                  onChange={(e) => attach(e.currentTarget.checked)}
                />
                另发随附文字
              </label>
            )}
            {include && (
              <>
                <textarea
                  className="input"
                  aria-label="待发送的文字"
                  disabled={busy}
                  value={text}
                  rows={files.length ? 4 : 7}
                  onChange={(e) => {
                    edit(e.currentTarget.value)
                    error('')
                  }}
                />
                <p className={over ? 'lyq-warning' : 'footnote'}>
                  {over
                    ? '单次最多 60000 字，请分段发送。'
                    : redactShare(text) !== text
                      ? '疑似令牌的文字会自动隐藏。'
                      : '文字将作为单独的消息发送。'}
                </p>
              </>
            )}
          </>
        )}
        {!!problem && (
          <div role="alert">
            {errorCaption(problem)}
            <p className="footnote">已发出的文件不会再次发送。若连接中断，请先在接收设备核对再重试。</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

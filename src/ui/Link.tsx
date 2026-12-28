import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Copy,
  Download,
  FileUp,
  FolderOpen,
  Laptop,
  MonitorSmartphone,
  QrCode,
  Radio,
  RefreshCw,
  ScanLine,
  Send,
  Smartphone,
  Unlink,
  Wifi,
  X,
} from 'lucide-react'
import QRCode from 'qrcode'
import { id, newChat, openThread, toast, warn, when, safeError, update, useData, scope } from '../core/app'
import { openDelivered, intake } from './Intake'
import { platform, isAndroid, isDesktop } from '../platform'
import {
  cancelPair,
  disconnectPC,
  downloadLocal,
  hostCommand,
  joinPC,
  localFile,
  localSend,
  reconnectTo,
  updateRoom,
  useLocal,
} from '../sync/local'
import { hello, hostAddress } from '../sync/lan-client'
import { formatBytes, pairingUri, pinHint, readInvite, type Packet, type Invite } from '../shared/lan'
import type { NearbyHost } from '../platform/contracts'
import { Confirm, Empty, IconButton, Row, Spinner, Toggle, errorCaption } from './primitives'
import { copyText } from '../core/clipboard'
import { CloudLink, AccessRows, InboxPanel, RequestInbox, beginSend } from './Reach'
import { useHub } from '../sync/coordinator'
import { peerKey } from '../sync/wire'
import { DispatchHistory } from './DispatchHistory'
import { PlanLinks } from './PlanLinks'
import { DownloadBox } from './Download'
import { Standby } from './Standby'

function DesktopLink() {
  const host = useLocal((s) => s.host)
  const problem = useLocal((s) => s.problem)
  const autoLan = useData((s) => s.autoLan)
  const peers = useHub((s) => s.peers)
  const [addr, setAddr] = useState('')
  const [image, render] = useState('')
  const [busy, setBusy] = useState(false)
  const [time, tick] = useState(Date.now())
  const [remove, setRemove] = useState('')
  const hostIp = host?.addresses.includes(addr) ? addr : host?.addresses[0]
  const t = host?.invite?.expires
  const invite =
    host?.invite && host.identity && hostIp
      ? pairingUri({ ...host.identity, host: hostIp, ...host.invite })
      : ''
  useEffect(() => {
    let live = true
    render('')
    if (invite)
      QRCode.toDataURL(invite, {
        width: 420,
        margin: 3,
        errorCorrectionLevel: 'M',
        color: { dark: '#14192e' },
      })
        .then((img) => {
          if (live) render(img)
        })
        .catch(warn)
    return () => {
      live = false
    }
  }, [invite])
  useEffect(() => {
    if (!t && !host?.pending.length) return
    tick(Date.now())
    const interval = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [t, host?.pending.length])
  const start = async () => {
    setBusy(true)
    try {
      await hostCommand({ op: 'invite' })
    } catch (e) {
      warn(e)
    } finally {
      setBusy(false)
    }
  }
  const remain = Math.ceil(((t || 0) - time) / 1000)
  return (
    <>
      <div className="group-list">
        <Row
          icon={Wifi}
          title={host?.active ? '局域网连接已开启' : '开启局域网连接'}
          note={
            host?.active ? '同一网络下的已配对手机可以连接此电脑' : '可免账号连接，两端需要在同一网络。'
          }
        >
          <button
            className={host?.active ? 'btn sm' : 'btn sm primary'}
            disabled={busy}
            onClick={() => {
              if (!host?.active) void start()
              else {
                update({ autoLan: false })
                void hostCommand({ op: 'stop' }).catch(warn)
              }
            }}
          >
            {busy ? <Spinner /> : host?.active ? '关闭' : '开始配对'}
          </button>
        </Row>
        {(host?.active || autoLan) && (
          <Row title="下次打开灵元时恢复连接" note="只对当前账号生效。自动恢复时不会生成新配对码。">
            <Toggle label="恢复局域网连接" value={autoLan} onChange={(autoLan) => update({ autoLan })} />
          </Row>
        )}
      </div>
      {errorCaption(problem)}
      {host?.active && (
        <>
          {host.pending.map((p) => (
            <section key={p.id} className="approval">
              <strong>确认「{p.name}」的连接请求</strong>
              <p>{p.address} · 核对手机上的数字</p>
              <b className="pin">{p.check}</b>
              <p>确认后允许此设备互传内容、同步和回复新任务、停止运行。命令审批和自动接收可分别授权。</p>
              <div className="row end">
                {[false, true].map((allow) => (
                  <button
                    key={String(allow)}
                    className={allow ? 'btn primary' : 'btn'}
                    onClick={() => void hostCommand({ op: 'decide', id: p.id, allow }).catch(warn)}
                  >
                    {allow ? '确认配对' : '拒绝'}
                  </button>
                ))}
              </div>
            </section>
          ))}
          {hostIp && host.identity && (
            <div className="pair-board">
              {image && remain > 0 && <img alt="灵元连接二维码" src={image} />}
              <div className="stack">
                {host.invite && remain > 0 ? (
                  <>
                    <strong>在灵元安卓端点「扫码配对」</strong>
                    <p>也可在手机上填入下方地址，核对设备指纹后输入配对码。</p>
                    <b className="pin">
                      {host.invite.code.slice(0, 4)} {host.invite.code.slice(4)}
                    </b>
                    <small>剩余 {remain} 秒 · 仅可使用一次</small>
                  </>
                ) : (
                  <strong>此电脑 · {host.identity.name}</strong>
                )}
                <div className="stack">
                  {host.addresses.length > 1 ? (
                    <select className="input" value={hostIp} onChange={(e) => setAddr(e.target.value)}>
                      {host.addresses.map((v) => (
                        <option key={v} value={v}>
                          {v}:{host.identity?.port}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span>
                      地址　{hostIp}:{host.identity.port}
                    </span>
                  )}
                  <span>
                    指纹　<code>{pinHint(host.identity.pin)}</code>
                  </span>
                </div>
                <div className="row">
                  <button className="btn sm" onClick={() => void start()}>
                    <RefreshCw size={15} />
                    {remain > 0 ? '刷新配对码' : '配对新手机'}
                  </button>
                  {remain > 0 && (
                    <button
                      className="text-btn"
                      onClick={() => void hostCommand({ op: 'cancelInvite' }).catch(warn)}
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {errorCaption(!hostIp ? '没有找到局域网地址，请连接 Wi-Fi 或网线。' : host.warning)}
          {host.devices.length > 0 && <h2 className="section-title">已配对的安卓设备</h2>}
          {host.devices.map((d) => (
            <div className="group-list" key={d.id}>
              <Row
                title={d.name}
                icon={Smartphone}
                note={
                  Date.now() - d.lastSeen < 25000 ? '已连接 · ' + d.address : '上次在线 ' + when(d.lastSeen)
                }
              >
                <IconButton label="解除配对" icon={Unlink} onClick={() => setRemove(d.id)} />
              </Row>
              {peers
                .filter((p) => p.channel === 'lan' && p.device === d.id)
                .map((p) => (
                  <AccessRows peer={p} key={peerKey(p)} />
                ))}
            </div>
          ))}
        </>
      )}
      {remove && (
        <Confirm
          title="解除这台手机的配对？"
          danger
          action="解除"
          close={() => setRemove('')}
          confirm={async () => {
            await hostCommand({ op: 'revoke', id: remove })
          }}
        >
          删除该设备的连接授权和临时收件箱。已另存的文件会保留。
        </Confirm>
      )}
    </>
  )
}
function PhoneLink() {
  const { pc, room, problem, pending, connected } = useLocal()
  const peers = useHub((s) => s.peers)
  const [address, setAddress] = useState('')
  const [code, setCode] = useState('')
  const [hosts, setHosts] = useState<NearbyHost[]>([])
  const [offer, setOffer] = useState<Invite>()
  const [busy, wait] = useState('')
  const [error, setError] = useState('')
  const [remove, askRemove] = useState(false)
  const run = async (label: string, doIt: () => Promise<unknown>) => {
    setError('')
    wait(label)
    try {
      await doIt()
    } catch (e) {
      setError(safeError(e))
    } finally {
      wait('')
    }
  }
  const detect = async (value = address) => {
    const endpoint = hostAddress(value)
    if (pc) {
      await reconnectTo(endpoint.host, endpoint.port)
      return
    }
    const target = await hello(endpoint)
    if (!target.pairing) throw new Error('请先在电脑上生成配对码。')
    setOffer({ ...target, code: '', expires: Date.now() + 180000 })
    setCode('')
  }
  return (
    <>
      {pc ? (
        <div className="group-list">
          <Row
            icon={Laptop}
            title={pc.name}
            note={(connected ? '在线' : '等待重连') + ' · ' + pc.host + ':' + pc.port}
          >
            <IconButton icon={RefreshCw} label="刷新" onClick={() => void updateRoom()} />
            <IconButton icon={Unlink} label="解除" onClick={() => askRemove(true)} />
          </Row>
          {room && (
            <Row
              title="可用权限"
              note={['文件传输', room.access.autoStart && '发起任务', room.access.review && '审核操作']
                .filter(Boolean)
                .join('、')}
            />
          )}
          {peers
            .filter((p) => p.channel === 'lan' && p.device === pc.id)
            .map((p) => (
              <AccessRows peer={p} key={peerKey(p)} />
            ))}
        </div>
      ) : pending ? (
        <div className="soft-box stack center">
          <strong>在电脑上确认相同的数字</strong>
          <b className="pin">{pending.check}</b>
          <button className="text-btn" onClick={cancelPair}>
            取消配对
          </button>
        </div>
      ) : (
        <>
          <div className="soft-box stack">
            <strong>1　打开电脑上的灵元</strong>
            <p>进入「设备接力 → 局域网」，点击「开始配对」。手机与电脑需连接同一网络。</p>
            <strong>2　用手机扫描电脑上的二维码</strong>
            <p>配对后会同步新任务，允许对方回复和停止。自动执行及审批需要单独授权。</p>
            <button
              className="btn primary"
              disabled={!!busy}
              onClick={() =>
                void run('scan', async () => {
                  const raw = await platform.scanPairing?.()
                  if (raw) await joinPC(readInvite(raw))
                })
              }
            >
              {busy === 'scan' ? <Spinner /> : <ScanLine size={18} />}扫码配对
            </button>
          </div>
        </>
      )}
      {errorCaption(error || problem)}
      {!pending && (!connected || !pc) && (
        <div className="stack">
          <div className="section-line">
            <strong>手动连接</strong>
            <button
              className="text-btn"
              disabled={!!busy}
              onClick={() =>
                void run('scan-hosts', async () => {
                  const found = (await platform.findHosts?.()) || []
                  setHosts(found)
                  if (!found.length) setError('没有发现附近电脑，请直接填写地址。')
                })
              }
            >
              {busy === 'scan-hosts' ? <Spinner /> : <Radio size={16} />}查找附近电脑
            </button>
          </div>
          {hosts.map((h) => (
            <Row
              key={h.host + h.port}
              title={h.name}
              note={h.host + ':' + h.port}
              icon={Laptop}
              onClick={() => {
                const a = h.host + ':' + h.port
                setAddress(a)
                void run('host', () => detect(a))
              }}
            />
          ))}
          <div className="inline-options">
            <input
              type="text"
              autoCapitalize="none"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value)
                setOffer(undefined)
              }}
              placeholder="电脑地址，例如 192.168.1.12:45861"
            />
            <button
              className="btn"
              disabled={!address || !!busy}
              onClick={() => void run('host', () => detect())}
            >
              连接
            </button>
          </div>
          {offer && (
            <div className="soft-box stack">
              <strong>{offer.name}</strong>
              <p>请核对电脑上的指纹，完全一致后再输入配对码。</p>
              <code>{pinHint(offer.pin)}</code>
              <input
                className="input"
                inputMode="numeric"
                placeholder="8 位配对码"
                value={code}
                maxLength={8}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
              <button
                className="btn primary"
                disabled={!!busy || code.length !== 8}
                onClick={() => void run('join', () => joinPC({ ...offer, code }))}
              >
                核对一致，继续
              </button>
            </div>
          )}
        </div>
      )}
      {remove && (
        <Confirm
          title="断开并解除配对？"
          confirm={disconnectPC}
          action="解除"
          close={() => askRemove(false)}
          danger
        >
          若电脑离线，请在电脑上也移除此手机的授权。
        </Confirm>
      )}
    </>
  )
}
export function LocalTransfers() {
  const { host, pc, room, connected } = useLocal()
  const threads = useData((s) => s.threads)
  const [target, choose] = useState('')
  const [text, edit] = useState('')
  const [sending, setSending] = useState(false)
  const [reading, read] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const devices = host?.devices ?? (pc ? [pc] : [])
  const device = devices.find((v) => v.id === target) ?? devices[0]
  if (!device || !connected) return null
  const list: Packet[] = room?.items ?? host?.packets.filter((p) => p.deviceId === device.id) ?? []
  const send = async (f?: File) => {
    setSending(true)
    try {
      if (f) await localFile(device.id, f)
      else {
        await localSend(device.id, { id: id(), kind: 'text', title: '文字', text })
        edit('')
      }
      toast('已发到 ' + device.name)
    } catch (e) {
      warn(e)
    } finally {
      setSending(false)
    }
  }
  const save = async (p: Packet, open = false) => {
    if (reading) return
    const owner = scope()
    read(p.id)
    try {
      const bytes = await downloadLocal(device.id, p.id)
      if (scope() !== owner) return
      if (open) await openDelivered(owner, p.filename || '灵元文件', p.mime, bytes)
      else await platform.saveFile(p.filename || '灵元文件', p.mime || 'application/octet-stream', bytes)
    } finally {
      read(undefined)
    }
  }
  return (
    <div>
      <h2 className="section-title">文件与文字互传</h2>
      {devices.length > 1 && (
        <select className="input" value={device.id} onChange={(e) => choose(e.target.value)}>
          {devices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      )}
      <div className="stack">
        <textarea
          className="input"
          rows={3}
          value={text}
          placeholder={'发送给 ' + device.name}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="row end">
          <input
            hidden
            type="file"
            ref={file}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void send(f)
            }}
          />
          <button className="btn" disabled={sending} onClick={() => file.current?.click()}>
            <FileUp size={15} />
            选择文件
          </button>
          <button className="btn primary" disabled={sending || !text.trim()} onClick={() => void send()}>
            <Send size={15} />
            发送
          </button>
        </div>
      </div>
      <p className="footnote">单个文件最多 16 MB。关闭电脑端连接后会清空临时收件箱，请及时保存。</p>
      <div className="group-list">
        {list
          .filter((p) => p.kind === 'text' || p.kind === 'file')
          .reverse()
          .map((p) => (
            <Row
              key={p.id}
              icon={p.kind === 'file' ? FileUp : Send}
              title={p.kind === 'file' ? p.filename : p.text}
              note={
                (p.from === (isAndroid ? 'phone' : 'desktop') ? '已发送' : '已收到') +
                ' · ' +
                when(p.at) +
                (p.size ? ' · ' + formatBytes(p.size) : '')
              }
            >
              {p.kind === 'file' ? (
                <>
                  {p.ref &&
                    p.from === (isAndroid ? 'desktop' : 'phone') &&
                    threads.some((t) => t.id === p.ref && !t.private && !t.origin) && (
                      <IconButton
                        icon={ArrowRight}
                        label="回到关联对话"
                        onClick={() => openThread(p.ref!)}
                      />
                    )}
                  {reading === p.id ? (
                    <Spinner />
                  ) : (
                    <IconButton
                      label="用灵元打开"
                      icon={FolderOpen}
                      disabled={!!reading}
                      onClick={() => void save(p, true).catch(warn)}
                    />
                  )}
                  <IconButton
                    label="另存为"
                    icon={Download}
                    disabled={!!reading}
                    onClick={() => void save(p).catch(warn)}
                  />
                </>
              ) : (
                <>
                  <IconButton
                    label="复制"
                    icon={Copy}
                    onClick={() =>
                      void copyText(p.text)
                        .then(() => toast('已复制'))
                        .catch(warn)
                    }
                  />
                  <IconButton
                    label="更多文字处理"
                    icon={FolderOpen}
                    onClick={() => intake([], p.text, true)}
                  />
                  <IconButton label="带入对话" icon={ArrowRight} onClick={() => newChat(p.text)} />
                </>
              )}
              {isDesktop && (
                <IconButton
                  label="移除"
                  icon={X}
                  onClick={() =>
                    void hostCommand({ op: 'remove', deviceId: device.id, id: p.id }).catch(warn)
                  }
                />
              )}
            </Row>
          ))}
      </div>
    </div>
  )
}
export default function Link() {
  const share = useData((s) => s.syncConversations)
  const history = useData((s) => s.syncHistory)
  const [down, downloads] = useState(false)
  const cloud = useHub((s) => s.cloud)
  const pending = useLocal((s) => s.host?.pending.length)
  const [tab, setTab] = useState<'lan' | 'cloud'>(() => (!pending && cloud ? 'cloud' : 'lan'))
  return (
    <div className="page-scroll">
      <div className="page-wrap link-page">
        <div className="hero-banner link-art">
          <div>
            <small>LINGYUAN LINK</small>
            <h1>设备接力</h1>
            <p>手机与电脑，接着做同一件事</p>
            <button onClick={() => downloads(true)}>
              {isDesktop ? <QrCode size={16} /> : <Laptop size={16} />}
              {isDesktop ? '获取安卓版' : '获取桌面版'}
            </button>
          </div>
        </div>
        {down && <DownloadBox close={() => downloads(false)} />}
        {isAndroid && <Standby />}
        <RequestInbox />
        <div className="row spread">
          <div className="switch-tabs">
            <button data-active={tab === 'lan'} onClick={() => setTab('lan')}>
              局域网{pending ? ' · ' + pending : ''}
            </button>
            <button data-active={tab === 'cloud'} onClick={() => setTab('cloud')}>
              灵元账号{cloud?.invites.some((v) => v.to === cloud.selfId) ? ' · 新邀请' : ''}
            </button>
          </div>
          <button className="btn sm" onClick={() => beginSend()}>
            <Send size={15} />
            发送
          </button>
        </div>
        {tab === 'lan' ? (
          <>
            {isDesktop ? (
              <DesktopLink />
            ) : isAndroid ? (
              <PhoneLink />
            ) : (
              <Empty icon={MonitorSmartphone} title="请在灵元客户端上连接设备" />
            )}
            <LocalTransfers />
          </>
        ) : (
          <CloudLink />
        )}
        <InboxPanel />
        <PlanLinks all />
        <DispatchHistory />
        <h2 className="section-title">本机同步偏好</h2>
        <div className="group-list">
          <Row
            title="允许本机任务接力"
            note="共享新对话和进度，接收远端回复、停止和审核请求。可为每台设备单独设置权限。"
          >
            <Toggle
              label="允许本机任务接力"
              value={share}
              onChange={(v) => update({ syncConversations: v, syncHistory: v && history })}
            />
          </Row>
          {share && (
            <Row
              title="新配对时补发最近任务"
              note="补发最近 20 条未归档的本机对话，跳过仅本机对话和原始附件。"
            >
              <Toggle
                label="新配对时补发最近任务"
                value={history}
                onChange={(syncHistory) => update({ syncHistory })}
              />
            </Row>
          )}
        </div>
      </div>
    </div>
  )
}

import { useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Laptop,
  Link2,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Unlink,
} from 'lucide-react'
import { go, newest, scope, show, safeError, short, toast, useData, when } from '../core/app'
import { builtin } from '../core/skills'
import type { Mode } from '../engine'
import { modeLabels } from '../core/runner'
import { endSpaceLink, launchSpaceTask, startSpaceLink, useHub } from '../sync/coordinator'
import {
  peerKey,
  spaceKey,
  threadSpace,
  type PeerRef,
  type RemoteSpace,
  type SpaceHost,
} from '../sync/wire'
import { DispatchHistory } from '../ui/DispatchHistory'
import { Confirm, Field, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import { ThreadLine } from './Conversations'
import { Find } from './Files'
import { openSpace } from './actions'
import type { Space } from './model'
import './relay.css'

const channel = (ref: PeerRef) => (ref.channel === 'lan' ? '局域网' : '灵元账号')
export function LinkSpace({ space }: { space: Space }) {
  const [open, see] = useState(false)
  const linked = useHub((s) => s.hosts.some((h) => h.project === space.project.id))
  return (
    <>
      <IconButton label="项目接力" icon={Link2} active={linked} size={17} onClick={() => see(true)} />
      {open && <ShareSpace space={space} close={() => see(false)} />}
    </>
  )
}

function ShareSpace({ space, close }: { space: Space; close: () => void }) {
  const project = space.project
  const hosts = useHub((s) => s.hosts).filter((h) => h.project === project.id)
  const peers = useHub((s) => s.peers)
  const sync = useData((s) => s.syncConversations)
  const [selected, select] = useState(
    () => peers.find((p) => p.permission.share && p.online) ?? peers.find((p) => p.permission.share),
  )
  const [title, rename] = useState(project.title)
  const [marked, mark] = useState<string[]>([])
  const [needle, search] = useState('')
  const [limit, more] = useState(30)
  const [error, fail] = useState('')
  const [pending, cut] = useState<SpaceHost>()
  const [busy, wait] = useState(false)
  const peer = peers.find((p) => selected && peerKey(p) === peerKey(selected))
  const host = hosts.find((h) => peer && peerKey(h.peer) === peerKey(peer))
  const accessible = space.chats.filter((t) => !t.private && !t.archived && !t.origin && t.entries.length)
  const list = accessible.filter((t) =>
    t.title.toLocaleLowerCase().includes(needle.trim().toLocaleLowerCase()),
  )
  const keys = accessible.filter((t) => marked.includes(t.id)).map((t) => t.id)
  const label = host?.title ?? title
  const add = (key: string) => {
    if (marked.includes(key)) mark(marked.filter((k) => k !== key))
    else if (keys.length >= 40) fail('一次最多补发 40 条对话。')
    else {
      mark([...keys, key])
      fail('')
    }
  }
  const confirm = async () => {
    if (!peer || busy) return
    const owner = scope()
    wait(true)
    fail('')
    try {
      const count = await startSpaceLink(project.id, peer, label, keys)
      if (scope() !== owner) return
      toast('已安排发送项目入口' + (count ? '和 ' + count + ' 条对话' : '') + '。请在设备回执核对。')
      mark([])
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="项目接力"
      extra="ly-project-modal ly-space-share"
      close={() => {
        if (!busy) close()
      }}
      hint={project.title}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            完成
          </button>
          {sync && !!peers.length && (
            <button
              className="btn primary"
              disabled={busy || !peer?.permission.share || !label.trim() || project.done}
              onClick={() => void confirm()}
            >
              {busy ? <Spinner /> : <Send size={15} />}
              {host ? (keys.length ? '补发 ' + keys.length + ' 条' : '重发项目入口') : '开启项目接力'}
            </button>
          )}
        </>
      }
    >
      {!!hosts.length && (
        <div className="ly-space-existing">
          <h3>已经开启</h3>
          {hosts.map((h) => {
            const link = peers.find((p) => peerKey(p) === peerKey(h.peer))
            return (
              <div className="ly-space-row" key={h.id}>
                <Link2 size={16} />
                <span>
                  <b>
                    {link?.name || h.peer.name} · {channel(h.peer)}
                  </b>
                  <small>
                    {h.title} · {link?.online ? '在线' : '离线'}
                  </small>
                </span>
                <IconButton
                  disabled={busy}
                  label={'停止与「' + h.peer.name + '」的项目接力'}
                  icon={Unlink}
                  onClick={() => cut(h)}
                />
              </div>
            )
          })}
        </div>
      )}
      {project.done ? (
        <p className="footnote">项目已结项，重新打开后可接收新项目任务。</p>
      ) : !sync || !peers.some((p) => p.permission.share) ? (
        <div className="ly-project-blank">
          <Smartphone size={23} />
          <b>先连接另一台设备</b>
          <p>支持局域网与灵元账号连接。配对后，请允许向该设备同步本机对话。</p>
          <button className="btn sm" onClick={() => go('link')}>
            前往设备接力
            <ArrowUpRight size={15} />
          </button>
        </div>
      ) : (
        <>
          <div className="form-stack">
            <Field label="接收设备">
              <select
                aria-label="接收设备"
                disabled={busy}
                value={peer ? peerKey(peer) : ''}
                onChange={(e) => {
                  select(peers.find((p) => peerKey(p) === e.target.value))
                  mark([])
                  search('')
                  fail('')
                }}
              >
                {!peer && <option value="">选择配对设备</option>}
                {peers.map((p) => (
                  <option key={peerKey(p)} disabled={!p.permission.share} value={peerKey(p)}>
                    {p.name} · {channel(p)} ·{' '}
                    {p.permission.share ? (p.online ? '在线' : '离线') : '未开启共享'}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="对方看到的项目名称"
              hint={
                host
                  ? '此名称只用于这条配对连接。停止后可以换个名称重新开启。'
                  : '可以改用简称。项目目标、笔记、文件、模型和令牌配置不会随入口发送。'
              }
            >
              <input
                value={label}
                onChange={(e) => rename(e.target.value)}
                maxLength={96}
                disabled={busy || !!host}
              />
            </Field>
          </div>
          <div className="ly-space-explainer">
            <CircleHelp size={17} />
            <p>
              对方能在项目内交办新任务，每次都需本机接收。今后同步给该设备的项目对话会自动归到这个入口。对话正文可能包含目标或材料摘录，仍按原有设备共享设置同步。
            </p>
          </div>
          <details className="ly-space-history">
            <summary>
              补发已有对话 <span>已选 {keys.length} 条</span>
            </summary>
            <p className="footnote">
              只展示可同步且未归档的对话。未勾选的不会在这次补发，后续更新仍按已有设置同步。
            </p>
            {!accessible.length ? (
              <p className="footnote">暂无可补发的对话。仍可先发送项目入口。</p>
            ) : (
              <>
                <Find
                  value={needle}
                  change={(v) => {
                    search(v)
                    more(30)
                  }}
                  placeholder="搜索项目对话"
                />
                <div className="ly-project-choose">
                  {list.slice(0, limit).map((t) => (
                    <label key={t.id}>
                      <input
                        type="checkbox"
                        aria-label={'补发「' + t.title + '」'}
                        disabled={busy}
                        checked={marked.includes(t.id)}
                        onChange={() => add(t.id)}
                      />
                      <span>
                        <b>{t.title}</b>
                        <small>
                          {t.entries.length} 条消息 · {when(t.updated)}
                        </small>
                      </span>
                    </label>
                  ))}
                  {list.length > limit && (
                    <button className="text-btn" onClick={() => more(limit + 30)}>
                      加载更多
                    </button>
                  )}
                </div>
              </>
            )}
          </details>
          {host && <DispatchHistory space={host} />}
        </>
      )}
      {errorCaption(error)}
      {pending && (
        <Confirm
          title="停止这台设备的项目接力？"
          action="停止项目接力"
          danger
          close={() => cut(undefined)}
          confirm={async () => {
            await endSpaceLink(pending)
            toast('本机已停止接收该项目的新建请求。')
          }}
        >
          对方下次收到更新后将移除入口，已同步的对话仍会保留。对话回复与审批由设备接力权限单独管理。
        </Confirm>
      )}
    </Modal>
  )
}

export function SharedDirectory() {
  const rooms = useHub((s) => s.rooms).filter((r) => !r.closed)
  const peers = useHub((s) => s.peers)
  const threads = useData((s) => s.threads)
  if (!rooms.length) return null
  return (
    <section className="ly-space-directory">
      <h2>来自配对设备</h2>
      <div>
        {rooms.map((r) => {
          const key = spaceKey(r.peer, r.id)
          const peer = peers.find((p) => peerKey(p) === peerKey(r.peer))
          const count = threads.filter((t) => !t.archived && threadSpace(t) === key).length
          const Icon = peer?.platform === 'android' ? Smartphone : Laptop
          return (
            <button
              key={key}
              className="ly-space-row"
              onClick={() => show({ project: undefined, remoteSpaceKey: key, projectTab: undefined })}
            >
              <span className="ly-project-mini">
                <Icon size={17} />
              </span>
              <span>
                <b>{r.title}</b>
                <small>
                  {peer?.name || r.peer.name} · {channel(r.peer)} · {count} 条对话
                </small>
              </span>
              <em data-online={!!peer?.online}>{peer?.online ? '在线' : '离线'}</em>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function RemoteProject({ room }: { room: RemoteSpace }) {
  const key = spaceKey(room.peer, room.id)
  const all = useData((s) => s.threads)
  const [q, search] = useState('')
  const [newTask, start] = useState(false)
  const [tab, select] = useState('当前')
  const threads = newest(all.filter((t) => threadSpace(t) === key))
  const list = threads.filter(
    (t) =>
      (tab === '归档' ? t.archived : !t.archived) &&
      t.title.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  )
  const peer = useHub((s) => s.peers.find((p) => peerKey(p) === peerKey(room.peer)))
  const Icon = peer?.platform === 'android' ? Smartphone : Laptop
  const title = peer?.name || room.peer.name
  return (
    <div className="ly-project-tone ly-remote-project">
      <div className="ly-project-top">
        <button className="text-btn" onClick={() => openSpace()}>
          <ArrowLeft size={15} />
          全部项目
        </button>
        <button className="text-btn" onClick={() => go('link')}>
          <Link2 size={15} />
          设备接力
        </button>
      </div>
      <div className="ly-project-head">
        <div className="ly-project-title">
          <span className="ly-project-badge">
            <Icon size={23} />
          </span>
          <div>
            <h1>{room.title}</h1>
            <p>
              {title} · {channel(room.peer)} · {peer?.online ? '在线' : '离线'}
            </p>
          </div>
        </div>
        <button className="btn primary" disabled={!peer} onClick={() => start(true)}>
          <Plus size={15} />
          交办项目任务
        </button>
      </div>
      <p className="footnote">
        这是配对设备共享的项目。打开对话可回复、补答和查看进度。项目资料和模型方案由「{title}」管理。
      </p>
      <div className="ly-project-bar">
        <div className="ly-project-filter" role="group" aria-label="跨端项目任务">
          {['当前', '归档'].map((name) => (
            <button key={name} aria-pressed={name === tab} onClick={() => select(name)}>
              {name}
            </button>
          ))}
        </div>
        <Find value={q} change={search} placeholder="搜索接力对话" />
      </div>
      {list.length ? (
        <div className="ly-project-list">
          {list.map((t) => (
            <ThreadLine key={t.id} thread={t} />
          ))}
        </div>
      ) : (
        <div className="ly-project-blank">
          <RefreshCw size={21} />
          <b>{threads.length ? '这里没有匹配的对话' : '还没收到项目对话'}</b>
          <p>可在原设备的项目接力中勾选并补发，或在此交办一个新任务。</p>
        </div>
      )}
      <DispatchHistory space={room} />
      {newTask && <Launch room={room} close={() => start(false)} />}
    </div>
  )
}

function Launch({ room, close }: { room: RemoteSpace; close: () => void }) {
  const [text, edit] = useState('')
  const [mode, work] = useState<Mode>('chat')
  const [skill, assign] = useState('')
  const [sending, wait] = useState(false)
  const [error, fail] = useState('')
  const send = async () => {
    if (sending) return
    const owner = scope()
    wait(true)
    fail('')
    try {
      await launchSpaceTask(room, text, mode, skill)
      if (owner !== scope()) return
      toast('已安排发送，等待原设备接收。')
      close()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="交办项目任务"
      hint={short(room.peer.name, 30) + ' · ' + room.title}
      close={() => {
        if (!sending) close()
      }}
      extra="ly-project-modal"
      foot={
        <>
          <button className="btn" onClick={close} disabled={sending}>
            取消
          </button>
          <button className="btn primary" disabled={sending || !text.trim()} onClick={() => void send()}>
            {sending ? <Spinner /> : <Send size={16} />}发送项目任务
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="任务要求">
          <textarea
            maxLength={60000}
            rows={6}
            placeholder="说明需要完成的内容、限制和交付格式…"
            value={text}
            onChange={(e) => edit(e.target.value)}
          />
        </Field>
        <Field label="工作模式">
          <select aria-label="工作模式" value={mode} onChange={(e) => work(e.target.value as Mode)}>
            {(['chat', 'plan', 'execute'] as Mode[]).map((k) => (
              <option key={k} value={k}>
                {modeLabels[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="内置技能">
          <select aria-label="内置技能" value={skill} onChange={(e) => assign(e.target.value)}>
            <option value="">灵元通用</option>
            {builtin.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <p className="footnote">
          原设备确认后，将使用其模型方案和项目目标开始新对话。仅发送本次任务文字、模式和内置技能选择，不附本机历史对话、资料或密钥。
        </p>
      </div>
      {errorCaption(error)}
    </Modal>
  )
}

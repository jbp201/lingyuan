import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Cloud,
  CloudOff,
  Download,
  History,
  Inbox,
  Laptop,
  Paperclip,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Unlink,
  X,
} from 'lucide-react'
import { create } from 'zustand'
import {
  go,
  ui,
  newChat,
  openThread,
  safeError,
  scope,
  short,
  show,
  toast,
  useData,
  warn,
  when,
} from '../core/app'
import { useAccount } from '../core/models'
import { applyLabels } from '../core/conversation-model'
import { useActors } from '../plans/actors'
import { resolveStep } from '../plans/transfer'
import { PreviewSources } from '../plans/Sources'
import { missingSources } from '../plans/state'
import { modeLabels } from '../core/runner'
import { builtin, skillById } from '../core/skills'
import type { Mode } from '../engine'
import type { StudioSummary } from '../studio/contract'
import { isAndroid, platform } from '../platform'
import { DeviceTasks } from './DeviceTasks'
import { useMedia } from './media'
import {
  answerCloud,
  clearPending,
  forgetDevice,
  inviteCloud,
  newRemoteTask,
  openReceivedFile,
  pollCloud,
  removeDevice,
  removeReceived,
  respond,
  retryPending,
  sendFile,
  sendText,
  setCloudEnabled,
  setPermission,
  useHub,
} from '../sync/coordinator'
import { peerKey, sameLink, type HandOff, type InboxItem, type Peer } from '../sync/wire'
import { formatBytes, MAX_TRANSFER } from '../shared/lan'
import type { CloudDevice } from '../sync/cloud'
import { Confirm, Field, IconButton, Modal, Row, Spinner, Toggle, errorCaption } from './primitives'
import { copyText } from '../core/clipboard'
import { ShareHistory } from './ShareHistory'
import LinkCheck from './LinkCheck'
import ReceiptList from './ReceiptList'
import { openDelivered, intake } from './Intake'
import { QuickTarget } from './QuickSend'
import './handoff-drafts.css'

interface ShareRequest {
  file?: File
  remoteTask?: string
  item?: StudioSummary
  note?: { title: string; text: string }
  peer?: string
  task?: { text?: string; mode?: Mode; skill?: string; fromHome?: boolean }
}
type SendMode = 'text' | 'task' | 'file'
const textLimit = 60_000
let instance = 0
const useSend = create<{ request?: ShareRequest & { instance: number }; busy: boolean }>(() => ({
  busy: false,
}))
export const beginSend = (request: ShareRequest = {}) => {
  if (useSend.getState().busy) return toast('正在投递，请稍后再试。', 'alert')
  useSend.setState({ request: { ...request, instance: ++instance } })
}
const closeSend = () => useSend.setState({ request: undefined, busy: false })
window.addEventListener('lingyuan:scope-leave', closeSend)
export function SendDialog() {
  const request = useSend((s) => s.request)
  return request ? <SendContent key={request.instance} request={request} /> : null
}
function SendContent({ request }: { request: ShareRequest }) {
  const [owner] = useState(scope)
  const current = () => scope() === owner && useSend.getState().request === request
  const peers = useHub((s) => s.peers)
  const [key, setKey] = useState(() => request.peer || (peers[0] ? peerKey(peers[0]) : ''))
  const peer = peers.find((p) => peerKey(p) === key) || (!key ? peers[0] : undefined)
  const busy = useSend((s) => s.busy)
  const [error, setError] = useState('')
  const [progress, showProgress] = useState('')
  // The same words can be harmless in a note but trigger a model when sent as a task.
  const [message, writeMessage] = useState(request.note?.text || '')
  const [task, writeTask] = useState(request.task?.text || '')
  const [file, setFile] = useState<File | undefined>(request.file)
  const [tab, setTab] = useState<SendMode>(
    request.task ? 'task' : request.file || request.remoteTask ? 'file' : 'text',
  )
  const linked = useData((s) =>
    request.remoteTask ? s.threads.find((t) => t.id === request.remoteTask) : undefined,
  )
  const [mode, setMode] = useState<Mode>(request.task?.mode || 'chat')
  const [skill, selectSkill] = useState(request.task?.skill || '')
  const picker = useRef<HTMLInputElement>(null)
  const fileButton = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const description = useId()
  const moveFocus = useRef(false)
  const { item } = request
  const isTask = tab === 'task'
  const text = isTask ? task : message
  const put = isTask ? writeTask : writeMessage
  const other = isTask ? message : task
  const source = isTask ? '文字' : '任务要求'
  const included = text === other || text.endsWith('\n\n' + other)
  const tooLong = tab !== 'file' && !item && text.length > textLimit
  const action = item ? '发送作品' : tab === 'file' ? '发送文件' : isTask ? '确认交办任务' : '发送文字'
  const blocked =
    busy ||
    tooLong ||
    (!!request.remoteTask && (!linked?.origin || linked.sourceUnavailable)) ||
    (!item && (tab === 'file' ? !file : !text.trim()))

  useLayoutEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    if (tab === 'file') fileButton.current?.focus()
    else {
      const editor = field.current
      editor?.focus()
      if (editor) editor.setSelectionRange(editor.value.length, editor.value.length)
    }
  }, [tab, text])
  const changeTab = (next: SendMode) => {
    if (useSend.getState().busy || next === tab) return
    setError('')
    moveFocus.current = true
    setTab(next)
  }
  const bring = () => {
    if (useSend.getState().busy || included || !other.trim()) return
    if (text.length + (text ? 2 : 0) + other.length > textLimit) {
      setError('合并后会超过 60,000 字符，请先缩短草稿。两边的内容都已保留。')
      return
    }
    setError('')
    moveFocus.current = true
    put(text ? text + '\n\n' + other : other)
  }
  const send = async () => {
    if (!peer || blocked || useSend.getState().busy || !current()) return
    useSend.setState({ busy: true })
    setError('')
    try {
      const progress = (sent: number, n: number) => showProgress('正在传输 ' + sent + ' / ' + n)
      if (item) {
        showProgress('正在打包作品')
        const { exportStudioItem } = await import('../studio/transfer')
        if (!current()) return
        const bytes = await exportStudioItem(item.id, owner)
        if (!current()) return
        await sendFile(peer, item.title + '.lywork', 'application/zip', bytes, progress)
      } else if (tab === 'file') {
        if (!file || !file.size || file.size > MAX_TRANSFER)
          throw new Error('请选择 1 字节至 16 MB 的文件。')
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (!current()) return
        await sendFile(
          peer,
          file.name,
          file.type || 'application/octet-stream',
          bytes,
          progress,
          request.remoteTask,
        )
      } else if (tab === 'task') {
        await newRemoteTask(peer, task, mode, skill)
        if (!current()) return
        if (request.task?.fromHome && ui().page === 'home' && ui().draft === request.task.text)
          show({ draft: '' })
      } else await sendText(peer, message, request.note?.title)
      if (!current()) return
      toast(item || tab === 'file' ? '已发送给 ' + peer.name : '已加入发送队列 · ' + peer.name)
      closeSend()
    } catch (e) {
      setError(safeError(e))
    } finally {
      if (current()) useSend.setState({ busy: false })
      showProgress('')
    }
  }
  return (
    <Modal
      title={request.remoteTask ? '发文件给原设备' : item ? '发送作品' : '发送到其他设备'}
      hint={request.remoteTask ? '单独发送文件，不会提交给模型或自动执行任务。' : undefined}
      close={closeSend}
      extra="ly-handoff-drafts"
      foot={
        peer ? (
          <button
            className="btn primary"
            type="button"
            disabled={blocked}
            aria-busy={busy}
            onClick={() => void send()}
          >
            {busy ? <Spinner /> : <Send size={16} />}
            {progress || (busy ? '正在发送…' : action)}
          </button>
        ) : undefined
      }
    >
      {!peers.length ? (
        <div className="soft-box stack">
          <p>请先在两端打开「设备接力」并完成配对。</p>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => {
              closeSend()
              go('link')
            }}
          >
            配对设备
          </button>
        </div>
      ) : (
        <div className="form-stack">
          <Field label="接收设备">
            <select
              disabled={!!request.remoteTask || busy}
              value={peer ? peerKey(peer) : ''}
              onChange={(e) => setKey(e.target.value)}
            >
              {!peer && <option value="">请重新选择</option>}
              {peers.map((p) => (
                <option key={peerKey(p)} value={peerKey(p)}>
                  {p.name} · {p.channel === 'account' ? '账号' : '局域网'}
                  {p.online ? '' : ' · 离线'}
                </option>
              ))}
            </select>
          </Field>
          {item ? (
            <div className="soft-box">
              <strong>{item.title}</strong>
              <p>发送可编辑的灵元作品副本。原件会留在本机。</p>
            </div>
          ) : (
            <>
              {request.remoteTask ? (
                <div className="soft-box">
                  <strong>{linked?.title || '原对话不可用'}</strong>
                  <p>将发送完整文件，请检查其中的个人资料。对方可在原对话或「设备接力」中接收。</p>
                </div>
              ) : (
                <div className="switch-tabs" role="group" aria-label="发送方式">
                  {(['text', 'task', 'file'] as const).map((t, i) => (
                    <button
                      key={t}
                      type="button"
                      data-active={t === tab}
                      aria-pressed={t === tab}
                      disabled={busy}
                      onClick={() => changeTab(t)}
                    >
                      {['发文字', '交办任务', '发文件'][i]}
                    </button>
                  ))}
                </div>
              )}
              {tab === 'file' ? (
                <>
                  <input
                    type="file"
                    hidden
                    disabled={busy}
                    ref={picker}
                    onChange={(e) => setFile(e.target.files?.[0])}
                  />
                  <button
                    ref={fileButton}
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => picker.current?.click()}
                  >
                    <Paperclip size={15} />
                    {file ? short(file.name, 26) : '选择 16 MB 内的文件'}
                  </button>
                  {file && (
                    <p className="footnote">
                      {formatBytes(file.size)} · 点击发送后，对方可以另存或用灵元打开副本。
                    </p>
                  )}
                </>
              ) : (
                <div className="ly-handoff-body">
                  <div className="ly-handoff-tip">
                    <small id={description} role="status">
                      {isTask ? '对方可能自动执行并计费。' : '仅发送文字，不会自动执行。'}
                    </small>
                    {!!other.trim() && (
                      <button type="button" disabled={busy || included} onClick={bring}>
                        {included ? '已包含' : text ? '追加' : '带入'}
                        {source}
                      </button>
                    )}
                  </div>
                  <textarea
                    key={tab}
                    ref={field}
                    className="input"
                    rows={isTask ? 4 : 5}
                    aria-label={isTask ? '交办任务要求' : '要发送的文字'}
                    aria-describedby={description}
                    disabled={busy}
                    value={text}
                    onChange={(e) => {
                      setError('')
                      put(e.target.value)
                    }}
                    placeholder={isTask ? '希望另一台设备完成什么？' : '输入要发送的内容'}
                  />
                  {error && (
                    <small className="danger" role="alert">
                      {error}
                    </small>
                  )}
                  {tooLong && (
                    <small className="danger" role="alert">
                      当前草稿超过 60,000 字符，请缩短后再发送。
                    </small>
                  )}
                </div>
              )}
              {tab === 'task' && (
                <>
                  <div className="ly-handoff-settings">
                    <Field label="对方设备的技能">
                      <select disabled={busy} value={skill} onChange={(e) => selectSkill(e.target.value)}>
                        <option value="">通用助手</option>
                        {builtin.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.group} · {s.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="执行模式">
                      <select
                        disabled={busy}
                        value={mode}
                        onChange={(e) => setMode(e.target.value as Mode)}
                      >
                        {Object.entries(modeLabels).map(([k, v]) => (
                          <option value={k} key={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <small className="footnote">
                    使用对方模型，仅发送要求、模式和技能。密钥标记会被隐藏。
                  </small>
                  {peer && !peer.online && (
                    <p className="footnote">该设备暂时离线，恢复连接后再投递。过期的指令不会自动执行。</p>
                  )}
                </>
              )}
            </>
          )}
          {(item || tab === 'file') && errorCaption(error)}
        </div>
      )}
    </Modal>
  )
}

const OfferCards = lazy(() => import('../study/PeerCards').then((m) => ({ default: m.OfferCards })))
const OfferFiles = lazy(() => import('../sync/files/OfferFiles'))
const ApproveShare = lazy(() =>
  import('../sync/renewal/Actions').then((m) => ({ default: m.ApproveShare })),
)
export function RequestInbox() {
  const requests = useHub((s) => s.requests)
  const mobile = useMedia('(max-width: 760px)')
  const [all, showAll] = useState(false)
  const [current, select] = useState<HandOff>()
  const original = useData((s) =>
    current?.thread ? s.threads.find((t) => t.id === current.thread) : undefined,
  )
  const part = current?.part && resolveStep(original, current.part)
  const originSpace = useHub((s) =>
    current?.space ? s.hosts.find((h) => sameLink(h, current.peer, current.space!)) : undefined,
  )
  const project = useData((s) =>
    originSpace ? s.projects.find((p) => p.id === originSpace.project) : undefined,
  )
  const unavailable = !!current?.space && (!project || !!project.done)
  const plan = useActors(original, project?.id).choose(
    part?.step ?? { role: original?.skill || current?.skill },
  )
  const stale = !!current?.part && !part
  const lacksSources = part && missingSources(part.plan, part.step)
  const editPlan =
    stale || lacksSources || (!!part && (plan.missingRole || (!!part.step.binding && !plan.binding)))
  const needsModel =
    !!current && !current.recent && !current.work && !current.files && current.renew === undefined
  const [choosing, choose] = useState(false)
  const target = useHub((s) =>
    current ? s.peers.find((p) => peerKey(p) === peerKey(current.peer)) : undefined,
  )
  const [busy, wait] = useState(false)
  const [issue, problem] = useState('')
  useEffect(() => {
    if ((current?.part || current?.space) && !busy && !requests.some((r) => r.id === current.id)) {
      select(undefined)
      toast('这项请求已结束，请查看最新进度。')
    }
  }, [current, busy, requests])
  if (!requests.length && !current) return null
  const send = async (allow: boolean) => {
    if (!current) return
    wait(true)
    problem('')
    try {
      const tid = await respond(current, allow)
      select(undefined)
      if (tid) openThread(tid)
    } catch (e) {
      problem(safeError(e))
    } finally {
      wait(false)
    }
  }
  function purpose(r: HandOff) {
    if (r.recent) return '请求同步已有任务'
    if (r.renew !== undefined) return '请求重新共享对话'
    if (r.files) return '申请取回文件'
    if (r.work) return r.work.kind === 'study' ? '申请取回学习卡' : '申请取回作品'
    if (r.part) return '执行计划下一步'
    if (r.space) return '新建项目任务'
    if (r.thread) return '继续对话'
    return r.excerpt ? '交接对话' : '新任务'
  }
  const row = (r: HandOff) => (
    <Row
      key={peerKey(r.peer) + '/' + r.id}
      icon={Inbox}
      title={mobile ? purpose(r) : r.peer.name + ' · ' + purpose(r)}
      note={mobile ? short(r.peer.name, 28) + (r.text ? ' · ' + short(r.text, 72) : '') : short(r.text, 72)}
      onClick={() => {
        problem('')
        choose(false)
        select(r)
      }}
    >
      <span className="tag">待接收</span>
    </Row>
  )
  return (
    <section className="group-list request-list" aria-label="待接收的请求">
      {requests[0] && row(requests[0])}{' '}
      {mobile && requests.length > 1 && (
        <button
          className="text-btn ly-request-more"
          type="button"
          aria-expanded={all}
          onClick={() => showAll(!all)}
        >
          {all ? '收起其他请求' : '还有 ' + (requests.length - 1) + ' 项待接收'}
        </button>
      )}
      {(!mobile || all) && requests.slice(1).map(row)}
      {current?.renew !== undefined ? (
        <Suspense fallback={<Spinner />}>
          <ApproveShare key={current.id} request={current} close={() => select(undefined)} />
        </Suspense>
      ) : current?.files ? (
        <Suspense fallback={<Spinner />}>
          <OfferFiles key={current.id} request={current} close={() => select(undefined)} />
        </Suspense>
      ) : current?.work?.kind === 'study' ? (
        <Suspense fallback={<Spinner />}>
          <OfferCards key={current.id} request={current} close={() => select(undefined)} />
        </Suspense>
      ) : current?.recent && choosing && target ? (
        <ShareHistory
          request={current}
          fixed={target}
          close={() => {
            choose(false)
            select(undefined)
          }}
        />
      ) : (
        current && (
          <Modal
            title={'来自 ' + current.peer.name}
            hint={
              when(current.when) +
              ' · ' +
              (current.recent
                ? '请求已有任务'
                : current.work
                  ? '作品分享'
                  : [modeLabels[current.mode], skillById(current.skill)?.name].filter(Boolean).join(' · '))
            }
            close={() => select(undefined)}
            foot={
              <>
                <button className="btn" disabled={busy} onClick={() => void send(false)}>
                  拒绝
                </button>
                <button
                  className="btn primary"
                  disabled={
                    busy ||
                    !!(current.recent && !target?.permission.share) ||
                    (needsModel && (editPlan || unavailable || !plan.binding))
                  }
                  onClick={() => (current.recent ? choose(true) : void send(true))}
                >
                  {busy && <Spinner />}
                  {current.recent ? '选择要同步的任务' : current.work ? '发送可编辑副本' : '在本机执行'}
                </button>
              </>
            }
          >
            <p className="share-message">{current.text}</p>
            {current.space &&
              (project && !unavailable ? (
                <div className="ly-task-price">
                  <small>本机项目 · 对方看到的名称为「{originSpace?.title}」</small>
                  <strong>{project.title}</strong>
                  <span>
                    执行时将带上项目目标。不会自动添加常用资料。生成的对话会按本机设备共享设置同步。
                  </span>
                  {project.goal && (
                    <details className="fold">
                      <summary>核对项目目标</summary>
                      <p className="share-message">{project.goal}</p>
                    </details>
                  )}
                </div>
              ) : (
                <p className="alert-panel">项目已结项或接力已停止，无法执行新任务。</p>
              ))}
            {part && !!part.sources.length && (
              <>
                <p className="alert-panel">
                  执行时会把以下文字副本提交给本机所选模型，回复可能引用原文并同步到配对设备。
                </p>
                <PreviewSources items={part.sources} label="计划指定资料" />
              </>
            )}
            {current.part && (
              <p className="footnote">
                只按本机保存的计划执行上面这一步，不会启动后续步骤或自动附带历史文件。涉及写入与命令仍需另行确认。
              </p>
            )}
            {current.excerpt && (
              <details className="fold">
                <summary>查看接力对话摘录 · {current.excerpt.length.toLocaleString()} 字符</summary>
                <p className="share-message">{current.excerpt}</p>
                <small className="footnote">
                  批准后，摘录作为本轮文字材料提交给下面的模型。未附带原文件。
                </small>
              </details>
            )}
            {needsModel &&
              (plan.binding && !editPlan ? (
                <div className="ly-task-price">
                  <small>执行方案 · {part?.step.binding ? '步骤指定' : applyLabels[plan.source]}</small>
                  <strong>{plan.alias || plan.label}</strong>
                  <span>
                    {plan.alias && plan.label + ' · '}
                    {plan.binding.route.protocol}
                  </span>
                  {part && <span>执行技能 · {plan.roleName}</span>}
                </div>
              ) : (
                <div className="ly-task-price">
                  <strong>
                    {stale
                      ? '原计划已变化，请刷新后核对。'
                      : lacksSources
                        ? '请重新选择原计划的材料。'
                        : plan.problem || '本机尚未选择模型方案'}
                  </strong>
                  <button
                    className="text-btn"
                    onClick={() => {
                      select(undefined)
                      if (original && !original.origin) {
                        openThread(original.id)
                        if (!editPlan) show({ activeDialog: 'route' })
                      } else go('models')
                    }}
                  >
                    {editPlan ? '核对原计划' : '选择可用方案'}
                  </button>
                </div>
              ))}
            <p className="footnote">
              {current.recent
                ? target?.permission.share
                  ? '由你选择对话。不会提交模型请求，也不会附上原始文件。'
                  : '这台设备没有共享权限或当前未连接。'
                : current.work
                  ? '发送当前版本的完整作品，包括其中的批注和可编辑内容。接收端可独立保存，发送后不会自动更新。'
                  : '本次任务按本机使用的方案计费。请确认请求来自你信任的设备。'}
            </p>
            {errorCaption(issue)}
          </Modal>
        )
      )}
    </section>
  )
}
async function saveOrOpen(item: InboxItem, open = false) {
  const owner = scope()
  const bytes = await openReceivedFile(item)
  if (open) await openDelivered(owner, item.filename || '灵元文件', item.mime, bytes)
  else await platform.saveFile(item.filename || '灵元文件', item.mime || 'application/octet-stream', bytes)
}
export function InboxPanel() {
  const { inbox, outgoing, status, inFlight } = useHub()
  const [selected, select] = useState<InboxItem>()
  const [discard, askDiscard] = useState(false)
  const target = useData((s) =>
    selected?.thread
      ? s.threads.find((t) => t.id === selected.thread && !t.private && !t.origin)
      : undefined,
  )
  const [reading, read] = useState(false)
  const [problem, issue] = useState('')
  const proceed = async (item: InboxItem, open = false) => {
    if (reading) return
    read(true)
    issue('')
    try {
      await saveOrOpen(item, open)
      if (open) select(undefined)
    } catch (e) {
      issue(safeError(e))
    } finally {
      read(false)
    }
  }
  return (
    <>
      {!!outgoing.length && (
        <details className="fold">
          <summary>
            待发送 {outgoing.length} 条 {status && ' · ' + status}
          </summary>
          <div>
            <button className="btn sm" onClick={() => void retryPending().catch(warn)}>
              重试发送
            </button>
            {outgoing.map((v) => (
              <Row
                key={v.wire.id}
                title={v.peer.name}
                note={
                  inFlight === v.wire.id
                    ? '正在发送，等待送达'
                    : v.failed || (v.uncertain ? '暂未确认送达' : when(v.wire.time))
                }
              >
                {inFlight === v.wire.id ? (
                  <Spinner />
                ) : (
                  <IconButton
                    icon={X}
                    label={v.uncertain ? '停止重试' : '取消发送'}
                    onClick={() => void clearPending(v.wire.id).catch(warn)}
                  />
                )}
              </Row>
            ))}
          </div>
        </details>
      )}
      {inbox.length > 0 && (
        <ReceiptList
          items={inbox}
          inspect={(item) => {
            issue('')
            select(item)
          }}
        />
      )}
      {selected && (
        <Modal
          title={selected.title}
          hint={'来自 ' + selected.peer.name}
          close={() => {
            if (!reading) select(undefined)
          }}
          foot={
            <>
              <IconButton
                label="删除本机记录"
                icon={Trash2}
                disabled={reading}
                onClick={() => askDiscard(true)}
              />
              {selected.filename ? (
                <>
                  <button className="btn" disabled={reading} onClick={() => void proceed(selected)}>
                    <Download size={15} />
                    另存为
                  </button>
                  <button
                    className="btn primary"
                    disabled={reading}
                    onClick={() => void proceed(selected, true)}
                  >
                    {reading && <Spinner />}
                    {selected.filename.toLowerCase().endsWith('.lywork') ? '导入作品' : '用灵元打开'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="btn"
                    onClick={() =>
                      void copyText(selected.text)
                        .then(() => toast('已复制'))
                        .catch(warn)
                    }
                  >
                    复制
                  </button>
                  <button
                    className="btn primary"
                    onClick={() => {
                      newChat(selected.text)
                      if (selected.excerpt) show({ localOnly: true })
                    }}
                  >
                    {selected.excerpt ? '放入仅本机草稿' : '带入对话'}
                  </button>
                </>
              )}
            </>
          }
        >
          <div className="share-message">
            {selected.filename ? formatBytes(selected.size || 0) : selected.text}
          </div>
          {discard && (
            <Confirm
              title="删除这条接收记录？"
              action="删除"
              danger
              close={() => askDiscard(false)}
              confirm={async () => {
                await removeReceived(selected)
                select(undefined)
              }}
            >
              {selected.filename
                ? '接收的文件副本也会从此设备移除，请先另存需要的文件。'
                : '此操作无法撤销。'}
              不影响对方的原件和已另存的内容。
            </Confirm>
          )}
          {target && (
            <button
              className="text-btn"
              onClick={() => {
                select(undefined)
                openThread(target.id)
              }}
            >
              回到对话 · {short(target.title, 24)}
            </button>
          )}
          {!selected.filename && (
            <button
              className="text-btn"
              onClick={() => {
                select(undefined)
                intake([], selected.text, true)
              }}
            >
              保存为笔记或打开为文稿
            </button>
          )}
          {errorCaption(problem)}
        </Modal>
      )}
    </>
  )
}

export function AccessRows({
  peer,
  shareOnly = false,
  connection,
}: {
  peer: Peer
  shareOnly?: boolean
  connection?: ReactNode
}) {
  const shared = useData((s) => s.syncConversations)
  const [access, setAccess] = useState<'autoStart' | 'review' | 'recent'>()
  const [askHistory, setHistory] = useState(false)
  const toggle = (key: 'autoStart' | 'review' | 'recent', value: boolean) => {
    if (value) setAccess(key)
    else void setPermission(peer, { [key]: false }).catch(warn)
  }
  const enabled = shared && peer.permission.share
  const summary = [
    enabled ? '共享对话' : '未共享对话',
    enabled && peer.permission.recent && '可取回',
    peer.permission.autoStart && '允许自动执行',
    peer.permission.review && '对方可审核',
  ].filter((label): label is string => !!label)
  const settings = (
    <>
      {connection}
      <Row
        title="同步本机对话和进度"
        note={shared ? '仅分享新对话与后续更新，不含原始附件。' : '本机任务接力已关闭，设备偏好暂不生效。'}
      >
        <Toggle
          value={peer.permission.share}
          onChange={(share) => void setPermission(peer, { share }).catch(warn)}
          label="共享本机任务"
        />
      </Row>
      {!shareOnly && (
        <>
          <Row
            title="允许按需取回最近任务"
            note="对方可取回最近 20 条本机可共享对话。关闭时，每次请求都需在这里选取。"
          >
            <Toggle
              label="允许取回最近任务"
              disabled={!peer.permission.share || !shared}
              value={!!peer.permission.recent}
              onChange={(v) => toggle('recent', v)}
            />
          </Row>
          <Row title="自动接收执行请求" note="对方可以使用此设备选中的模型，可能产生费用。">
            <Toggle
              value={peer.permission.autoStart}
              onChange={(value) => toggle('autoStart', value)}
              label="允许自动执行"
            />
          </Row>
          <Row title="允许对方审核操作" note="发送待批准的文件差异或命令，并接受确认。">
            <Toggle
              value={peer.permission.review}
              onChange={(value) => toggle('review', value)}
              label="允许审核操作"
            />
          </Row>
        </>
      )}
      <QuickTarget peer={peer} />
    </>
  )
  const actions = (
    <div className="link-row wrap ly-connection-actions">
      <button className="btn sm" onClick={() => beginSend({ peer: peerKey(peer) })}>
        <Send size={14} />
        发送或交办
      </button>
      <LinkCheck key={peerKey(peer)} peer={peer} />
      <button
        className="text-btn"
        aria-label="选择同步任务"
        disabled={!shared || !peer.permission.share}
        onClick={() => setHistory(true)}
      >
        <History size={15} />
        {isAndroid ? '同步任务' : '选择同步任务'}
      </button>
    </div>
  )
  return (
    <>
      {isAndroid ? (
        <>
          {enabled && <DeviceTasks peer={peer} />}
          {actions}
          <details className="ly-permission-details">
            <summary>
              <strong>连接与权限</strong>
              <small>
                {summary.map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </small>
            </summary>
            {settings}
          </details>
        </>
      ) : (
        <>
          {settings}
          {actions}
        </>
      )}
      {access && (
        <Confirm
          title={
            access === 'recent'
              ? '允许对方取回已有任务？'
              : access === 'review'
                ? '允许在另一台设备上审核操作？'
                : '允许在本机自动执行远端请求？'
          }
          action="允许"
          close={() => setAccess(undefined)}
          confirm={() => setPermission(peer, { [access]: true })}
        >
          仅对「{peer.name}」的这一次设备配对生效。
          {access === 'recent'
            ? '对方主动请求后，灵元会直接发送最近的本机可共享对话，并允许阅读较早消息。仅本机、已归档和其他设备的任务不会被选中。原始附件不会自动发送。'
            : access === 'review'
              ? '这台设备可以代你同意文件写入或命令，确认前请核对设备身份。'
              : '新请求可能立即使用模型额度。需要写入或执行命令时仍须单独确认。'}
        </Confirm>
      )}
      {askHistory && <ShareHistory fixed={peer} close={() => setHistory(false)} />}
    </>
  )
}

export function CloudLink() {
  const { snapshot } = useAccount(),
    profile = snapshot?.profile
  const { busy, cloud, online, problem, name, lastSync, peers } = useHub()
  const enabled = useData((s) => s.sync)
  const [label, edit] = useState<string>()
  const [action, setAction] = useState<{
    device: CloudDevice
    type: 'invite' | 'answer' | 'remove'
    inviteId?: string
  }>()
  const [confirm, ask] = useState(false)
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    setWaiting(true)
    try {
      await fn()
      setAction(undefined)
      ask(false)
    } catch (e) {
      setError(safeError(e))
    } finally {
      setWaiting(false)
    }
  }
  const removeHere = profile && enabled && cloud && (
    <button className="text-btn" onClick={() => ask(true)}>
      从账号中移除此设备
    </button>
  )
  const privacy = (
    <p className="footnote">
      两端均需运行灵元才能实时同步。对话及文件由设备加密后转发，未接收消息最多暂存 7
      天。服务器可以看到设备名、配对关系和传输时间。关闭账号连接会暂停同步，解除配对会清理待转发的内容。已接收的本机副本保留。
    </p>
  )
  const pairAction = async (allow: boolean) => {
    if (!action) return
    const { type, device: d, inviteId } = action
    if (type === 'remove') await forgetDevice(d.id)
    else if (type === 'invite') await inviteCloud(d.id, d.publicKey)
    else await answerCloud(inviteId!, allow, d.publicKey)
  }
  return (
    <>
      {!profile ? (
        <div className="soft-box stack">
          <strong>跨网络连接设备</strong>
          <p>两端登录同一账号，开启账号连接后核对校验码。同一网络下可直接用局域网配对。</p>
          <button className="btn primary" onClick={() => show({ activeDialog: 'login' })}>
            登录灵元
          </button>
        </div>
      ) : !enabled ? (
        <div className="soft-box stack">
          <strong>登录同一账号，跨网络继续对话</strong>
          <p>新对话和进度会加密同步，允许对方回复或停止。未接收消息最多暂存 7 天。首次接收任务需确认。</p>
          <Field label="本机名称">
            <input value={label ?? name} maxLength={48} onChange={(e) => edit(e.target.value)} />
          </Field>
          <button
            className="btn primary"
            disabled={waiting || !(label ?? name).trim()}
            onClick={() => void run(() => setCloudEnabled(true, label ?? name))}
          >
            开启账号连接
          </button>
        </div>
      ) : (
        <>
          <div className="group-list">
            <Row
              icon={online ? Cloud : CloudOff}
              title={name || '当前设备'}
              note={
                busy
                  ? '连接中…'
                  : online
                    ? '已连接 · ' + profile.username + ' · ' + when(lastSync || Date.now())
                    : '等待网络连接'
              }
            >
              <IconButton
                icon={RefreshCw}
                label="刷新设备"
                disabled={waiting || busy}
                onClick={() => void run(() => pollCloud())}
              />
              <Toggle
                value={enabled}
                label="账号连接"
                onChange={(v) => void run(() => setCloudEnabled(v))}
              />
            </Row>
          </div>
          {errorCaption(problem)}
          {cloud && (
            <>
              <h2 className="section-title">同一账号下的设备</h2>
              {cloud.devices.filter((d) => d.id !== cloud.selfId).length === 0 && (
                <div className="soft-box">
                  <p>
                    在另一台设备上用「{profile.username}」登录，进入「设备接力 →
                    灵元账号」，开启账号连接。这里会自动显示该设备。
                  </p>
                </div>
              )}
              {cloud.devices
                .filter((d) => d.id !== cloud.selfId)
                .map((d) => {
                  const invitation = cloud.invites.find((i) => i.from === d.id || i.to === d.id)
                  const incoming = invitation?.to === cloud.selfId
                  const peer =
                    d.trusted && d.linked && d.linkId
                      ? peers.find(
                          (p) => p.channel === 'account' && p.device === d.id && p.linkId === d.linkId,
                        )
                      : undefined
                  return (
                    <div key={d.linkId || d.id} className="group-list">
                      <Row
                        icon={d.platform === 'android' ? Smartphone : Laptop}
                        title={d.name}
                        note={
                          (online && (peer?.online || Date.now() - d.lastSeen * 1000 < 50000)
                            ? '在线'
                            : '上次在线 ' + when(d.lastSeen * 1000)) +
                          ' · ' +
                          (d.trusted ? '已配对' : d.linked ? '身份需要重新核对' : '未配对')
                        }
                      >
                        {d.linked ? (
                          <IconButton
                            icon={Unlink}
                            label="解除配对"
                            onClick={() => setAction({ type: 'remove', device: d })}
                          />
                        ) : incoming ? (
                          <button
                            className="btn primary sm"
                            onClick={() =>
                              setAction({ device: d, type: 'answer', inviteId: invitation?.id })
                            }
                          >
                            核对邀请
                          </button>
                        ) : invitation ? (
                          <span className="tag">等待确认</span>
                        ) : (
                          <button
                            className="btn sm"
                            onClick={() => setAction({ device: d, type: 'invite' })}
                          >
                            配对
                          </button>
                        )}
                      </Row>
                      {(inviteActive(invitation) || (peer && !isAndroid)) && (
                        <div className="link-row">
                          <small className="muted">双端校验码</small>
                          <code>{d.code}</code>
                        </div>
                      )}
                      {peer && (
                        <AccessRows
                          peer={peer}
                          connection={
                            isAndroid && d.code && !inviteActive(invitation) ? (
                              <div className="link-row">
                                <small className="muted">双端校验码</small>
                                <code>{d.code}</code>
                              </div>
                            ) : undefined
                          }
                        />
                      )}
                    </div>
                  )
                })}
              {!isAndroid && removeHere}
            </>
          )}
        </>
      )}
      {!action && !confirm && errorCaption(error)}
      {isAndroid ? (
        <details className="ly-link-fold">
          <summary>
            {removeHere ? '账号连接与管理' : '账号连接说明'}
            <small>加密转发与隐私</small>
          </summary>
          {privacy}
          {removeHere}
        </details>
      ) : (
        privacy
      )}
      {action && (
        <Modal
          title={
            action.type === 'remove'
              ? '解除配对'
              : action.type === 'answer'
                ? '确认配对请求'
                : '连接另一台设备'
          }
          small
          close={() => setAction(undefined)}
          foot={
            <>
              {action.type === 'answer' && (
                <button
                  className="btn"
                  disabled={waiting}
                  onClick={() => void run(() => pairAction(false))}
                >
                  拒绝
                </button>
              )}
              <button
                className="btn primary"
                disabled={waiting}
                onClick={() => void run(() => pairAction(true))}
              >
                {waiting && <Spinner />}
                {action.type === 'remove'
                  ? '解除配对'
                  : action.type === 'answer'
                    ? '数字一致，确认'
                    : '发出邀请'}
              </button>
            </>
          }
        >
          <div className="stack">
            <strong>{action.device.name}</strong>
            {action.type === 'remove' ? (
              <p>停止与此设备的接力。待转发消息一并删除。</p>
            ) : (
              <>
                <p>
                  请在两端核对下方校验码。配对成功后会同步新对话、任务状态，允许回复或停止。文件修改与命令审核需另行开启。
                </p>
                <code className="pair-code">{action.device.code}</code>
                <details className="fold">
                  <summary>完整指纹</summary>
                  <div>{action.device.fingerprint}</div>
                </details>
              </>
            )}
            {errorCaption(error)}
          </div>
        </Modal>
      )}
      {confirm && (
        <Confirm title="移除此设备？" action="移除" danger close={() => ask(false)} confirm={removeDevice}>
          断开账号下本机所有配对并删除本机设备凭据。原有对话和文稿仍可查看。{error}
        </Confirm>
      )}
    </>
  )
}
function inviteActive(invite?: unknown) {
  return !!invite
}

import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  MessageCirclePlus,
  MessagesSquare,
  Pause,
  Plus,
  Quote as QuoteIcon,
  Square,
  X,
} from 'lucide-react'
import { safeError, show, useData, useUI, useStoreStatus } from '../core/app'
import { useAccount } from '../core/models'
import { selectConversation, useConversationModel } from '../core/conversation-model'
import { effectiveThinking } from '../engine/effort'
import { IconButton, Spinner } from '../ui/primitives'
import { isAndroid } from '../platform'
import { Answer, copy, selectedText, type SelectionText } from './Answer'
import { Promote, Quote, Topics } from './Dialogs'
import { Scope, preview, scopeText, type Submission } from './Scope'
import { busy, roomFor } from './session'
import {
  canResume,
  displayState,
  empty,
  latest,
  titleOf,
  usageInfo,
  type Props,
  type Seed,
  type Turn,
} from './model'
import './side-chat.css'

type Panel = 'scope' | 'resume' | 'topics' | 'save' | { text: string }

const TurnView = memo(function TurnView({ turn }: { turn: Turn }) {
  const executing = turn.state === 'running'
  const tokens = usageInfo(turn)
  const usage = turn.usage
  const note =
    usage && usage.coverage !== 'unknown'
      ? '输入 ' + usage.input + '，输出 ' + usage.output + '，共 ' + usage.total + ' Token'
      : ''
  return (
    <article className="lyscx-turn">
      <div className="lyscx-ask">
        {!!turn.clip && (
          <details>
            <summary>参考文字 · {turn.clip.text.length.toLocaleString('zh-CN')} 字符</summary>
            <p className="lyscx-plain">{turn.clip.text}</p>
          </details>
        )}
        <p className="lyscx-plain">{turn.question}</p>
      </div>
      <div className="lyscx-answer">
        <div className="lyscx-meta" aria-live="polite">
          <b title={turn.bindingName}>{turn.model}</b>
          {executing ? (
            <span>
              <Spinner />
              回答中
            </span>
          ) : (
            <>
              {turn.state !== 'done' && <span className="lyscx-alert">{displayState(turn)}</span>}
              <span title={note}>{tokens}</span>
            </>
          )}
        </div>
        {turn.reply && (
          <div data-side-reply={turn.id} className="lyscx-markdown">
            <Answer text={turn.reply} />
          </div>
        )}
        {turn.error && (
          <div className="lyscx-alert" role="alert">
            {turn.error}
          </div>
        )}
        {!executing && (
          <details className="lyscx-turn-info">
            <summary>本轮详情</summary>
            <p>
              {turn.bindingName} · {turn.model}
            </p>
            <p>
              问题{turn.clip ? ' · 附选段' : ''}
              {turn.follows ? ' · 附上次未完成的问答' : ''} · 侧聊前文 {turn.sentHistory} 轮
              {turn.omitted ? '，受容量限制略去 ' + turn.omitted + ' 轮' : ''}
            </p>
            <p>
              {note || tokens}
              {turn.ended ? ' · ' + (Math.max(0, turn.ended - turn.started) / 1000).toFixed(1) + ' 秒' : ''}
            </p>
          </details>
        )}
      </div>
    </article>
  )
})

export default function SideChat(props: Props) {
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const tid = props.thread?.id
  const here = useUI((s) => s.page === 'thread' && s.thread === tid)
  const exists = useData((s) => s.threads.some((t) => t.id === tid && !t.origin))
  if (!owner || !exists || !here || !props.thread || props.thread.origin)
    return (
      <div className="lyscx-empty">
        <p>请在原设备的本机对话中打开侧聊。</p>
        <button type="button" className="text-btn" onClick={props.close}>
          关闭
        </button>
      </div>
    )
  return <Session key={owner + '/' + tid} owner={owner} {...props} />
}

function Session({ owner, thread, narrow, seed, consumed, close, toChat }: Props & { owner: string }) {
  const [room] = useState(() => roomFor(owner, thread.id))
  const state = useSyncExternalStore(room.subscribe, room.get)
  const topic = room.current()
  const running = busy(topic)
  const last = latest(topic)
  const plan = useConversationModel(thread)
  const binding = plan.binding
  const authBusy = useAccount((s) => !!s.signingOut || !!s.authBusy)
  const override = useUI((s) => s.effort)
  const defaultThinking = useData((s) => s.thinking)
  const effort = effectiveThinking(binding?.route, override ?? thread.effort ?? defaultThinking)
  const next = useMemo(() => (running ? {} : preview(topic, binding)), [topic, binding, running])
  const [panel, showPanel] = useState<Panel>()
  const [selected, highlight] = useState<SelectionText>()
  const choice =
    selected && topic.turns.some((t) => t.id === selected.id && t.state !== 'running')
      ? selected
      : undefined
  const [warning, report] = useState('')
  const [away, mark] = useState(false)
  const active = useRef(true)
  const initial = useRef<Seed | undefined>(undefined)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const sticky = useRef(true)
  const previous = useRef('')
  const closeModal = () => showPanel(undefined)
  const ask = () => requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
  const bottom = () => {
    sticky.current = true
    if (list.current) list.current.scrollTop = list.current.scrollHeight
    mark(false)
  }
  function act(task: () => void) {
    try {
      report('')
      task()
    } catch (e) {
      report(safeError(e))
    }
  }
  useLayoutEffect(() => {
    active.current = true
    const frame = requestAnimationFrame(() => {
      if (
        !isAndroid &&
        field.current?.clientWidth &&
        !document.querySelector('dialog[open]') &&
        window.innerWidth > 945
      )
        field.current.focus({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(frame)
      active.current = false
      room.detach()
    }
  }, [room])
  useLayoutEffect(() => {
    if (seed && initial.current?.entry === seed.entry && seed.text === initial.current?.text) return
    initial.current = seed
    if (seed) {
      act(() => {
        room.open(seed)
        closeModal()
      })
      consumed?.()
    }
  }, [room, seed?.entry, seed?.text])
  useLayoutEffect(() => {
    if (previous.current !== topic.id) {
      previous.current = topic.id
      bottom()
      highlight(undefined)
    } else if (sticky.current && !selectedText(list.current)) bottom()
  }, [topic.id, last?.id, last?.reply, last?.state])
  useLayoutEffect(() => {
    const input = field.current
    if (!input) return
    input.style.height = '0px'
    input.style.height = Math.max(39, Math.min(146, input.scrollHeight + 3)) + 'px'
  }, [topic.draft, topic.id, narrow])
  useEffect(() => {
    let tick = 0
    const box = list.current
    const update = () => {
      cancelAnimationFrame(tick)
      tick = requestAnimationFrame(() => {
        const current = selectedText(list.current)
        highlight((old) =>
          old?.id === current?.id &&
          old?.text === current?.text &&
          old?.dock === current?.dock &&
          old?.top === current?.top
            ? old
            : current,
        )
      })
    }
    document.addEventListener('selectionchange', update)
    const moved = () => {
      if (!window.getSelection()?.isCollapsed) update()
    }
    box?.addEventListener('scroll', moved, { passive: true })
    window.addEventListener('resize', moved)
    return () => {
      cancelAnimationFrame(tick)
      document.removeEventListener('selectionchange', update)
      box?.removeEventListener('scroll', moved)
      window.removeEventListener('resize', moved)
    }
  }, [])
  function releaseSelection() {
    if (selectedText(list.current)) window.getSelection()?.removeAllRanges()
    highlight(undefined)
  }
  function send(value: Submission) {
    report('')
    sticky.current = true
    void room.send(value.topic, value.plan, value.binding, effort).catch((e) => {
      if (active.current) report(safeError(e))
    })
  }
  function submit() {
    if (running || !binding || authBusy || !next.value) return
    send({ topic, plan: next.value, binding })
  }
  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.altKey ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      running
    )
      return
    if ((narrow || isAndroid) && !event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    event.stopPropagation()
    submit()
  }
  function newTopic(text?: string) {
    act(() => {
      room.startTopic(text ? { text } : undefined)
      closeModal()
      ask()
    })
  }
  function openPlan() {
    if (selectConversation(thread, thread.project)) show({ activeDialog: 'route' })
  }
  const hasAnswer = topic.turns.some((t) => !!t.reply.trim())
  const source = topic.clip
  return (
    <section className="lyscx" aria-label="侧聊" data-narrow={narrow}>
      <header className="lyscx-header">
        <button
          type="button"
          className="lyscx-switch"
          aria-label="管理侧聊话题"
          disabled={running}
          title={titleOf(topic)}
          onClick={() => showPanel('topics')}
        >
          <MessagesSquare size={18} />
          <b>{topic.turns.length ? titleOf(topic) : topic.clip ? '选段追问' : '临时话题'}</b>
          {state.topics.length > 1 && <small>{state.topics.length}</small>}
          <ChevronDown size={14} />
        </button>
        <IconButton
          icon={Plus}
          size={17}
          label="新话题"
          disabled={running || empty(topic)}
          onClick={() => newTopic()}
        />
        <button
          className="lyscx-save"
          type="button"
          aria-label="另存为新对话"
          title="另存为新对话 · 临时话题在退出时清空"
          disabled={running || !hasAnswer}
          onClick={() => showPanel('save')}
        >
          <MessageCirclePlus size={16} />
          另存
        </button>
        {!narrow && <IconButton icon={X} label="关闭侧聊" onClick={close} />}
      </header>
      {!topic.turns.length && (
        <div className="lyscx-lifetime">临时话题会在退出应用后清空，可另存为对话。</div>
      )}
      <div className="lyscx-body">
        <div
          className="lyscx-scroll"
          ref={list}
          onScroll={(e) => {
            const box = e.currentTarget
            const pinned = box.scrollHeight - box.clientHeight - box.scrollTop < 50
            sticky.current = pinned
            mark(!pinned)
          }}
        >
          {!topic.turns.length && (
            <div className="lyscx-empty">
              {source && topic.useClip ? (
                <>
                  <QuoteIcon size={19} />
                  <p>围绕选段提问</p>
                </>
              ) : (
                <>
                  <MessagesSquare size={22} />
                  <p>单独讨论一个问题</p>
                </>
              )}
              <small>仅发问题和选段，按当前方案计费。</small>
            </div>
          )}
          {topic.turns.map((turn) => (
            <div key={turn.id} className="lyscx-group">
              <TurnView turn={turn} />
              {turn.state !== 'running' && (
                <div className="lyscx-actions" data-selected={choice?.id === turn.id}>
                  {!!turn.reply.trim() && (
                    <>
                      <IconButton icon={Copy} size={15} label="复制回答" onClick={() => copy(turn.reply)} />
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => showPanel({ text: turn.reply })}
                      >
                        <QuoteIcon size={14} />
                        引用到主草稿
                      </button>
                    </>
                  )}
                  {last === turn && canResume(turn) && (
                    <button
                      className="text-btn"
                      type="button"
                      disabled={running || !binding || authBusy}
                      onClick={() => showPanel('resume')}
                    >
                      继续回答
                    </button>
                  )}
                  {!running && turn.state !== 'done' && !turn.follows && !topic.draft && (
                    <button
                      className="text-btn"
                      type="button"
                      onClick={() =>
                        act(() => {
                          room.edit(topic.id, { draft: turn.question })
                          ask()
                        })
                      }
                    >
                      重填问题
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        {choice ? (
          <div
            className="lyscx-cliptools"
            role="group"
            aria-label="选段操作"
            data-dock={choice.top === undefined ? choice.dock : undefined}
            style={{ top: choice.top }}
            onPointerDown={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') releaseSelection()
            }}
          >
            <IconButton icon={Copy} size={15} label="复制选段" onClick={() => copy(choice.text)} />
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                releaseSelection()
                showPanel({ text: choice.text })
              }}
            >
              <QuoteIcon size={14} />
              引用选段
            </button>
            <button
              type="button"
              className="text-btn"
              disabled={running}
              onClick={() => {
                releaseSelection()
                newTopic(choice.text)
              }}
            >
              新话题追问
            </button>
            <IconButton icon={X} size={15} label="取消选区" onClick={releaseSelection} />
          </div>
        ) : (
          away && (
            <button className="lyscx-latest" type="button" onClick={bottom}>
              <ArrowDown size={14} />
              最新
            </button>
          )
        )}
      </div>
      <div className="lyscx-compose">
        {(warning || next.error) && (
          <div role="alert" className="lyscx-alert">
            {warning || next.error}
            {!!warning && <IconButton label="收起提示" icon={X} size={14} onClick={() => report('')} />}
          </div>
        )}
        {!running && source && topic.useClip && (
          <div className="lyscx-pin">
            <button type="button" title="核对参考文字" onClick={() => showPanel('scope')}>
              <QuoteIcon size={14} />
              <span>{source.text}</span>
            </button>
            <IconButton
              icon={X}
              size={14}
              label="不带入此片段"
              onClick={() => act(() => room.edit(topic.id, { useClip: false }))}
            />
          </div>
        )}
        {!running && (
          <button
            className="lyscx-scope"
            type="button"
            aria-label="核对发送范围"
            onClick={() => showPanel('scope')}
          >
            <b>发送范围</b>
            <span>{scopeText(topic, next.value)}</span>
            <ChevronRight size={14} />
          </button>
        )}
        {!!next.value?.omitted && (
          <p className="lyscx-alert">受容量限制，最早 {next.value.omitted} 轮不会发送。</p>
        )}
        {running && <div className="lyscx-run-note">关闭面板会暂停当前侧聊。</div>}
        <div className="lyscx-editor">
          <textarea
            ref={field}
            aria-label="侧聊问题"
            placeholder={running ? '可以先写下一个问题' : '输入侧聊问题'}
            rows={1}
            value={topic.draft}
            onChange={(e) => act(() => room.edit(topic.id, { draft: e.target.value }))}
            onKeyDown={key}
          />
          <div className="lyscx-controls">
            <button
              className="lyscx-model"
              type="button"
              disabled={running || authBusy}
              title={binding ? binding.name + ' · ' + binding.route.model : plan.problem || '选择模型方案'}
              aria-label="当前对话模型方案"
              onClick={openPlan}
            >
              <span>
                {binding
                  ? binding.name.includes(binding.route.model)
                    ? binding.name
                    : binding.name + ' · ' + binding.route.model
                  : plan.problem || '选择模型'}
              </span>
              <ChevronDown size={13} />
            </button>
            {running ? (
              <>
                <button type="button" className="btn sm" onClick={() => room.stop('paused')}>
                  <Pause size={14} />
                  暂停
                </button>
                <button type="button" className="btn sm" onClick={() => room.stop('stopped')}>
                  <Square size={12} />
                  停止
                </button>
              </>
            ) : (
              <button
                className="lyscx-send"
                aria-label="发送侧聊"
                title="发送侧聊"
                disabled={!binding || authBusy || !next.value}
                onClick={submit}
                type="button"
              >
                {narrow ? (
                  <ArrowUp size={17} />
                ) : (
                  <>
                    <CornerDownLeft size={14} />
                    发送
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
      {panel &&
        createPortal(
          panel === 'topics' ? (
            <Topics room={room} state={state} close={closeModal} />
          ) : panel === 'scope' || panel === 'resume' ? (
            <Scope
              room={room}
              topic={topic}
              binding={binding}
              resume={panel === 'resume'}
              close={closeModal}
              submit={send}
            />
          ) : panel === 'save' ? (
            <Promote room={room} topic={topic} close={closeModal} leave={close} />
          ) : (
            <Quote room={room} topic={topic.id} text={panel.text} close={closeModal} toChat={toChat} />
          ),
          document.body,
        )}
    </section>
  )
}

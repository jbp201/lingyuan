import { lazy, Suspense, useState, type ReactNode } from 'react'
import { AlertCircle, ChevronDown, Copy } from 'lucide-react'
import { show, toast, useUI, useData, warn } from '../core/app'
import { useConversationModel } from '../core/conversation-model'
import { textRetry } from '../core/runner'
import { useComputer } from '../computer/session'
import { copyText } from '../core/clipboard'
import type { Thread, ChatEntry, Binding } from '../core/types'
import { failureGuide, type RunFailure } from '../engine/failures'
import { inspectContext } from './ContextPanel'
import { requestModel } from './model-request'
import { firstProblem } from './operation-copy'
import './turn-problem.css'

const Usage = lazy(() => import('./TaskUsage'))
const ModelSettings = lazy(() => import('./ModelSettings'))

function AdjustLimits({ thread, entry }: { thread: Thread; entry: ChatEntry }) {
  const i = thread.entries.findIndex((m) => m.id === entry.id)
  const prior = i > 0 ? thread.entries[i - 1] : undefined
  const binding = useData((s) =>
    prior?.role === 'user' ? s.bindings.find((b) => b.id === prior.bindingId) : undefined,
  )
  const [editing, edit] = useState<Binding>()
  if (!binding || thread.origin || entry.contextForeign || prior?.sentBy || prior?.origin) return null
  return (
    <>
      <button type="button" onClick={() => edit(binding)}>
        调整模型上限
      </button>
      {editing && (
        <Suspense fallback={null}>
          <ModelSettings
            model={editing}
            close={() => edit(undefined)}
            suggestion={entry.failure?.suggestedOutput}
          />
        </Suspense>
      )}
    </>
  )
}

// Navigation is deliberately local to this message. Focusing a card does
// not approve, open, repeat or send its contents.
function locate(from: HTMLElement, selector: string) {
  const target = from.closest('.agent-msg')?.querySelector<HTMLElement>(selector)
  if (!target) return toast('未找到本条回复的对应记录。', 'alert')
  const group = target.closest<HTMLDetailsElement>('details.ly-action-trace')
  if (group) group.open = true
  const step = target.closest<HTMLDetailsElement>('details.tool-call')
  if (step) step.open = true
  requestAnimationFrame(() => {
    if (!target.isConnected) return
    target.focus({ preventScroll: true })
    if (document.activeElement === target) {
      target.setAttribute('data-ly-located', '')
      target.addEventListener('blur', () => target.removeAttribute('data-ly-located'), { once: true })
    }
    target.scrollIntoView({ block: 'center', inline: 'nearest' })
  })
}
const date = (value: number) =>
  new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
const diagnostics = (problem: RunFailure) =>
  [
    problem.http ? 'HTTP ' + problem.http : '',
    problem.code,
    problem.request ? '请求编号 ' + problem.request : '',
  ]
    .filter(Boolean)
    .join(' · ')

function RetryActions({ thread, entry }: { thread: Thread; entry: ChatEntry }) {
  const { binding } = useConversationModel(thread)
  const idle = useUI(
    (s) => !s.draft && !s.attachments.length && !s.activeDialog && (!s.web || s.web === 'off'),
  )
  useComputer((s) => s.status)
  const original = idle && binding && textRetry(thread, entry, 'original')
  const retry = idle && binding && textRetry(thread, entry, 'light')
  if (!retry && !original) return null
  return (
    <div className="ly-problem-retry">
      {original && (
        <button type="button" onClick={() => void original().catch(warn)}>
          按原方案重试
        </button>
      )}
      {retry && (
        <button type="button" onClick={() => void retry().catch(warn)}>
          用轻量重发
        </button>
      )}
      <span>
        {original && '原方案保留模型和思考档位。'}
        {retry && '轻量仅本次生效。'}重发会再次使用模型额度。
      </span>
    </div>
  )
}

export default function TurnProblem({
  thread,
  entry,
  code,
  restore,
  children,
}: {
  thread: Thread
  entry: ChatEntry
  code: boolean
  restore?: () => void
  children?: ReactNode
}) {
  const [usage, view] = useState(false)
  const issue = entry.failure!
  const guide = failureGuide[issue.kind]
  if (!guide || thread.origin) return <p className="footnote">{entry.error}</p>
  const action = 'action' in guide ? guide.action : undefined
  const attempted = issue.during === 'model'
  const problem = firstProblem(entry)
  const retry = issue.retryAt
  const diagnosticsText = diagnostics(issue)
  const info = issue.detail && issue.detail !== entry.error ? issue.detail : undefined
  const preparing = !attempted && !entry.rounds?.length
  const canReview = !!entry.rounds?.length
  const interrupted = ['stream', 'network', 'timeout', 'generation', 'server'].includes(issue.kind)
  const partial = (interrupted || issue.kind === 'drawingLimit') && entry.drawing
  const hasFiles = !!(
    entry.outputs?.some((set) => set.files?.length) ||
    entry.artifacts?.some((a) => a.fromReplyTable === undefined)
  )
  const saved = interrupted && hasFiles
  const cut = issue.kind === 'generation' ? entry.rounds?.at(-1) : undefined
  return (
    <section className="ly-turn-problem" aria-label="处理本次问题">
      <div className="ly-problem-title">
        <AlertCircle size={16} />
        <strong>{guide.title}</strong>
        {preparing && issue.kind !== 'tokenRate' && <span>未发给模型</span>}
        {canReview && <span>已请求模型 {entry.rounds?.length} 次</span>}
      </div>
      {cut?.outputLimit && (
        <p>
          本次上限 {cut.outputLimit.toLocaleString('zh-CN')} Token
          {cut.usage && cut.usage.reasoning > 0
            ? '，其中思考用了 ' + cut.usage.reasoning.toLocaleString('zh-CN') + ' Token'
            : ''}
          。
        </p>
      )}
      <p role="status">
        {partial
          ? '已保留动画草稿。点「继续绘制」可放回输入框，再次发送会使用模型额度。'
          : saved
            ? '本条回复已有文件记录。请先核对文件和用量，避免重复生成。'
            : issue.kind === 'server' && !entry.steps?.length && !entry.text.trim()
              ? '服务没有返回完整回复。当前没有本机操作记录，请先核对用量。'
              : issue.kind === 'outputLimit' && issue.suggestedOutput
                ? '服务提示最多输出 ' +
                  issue.suggestedOutput.toLocaleString('zh-CN') +
                  ' Token。调整后再发送。'
                : cut && !entry.text.trim()
                  ? '回复还没生成完。可调高输出上限，或降低思考强度后重发。'
                  : guide.help}
        {retry && retry > Date.now() ? ' 建议在 ' + date(retry) + ' 之后尝试。' : ''}
      </p>
      {!code && interrupted && !partial && !saved && <RetryActions thread={thread} entry={entry} />}
      <div className="ly-problem-row">
        {hasFiles && (
          <button
            type="button"
            onClick={(e) =>
              locate(e.currentTarget, '.ly-chat-output .artifact-link, .ly-file-set .ly-file-summary')
            }
          >
            定位本轮文件
          </button>
        )}
        {partial && (
          <button type="button" onClick={(e) => locate(e.currentTarget, '.ly-drawing-show')}>
            定位动画草稿
          </button>
        )}
        {problem >= 0 && (
          <button
            type="button"
            onClick={(e) =>
              locate(e.currentTarget, '.tool-call[data-ly-step-ordinal="' + problem + '"] > summary')
            }
          >
            查看未完成步骤
          </button>
        )}
        {action === 'context' && (
          <button onClick={() => inspectContext(thread, 'compact')}>整理上下文</button>
        )}
        {['generation', 'context', 'outputLimit'].includes(issue.kind) && (
          <AdjustLimits thread={thread} entry={entry} />
        )}
        {action === 'login' && <button onClick={() => show({ activeDialog: 'login' })}>重新登录</button>}
        {action === 'model' && <button onClick={() => requestModel(thread.id, code)}>切换模型</button>}
        {canReview && <button onClick={() => view(true)}>查看本轮用量</button>}
        {restore && <button onClick={restore}>将原问题放回草稿</button>}
        {!restore && !partial && children}
      </div>
      <details>
        <summary>
          <ChevronDown size={13} />
          查看详情
        </summary>
        <div className="ly-problem-details">
          <div>
            {!attempted ? '请求准备阶段' : '模型调用阶段'}
            {diagnosticsText && ' · ' + diagnosticsText}
          </div>
          {info && <div>{info}</div>}
          <div className="ly-problem-row">
            {diagnosticsText && (
              <button
                onClick={() =>
                  void copyText(guide.title + ' · ' + diagnosticsText)
                    .then(() => toast('已复制诊断信息，未包含对话正文'))
                    .catch(warn)
                }
              >
                <Copy size={13} />
                复制诊断信息
              </button>
            )}
            {(restore || partial) && children}
          </div>
        </div>
      </details>
      {usage && (
        <Suspense fallback={null}>
          <Usage
            title={entry.model || '本轮用量'}
            target={{ thread: thread.id, reply: entry.id }}
            close={() => view(false)}
          />
        </Suspense>
      )}
    </section>
  )
}

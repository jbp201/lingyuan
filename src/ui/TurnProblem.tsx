import { lazy, Suspense, useState, type ReactNode } from 'react'
import { AlertCircle, ChevronDown, Copy } from 'lucide-react'
import { show, toast, useUI, warn } from '../core/app'
import { useConversationModel } from '../core/conversation-model'
import { textRetry } from '../core/runner'
import { useComputer } from '../computer/session'
import { copyText } from '../core/clipboard'
import type { Thread, ChatEntry } from '../core/types'
import { failureGuide, type RunFailure } from '../engine/failures'
import { inspectContext } from './ContextPanel'
import { requestModel } from './model-request'
import './turn-problem.css'

const Usage = lazy(() => import('./TaskUsage'))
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
  const completed = entry.steps?.filter((item) => item.status === 'success').length || 0
  const retry = issue.retryAt
  const diagnosticsText = diagnostics(issue)
  const info = issue.detail && issue.detail !== entry.error ? issue.detail : undefined
  const groupDenied = issue.kind === 'providerGroup'
  const preparing = !attempted && !entry.rounds?.length
  const canReview = !!entry.rounds?.length
  const interrupted = ['stream', 'network', 'timeout', 'generation', 'server'].includes(issue.kind)
  const partial = interrupted && entry.drawing
  const saved = interrupted && !partial && !!(entry.outputs?.length || entry.artifacts?.length)
  return (
    <section className="ly-turn-problem" aria-label="处理本次问题">
      <div className="ly-problem-title">
        <AlertCircle size={16} />
        <strong>
          {partial ? '绘制中断，草图已保留' : saved ? '回复中断，已生成的文件仍可用' : guide.title}
        </strong>
        {preparing && issue.kind !== 'tokenRate' && <span>未发给模型</span>}
        {completed > 0 && <span>已完成 {completed} 步</span>}
      </div>
      <p role="status">
        {partial
          ? '可先预览，点「继续绘制」把草图放回输入框。再次发送会使用所选模型额度。'
          : saved
            ? '请先查看上方的文件和本次用量，避免重复生成。'
            : issue.kind === 'server' && !entry.steps?.length && !entry.text.trim()
              ? '服务在给出完整回复前中断，本次未执行本机工具。请先核对用量。'
              : guide.help}
        {retry && retry > Date.now() ? ' 建议在 ' + date(retry) + ' 之后尝试。' : ''}
      </p>
      {!code && interrupted && !partial && !saved && <RetryActions thread={thread} entry={entry} />}
      <div className="ly-problem-row">
        {action === 'context' && (
          <button onClick={() => inspectContext(thread, 'compact')}>整理上下文</button>
        )}
        {action === 'login' && <button onClick={() => show({ activeDialog: 'login' })}>重新登录</button>}
        {action === 'model' && <button onClick={() => requestModel(thread.id, code)}>切换模型</button>}
        {(action === 'usage' || groupDenied) && canReview && (
          <button onClick={() => view(true)}>查看本轮用量</button>
        )}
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
            {action !== 'usage' && !groupDenied && canReview && (
              <button onClick={() => view(true)}>查看本轮用量</button>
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

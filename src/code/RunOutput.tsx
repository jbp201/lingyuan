import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CheckCheck, CircleStop, FileCode, Play, TerminalSquare, X } from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import type { CodeWorkspace, CodeState, LocalCommand } from './workspace'
import type { Issue } from './syntax'
import type { WorkspaceCommand } from './contracts'

export interface SyntaxResult {
  path: string
  issues: Issue[]
}
const states = { finished: '完成', failed: '失败', cancelled: '已停止', timeout: '超时' }
type Props = {
  workspace: CodeWorkspace
  state: CodeState
  close: () => void
  openTask?: (runId: string) => void
  approve: (plan: LocalCommand) => void
  analysis?: SyntaxResult
  locate: (file: string, line: number, column: number) => void
}
function NativeTools({ workspace, approve, state }: Props) {
  const [which, pick] = useState('status')
  const [script, edit] = useState('build')
  function prepare() {
    let command: WorkspaceCommand
    if (which === 'npm') command = { program: 'npm', args: ['run', script.trim()] }
    else if (which === 'node') command = { program: 'node', args: [state.active ?? ''] }
    else command = { program: 'git', args: [which] }
    void workspace
      .prepareCommand(command)
      .then(approve)
      .catch((error) => workspace.notice(error))
  }
  return (
    <div className="lyc-command">
      <select aria-label="项目命令" value={which} onChange={(e) => pick(e.target.value)}>
        <option value="status">git status</option>
        <option value="diff">git diff --stat</option>
        <option value="log">git log</option>
        <option value="npm">npm run</option>
        {state.active && /\.[mc]?js$/i.test(state.active) && <option value="node">node · 当前文件</option>}
      </select>
      {which === 'npm' && (
        <input
          aria-label="npm 脚本名"
          value={script}
          placeholder="build"
          onChange={(e) => edit(e.currentTarget.value)}
        />
      )}
      <button className="lyc-button" disabled={state.running || state.writing} onClick={prepare}>
        <Play />
        审阅命令
      </button>
    </div>
  )
}

export function CommandApproval({
  action,
  run,
  close,
}: {
  action: LocalCommand
  run: () => void
  close: () => void
}) {
  return (
    <Modal
      title="允许执行这条命令？"
      hint="仅本次有效。请核对工作目录、程序和参数。"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={run}>
            执行一次
          </button>
        </>
      }
    >
      <pre className="lyc-readout">{action.type === 'native' ? action.plan.preview : action.preview}</pre>
    </Modal>
  )
}

export function RunOutput(props: Props) {
  const { workspace, state, close, openTask, analysis, locate } = props
  const [selected, show] = useState('')
  const output = useRef<HTMLPreElement>(null)
  const run = (!state.running && state.runs.find((r) => r.id === selected)) || state.runs[0]
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight
  }, [run?.output])
  return (
    <section className="lyc-output">
      <div className="lyc-mini-bar">
        <TerminalSquare size={14} />
        <span>{analysis ? '语法检查' : '运行输出'}</span>
        {!analysis && run && (
          <>
            <select
              aria-label="本次项目的运行记录"
              value={run.id}
              disabled={state.running}
              onChange={(e) => show(e.target.value)}
            >
              {state.runs.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <small>
              {run.result
                ? states[run.result.status] + ' · ' + run.result.durationMs + ' ms'
                : state.running
                  ? '执行中'
                  : '已结束'}
            </small>
            {run.runId && openTask && (
              <button className="lyc-button" onClick={() => openTask(run.runId!)}>
                原任务
                <ArrowUpRight />
              </button>
            )}
          </>
        )}
        {state.running && (
          <button className="lyc-button lyc-stop" onClick={() => workspace.stop()}>
            <CircleStop />
            停止
          </button>
        )}
        <IconButton icon={X} label="收起输出" onClick={close} size={15} />
      </div>
      {!analysis && state.project?.kind === 'desktop' && <NativeTools {...props} />}
      {analysis ? (
        <div className="lyc-problems">
          {analysis.issues.length === 0 ? (
            <p>
              <CheckCheck size={16} />
              {analysis.path} 未发现语法问题。此检查不执行代码。
            </p>
          ) : (
            analysis.issues.map((issue, index) => (
              <button key={index} onClick={() => locate(analysis.path, issue.line, issue.column)}>
                <FileCode size={15} />
                {analysis.path} · {issue.line}:{issue.column}　{issue.message}
              </button>
            ))
          )}
        </div>
      ) : (
        <pre ref={output} data-code-output="" className="lyc-console">
          {run?.output ||
            (state.running
              ? '正在执行…'
              : run?.result
                ? '没有控制台输出。'
                : state.project?.kind === 'desktop'
                  ? '可选用已安装的 Git、Node.js 和 npm。执行前会显示完整命令。'
                  : '打开 JS 文件并选择“运行”，在隔离环境中执行。')}
          {run?.result?.truncated && '\n[输出已截短]'}
        </pre>
      )}
    </section>
  )
}

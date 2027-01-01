import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CheckCheck,
  CircleStop,
  FileCode,
  Files,
  ListChecks,
  Play,
  TerminalSquare,
  WandSparkles,
  X,
} from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import type { CodeWorkspace, CodeState, LocalCommand } from './workspace'
import type { Issue } from './syntax'
import type { WorkspaceCommand } from './contracts'
import type { IssuePart } from './context-parts'
import { supported, type Scope } from './compiler/protocol'
import './project-tasks/tasks.css'
import { testCounts, testLabel } from './project-tasks/counts'
const PythonResults = lazy(() => import('./python-project/Results'))
const ModuleReview = lazy(() => import('./module-cases/Review'))
const ModuleResults = lazy(() => import('./module-cases/Results'))

export interface SyntaxResult {
  path: string
  issues: Issue[]
  scope?: Scope
  count?: number
  truncated?: boolean
  notes?: string[]
}
const states = { finished: '完成', failed: '失败', cancelled: '已停止', timeout: '超时' }
type Props = {
  workspace: CodeWorkspace
  state: CodeState
  close: () => void
  openTask?: (runId: string) => void
  approve: (plan: LocalCommand) => void
  tasks?: (previous?: CodeState['runs'][number]) => void
  repeat?: (report: import('./module-cases/cases').CaseReport) => void
  analysis?: SyntaxResult
  checking?: Scope
  recheck: (scope: Scope) => void
  stopInspection: () => void
  locate: (file: string, line: number, column: number) => void
  fix?: (issue: Issue) => void
  stageIssue?: (part: IssuePart) => void
}
function NativeTools({ workspace, approve, state, facts }: Props & { facts?: string }) {
  const [which, pick] = useState('status')
  const [script, edit] = useState('')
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
      {facts && which !== 'npm' && (
        <span className="lyc-task-counts" title={facts}>
          {facts}
        </span>
      )}
      <select aria-label="项目命令" value={which} onChange={(e) => pick(e.target.value)}>
        <option value="status">git status</option>
        <option value="diff">git diff --stat</option>
        <option value="log">git log</option>
        <option value="npm">npm run · 手填</option>
        {state.active && /\.[mc]?js$/i.test(state.active) && <option value="node">node · 当前文件</option>}
      </select>
      {which === 'npm' && (
        <input
          aria-label="npm 脚本名"
          value={script}
          placeholder="已有脚本名"
          onChange={(e) => edit(e.currentTarget.value)}
        />
      )}
      <button
        className="lyc-button"
        disabled={state.running || state.writing || (which === 'npm' && !script.trim())}
        onClick={prepare}
      >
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
  run: (action: LocalCommand) => void
  close: () => void
}) {
  if (action.type === 'isolated' && action.bundle)
    return (
      <Suspense fallback={null}>
        <ModuleReview action={action} run={run} close={close} />
      </Suspense>
    )
  return (
    <Modal
      title={action.type === 'isolated' ? '运行本地模块' : '允许执行这条命令？'}
      hint={
        action.type === 'isolated'
          ? '请核对将运行的代码，未保存的内容仅使用这次的快照。'
          : '仅本次有效。请核对工作目录、程序和参数。'
      }
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={() => run(action)}>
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
  const { workspace, state, close, openTask, analysis, locate, checking } = props
  const [selected, show] = useState('')
  const [results, inspect] = useState(false)
  const output = useRef<HTMLPreElement>(null)
  const run = (!state.running && state.runs.find((r) => r.id === selected)) || state.runs[0]
  const facts = useMemo(() => {
    if (run?.task?.kind !== 'test' || !run.result) return
    const observed = testCounts(run.result.output)
    return observed ? testLabel(observed) : '未识别到完整测试计数'
  }, [run?.task?.kind, run?.result])
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight
  }, [run?.output])
  return (
    <section className="lyc-output">
      <div className="lyc-mini-bar" data-project-tasks={!!props.tasks}>
        <TerminalSquare size={14} />
        <span>{analysis ? (analysis.scope ? '代码检查' : '语法检查') : '运行输出'}</span>
        {analysis && state.active && (
          <button
            className="lyc-button"
            disabled={!!checking}
            onClick={() => props.recheck('file')}
            aria-pressed={analysis.scope !== 'project'}
          >
            当前文件
          </button>
        )}
        {analysis && state.active && supported(state.active) && (
          <button
            className="lyc-button"
            disabled={!!checking}
            onClick={() => props.recheck('project')}
            title="检查项目内的 JS 和 TS 代码，不运行测试"
            aria-pressed={analysis.scope === 'project'}
          >
            项目代码
          </button>
        )}
        {checking && (
          <button className="lyc-button lyc-stop" onClick={props.stopInspection}>
            <CircleStop size={14} />
            停止
          </button>
        )}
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
            {run.pythonResult && (
              <button type="button" className="lyc-button" onClick={() => inspect(true)}>
                本机结果
              </button>
            )}
            <small>
              {run.result
                ? (run.checks && run.result.status === 'failed'
                    ? run.checks.outcomes.every((o) => o.status === 'match' || o.status === 'mismatch')
                      ? '有不符'
                      : '未全部通过'
                    : states[run.result.status]) +
                  (run.task && run.result.exitCode !== null ? ' · 退出码 ' + run.result.exitCode : '') +
                  ' · ' +
                  run.result.durationMs +
                  ' ms'
                : state.running
                  ? '执行中'
                  : run.task
                    ? '未能运行'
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
        {props.tasks && !state.running && (
          <button
            type="button"
            className="lyc-button"
            disabled={state.writing || !!checking}
            onClick={() => props.tasks?.(!analysis && run?.task ? run : undefined)}
          >
            <ListChecks />
            {!analysis && run?.task ? '重审任务' : '项目任务'}
          </button>
        )}
        {state.running && (
          <button className="lyc-button lyc-stop" onClick={() => workspace.stop()}>
            <CircleStop />
            停止
          </button>
        )}
        <IconButton icon={X} label="收起输出" onClick={close} size={15} />
      </div>
      {results && run?.pythonResult && (
        <Suspense fallback={null}>
          <PythonResults run={run} close={() => inspect(false)} />
        </Suspense>
      )}
      {!analysis && state.project?.kind === 'desktop' && <NativeTools {...props} facts={facts} />}
      {analysis ? (
        <div className="lyc-problems">
          {checking ? (
            <p role="status">正在检查{checking === 'project' ? '项目中的 JS / TS 文件' : analysis.path}…</p>
          ) : (
            <>
              {analysis.count != null && (
                <div className="lyc-check-summary">
                  {analysis.scope === 'project' ? '项目检查' : analysis.path} · {analysis.count} 个源文件 ·{' '}
                  {analysis.issues.filter((row) => row.severity !== 'dependency').length} 个问题
                </div>
              )}
              {analysis.issues.length === 0 ? (
                <p>
                  <CheckCheck size={16} />
                  {analysis.count != null
                    ? '在已加载的项目文件与内置类型范围内未发现问题。'
                    : analysis.path + ' 未发现语法问题。'}
                  此检查不执行代码。
                </p>
              ) : (
                analysis.issues.map((issue, index) => (
                  <div
                    className="lyc-issue"
                    key={[issue.path ?? analysis.path, issue.line, issue.column, issue.code, index].join(
                      ':',
                    )}
                  >
                    <button
                      data-category={issue.severity}
                      onClick={() => locate(issue.path ?? analysis.path, issue.line, issue.column)}
                    >
                      <FileCode size={15} />
                      <span>
                        {issue.path ?? analysis.path} · {issue.line}:{issue.column} ·{' '}
                        {issue.code ? 'TS' + issue.code + ' · ' : ''}
                        {issue.message}
                      </span>
                    </button>
                    {(props.stageIssue || props.fix) && (
                      <div className="lyc-issue-actions">
                        {props.stageIssue && (
                          <button
                            className="lyc-fix"
                            title="只加入这条诊断和位置，可再选择附近代码"
                            aria-label={
                              '将诊断加入上下文 · ' +
                              (issue.path ?? analysis.path) +
                              ' ' +
                              issue.line +
                              ':' +
                              issue.column
                            }
                            onClick={() =>
                              props.stageIssue?.({
                                kind: 'issue',
                                path: issue.path ?? analysis.path,
                                line: issue.line,
                                column: issue.column,
                                code: issue.code,
                                text: issue.message,
                              })
                            }
                          >
                            <Files size={14} />
                            上下文
                          </button>
                        )}
                        {props.fix && (
                          <button
                            title="把检查结果和位置带入助手，先核对再修复"
                            className="lyc-fix"
                            onClick={() => props.fix?.({ ...issue, path: issue.path ?? analysis.path })}
                          >
                            <WandSparkles size={14} />
                            修复
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
              {analysis.truncated && <small>问题较多，已截取前一部分。请修复后重新检查。</small>}
              {analysis.notes?.map((note) => (
                <small key={note}>{note}</small>
              ))}
            </>
          )}
        </div>
      ) : run?.checks ? (
        <Suspense fallback={<pre className="lyc-console">{run.output}</pre>}>
          <ModuleResults
            report={run.checks}
            again={
              !state.running && !state.writing && props.repeat
                ? () => props.repeat?.(run.checks!)
                : undefined
            }
          />
        </Suspense>
      ) : (
        <pre ref={output} data-code-output="" className="lyc-console">
          {run?.output ||
            (state.running
              ? '正在执行…'
              : run?.result
                ? '没有控制台输出。'
                : state.project?.kind === 'desktop'
                  ? '可选用已安装的 Git、Node.js 和 npm。执行前会显示完整命令。'
                  : '打开 JS、TS 或 Python 文件，选择“运行”即可在隔离环境执行。')}
          {run?.result?.truncated && '\n[输出已截短]'}
        </pre>
      )}
    </section>
  )
}

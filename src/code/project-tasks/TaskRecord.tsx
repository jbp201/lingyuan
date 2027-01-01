import { isDesktop } from '../../platform'
import { onDevice, type TaskRecordProps } from './origin'
import type { Diagnostic } from './versions'
import Locations from './Locations'
import { relativeName } from '../files'
import { taskList, npmReview } from './protocol'
import { taskLabels, type Kind } from './catalog'
import { consistent, testLabel } from './counts'
import './record.css'

const status = { finished: '进程已完成', failed: '进程失败', cancelled: '任务已停止', timeout: '任务超时' }
const number = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 100_000_000
const script = (v: unknown): v is string => typeof v === 'string' && /^[a-z][\w.:-]{0,62}$/i.test(v)
const kind = (v: unknown): v is Kind => typeof v === 'string' && Object.hasOwn(taskLabels, v)

function view(props: TaskRecordProps) {
  const { step } = props
  const value = JSON.parse(step.result || '')
  if (!value || typeof value !== 'object' || 'output' in value) return
  if (step.name === taskList && step.risk === 'read' && step.status === 'success') {
    if (
      !number(value.total) ||
      !number(value.omitted) ||
      !Array.isArray(value.tasks) ||
      value.tasks.length > 24
    )
      return
    const rows = []
    for (const item of value.tasks) {
      if (
        !script(item?.name) ||
        !kind(item.kind) ||
        !Array.isArray(item.stages) ||
        item.stages.length > 3 ||
        !item.stages.includes(item.name) ||
        item.stages.some(
          (v: unknown) => v !== item.name && v !== 'pre' + item.name && v !== 'post' + item.name,
        )
      )
        return
      rows.push(
        <li key={item.name}>
          <small>{taskLabels[item.kind as Kind]}</small>
          <code>{item.stages.join(' → ')}</code>
        </li>,
      )
    }
    return (
      <>
        <strong>
          {value.total ? '已保存清单 · ' + value.total + ' 项可选任务' : '清单内没有可选的单次任务'}
        </strong>
        {!!rows.length && <ul>{rows}</ul>}
        <span>
          仅列任务，未执行脚本。{value.total > rows.length ? '本页列出 ' + rows.length + ' 项。' : ''}
        </span>
      </>
    )
  }
  if (
    !npmReview(step) ||
    step.risk !== 'command' ||
    step.decision !== 'allowed' ||
    !script(value.name) ||
    step.args.script !== value.name ||
    !kind(value.kind) ||
    !Object.hasOwn(status, value.status) ||
    !number(value.durationMs) ||
    !(value.exitCode === null || number(value.exitCode)) ||
    (step.status === 'success') !== (value.status === 'finished' && value.exitCode === 0)
  )
    return
  const rows: Diagnostic[] = []
  if (value.locations) {
    if (!Array.isArray(value.locations) || value.locations.length > 10) return
    for (const issue of value.locations) {
      if (
        !issue ||
        typeof issue.path !== 'string' ||
        relativeName(issue.path) !== issue.path ||
        !number(issue.line) ||
        !number(issue.column) ||
        !issue.line ||
        !issue.column ||
        (issue.code !== undefined && (typeof issue.code !== 'string' || !/^TS\d{3,6}$/.test(issue.code)))
      )
        return
      rows.push(issue)
    }
  }
  return (
    <>
      <strong>
        {status[value.status as keyof typeof status]}
        {value.exitCode !== null ? ' · 退出码 ' + value.exitCode : ''} · {value.durationMs} ms
      </strong>
      {value.reported && consistent(value.reported) && <div>{testLabel(value.reported)}</div>}
      {!!rows.length && <Locations {...props} issues={rows} />}
      {(!rows.length || value.partial) && (
        <span>来自当时的任务输出。{value.partial ? '已截短。' : ''}</span>
      )}
    </>
  )
}

export default function TaskRecord(props: TaskRecordProps) {
  const { step, thread, entry } = props
  if (!isDesktop || !onDevice(thread, entry))
    return <p className="footnote">请在原电脑查看项目任务记录。</p>
  let content
  try {
    content = view(props)
  } catch {
    /* Legacy receipts retain the original view. */
  }
  if (!content)
    return (
      <>
        {step.note && <p>{step.note}</p>}
        <pre>{step.result}</pre>
      </>
    )
  return (
    <div className="ly-project-task-record">
      {step.note && <p>{step.note}</p>}
      {content}
      <details>
        <summary>查看原始记录</summary>
        <pre>{step.result}</pre>
      </details>
    </div>
  )
}

import { Fragment, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  Monitor,
  MonitorSmartphone,
  RefreshCw,
  Smartphone,
  Square,
} from 'lucide-react'
import { safeError } from '../../core/app'
import type { ChatEntry, Thread } from '../../core/types'
import { names, receipt, scopeNote, type Receipt, type Issue, type Related } from './result'
import './layout.css'

type Props = { entry: ChatEntry; thread: Thread }
function Card({ entry, thread, original }: { original: Receipt } & Props) {
  const job = useRef<AbortController | null>(null)
  const [fresh, save] = useState<Receipt>()
  const [busy, wait] = useState(false)
  const [notice, fail] = useState('')
  const [limit, more] = useState(12)
  const current = fresh ?? original
  const { report } = current
  useEffect(() => () => job.current?.abort(), [])
  async function run(issue?: Issue | Related | 'page') {
    if (job.current) return
    const controller = (job.current = new AbortController())
    wait(true)
    fail('')
    try {
      const { localAction } = await import('./open')
      const next = await localAction(thread, entry.id, current, controller.signal, issue)
      if (next && !controller.signal.aborted) {
        save(next)
        more(12)
      }
    } catch (error) {
      if (!controller.signal.aborted) fail(safeError(error))
    } finally {
      if (job.current === controller) {
        job.current = null
        wait(false)
      }
    }
  }
  const summary = report.found
    ? report.found + ' 处提示'
    : report.empty
      ? '静态内容不足'
      : report.limited || report.skippedCSS
        ? '检查范围有限'
        : '静态部分未见异常'
  return (
    <details className="ly-layout-report">
      <summary>
        <MonitorSmartphone size={16} />
        <span>
          {fresh ? '本机复查' : '静态布局'} · <bdi dir="ltr">{report.path}</bdi>
        </span>
        <small>{summary}</small>
        <ChevronDown size={14} />
      </summary>
      <div className="ly-layout-stats">
        {report.views.map((screen, i) => {
          const extra = screen.scrollWidth - screen.layout
          const Device = i ? Monitor : Smartphone
          return (
            <div key={screen.width} data-warn={extra > 1}>
              <span>
                <Device size={14} />
                {i ? '桌面' : '手机'} · {screen.width}px
              </span>
              <strong>{extra > 1 ? '横向多出 ' + extra + 'px' : '未见横向溢出'}</strong>
              <small>
                {screen.total} 处提示 · {screen.visited} 个元素
              </small>
            </div>
          )
        })}
      </div>
      <div className="ly-layout-notes">
        {scopeNote(report)}
        {report.scripts > 0 ? ' 含 ' + report.scripts + ' 段未运行的脚本。' : ''}
        {report.css > 0 ? ' 已读取 ' + report.css + ' 份本地样式表。' : ''}
      </div>
      {!!report.issues.length && (
        <div className="ly-layout-points">
          {report.issues.slice(0, limit).map((v, i) => {
            const title = names[v.code] + (v.textOverflow ? ' · 文本' : '')
            const point = v.line ? v.tag + ' · ' + v.line + ':' + v.column : '页面'
            return (
              <Fragment key={i}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(v)}
                  aria-label={'在编程台打开' + title + ' · ' + point}
                >
                  <span>
                    {title}
                    <small>
                      {v.at
                        .map((width, j) => width + 'px' + (v.box ? ' 下宽 ' + v.box[j] + 'px' : ''))
                        .join('、')}
                    </small>
                  </span>
                  <code>{point}</code>
                  <ArrowUpRight size={14} />
                </button>
                {v.related?.map((item, n) => (
                  <button
                    type="button"
                    className="ly-layout-related"
                    key={n}
                    disabled={busy}
                    onClick={() => void run(item)}
                    title={item.path + ' · ' + item.line + ':' + item.column}
                    aria-label={
                      '打开相关样式 ' +
                      item.property +
                      ' · ' +
                      item.path +
                      ' · ' +
                      item.line +
                      ':' +
                      item.column
                    }
                  >
                    <span>
                      相关样式 · {item.property}
                      <small>
                        <bdi dir="ltr">{item.path}</bdi> · {item.at.join('、')}px
                      </small>
                    </span>
                    <code>
                      {item.line}:{item.column}
                    </code>
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </Fragment>
            )
          })}
          {report.issues.length > limit && (
            <button type="button" className="text-btn" onClick={() => more(limit + 12)}>
              继续显示 · 还有 {report.issues.length - limit} 处
            </button>
          )}
        </div>
      )}
      {notice && (
        <p className="ly-layout-error" role="alert">
          {notice}
        </p>
      )}
      <footer>
        <button type="button" className="text-btn" disabled={busy} onClick={() => void run('page')}>
          打开源文件
          <ArrowUpRight size={14} />
        </button>
        {busy ? (
          <button type="button" className="text-btn" onClick={() => job.current?.abort()}>
            <Square size={12} />
            停止
          </button>
        ) : (
          <button
            type="button"
            className="text-btn"
            title="用当前保存版在本机重新检查，不发送给模型"
            onClick={() => void run()}
          >
            <RefreshCw size={14} />
            本机复查
          </button>
        )}
      </footer>
      {fresh ? (
        <p role="status">复查结果仅在本机显示，原回复保留。</p>
      ) : report.issues.length < report.found ? (
        <p>回执含部分位置，本机复查可展开其余位置。</p>
      ) : null}
    </details>
  )
}

export function LayoutLinks({ entry, thread }: Props) {
  const project = thread.workspace?.id
  if (
    !project ||
    thread.origin ||
    entry.origin ||
    entry.contextForeign ||
    entry.sentBy ||
    entry.windowTask ||
    !entry.steps?.length
  )
    return null
  const latest = new Map<string, Receipt>()
  for (const step of entry.steps) {
    const checked = receipt(step, project)
    if (checked) latest.set(checked.report.path, checked)
  }
  if (!latest.size) return null
  return (
    <>
      {[...latest.values()].map((original) => (
        <Card
          key={[thread.id, entry.id, project, original.report.path, original.signature].join(':')}
          original={original}
          entry={entry}
          thread={thread}
        />
      ))}
    </>
  )
}

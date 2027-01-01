import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronsRight,
  FileCode2,
  Focus,
  Network,
  RefreshCw,
  Search,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../../ui/primitives'
import { parseLookup, type Request } from '../lookup/schema'
import type { WorkspaceProject } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import type { SymbolSpot } from '../compiler/protocol'
import { SymbolPeek } from '../SymbolPeek'
import '../symbols.css'
import { labels, type Graph, type Result, type Role, type Row } from './types'
import { scanMap, verify, type Session } from './load'
import { nearby } from './nearby'
import { eligible } from './names'
import type { Open } from './Entry'
import './map.css'

type Props = { workspace: CodeWorkspace; project: WorkspaceProject; open: Open; close: () => void }
type Answer = { graph: Graph; result: Result; peek?: { text: string; row: SymbolSpot } }
const roles: Role[] = [
  'candidate',
  'scope',
  'imports',
  'incoming',
  'testImport',
  'testCandidate',
  'section',
  'module',
]
const caption: Record<string, string> = {
  import: '直接引入',
  type: '类型引入',
  reexport: '重新导出',
  require: 'require',
}
const label = (row: Row) => {
  const name = row.owner ? row.owner + '.' + row.name : row.name
  if (row.role === 'scope' || row.role === 'section') return name
  return row.path
}
function position(row: Row) {
  if (row.range) return 'L' + row.range[0] + (row.range[1] !== row.range[0] ? '–' + row.range[1] : '')
  if (row.role === 'imports') return 'L' + row.via
  if (row.role !== 'testCandidate') return 'L' + row.line
}

function Group({
  role,
  rows,
  center,
  busy,
  show,
  go,
}: {
  role: Role
  rows: Row[]
  center?: string
  busy: boolean
  show: (path: string) => void
  go: (row: Row) => void
}) {
  const [limit, more] = useState(8)
  return (
    <section className="lymap-group" data-role={role}>
      <h3>
        {role === 'module' && center ? '当前位置' : labels[role]}
        <small>{rows.length}</small>
      </h3>
      {rows.slice(0, limit).map((row, i) => {
        const focus = row.path === center
        const where = position(row)
        const detail =
          row.role === 'module' && row.lines
            ? [row.name, row.lines + ' 行', '引入 ' + row.imports, '被引入 ' + row.importers]
                .filter(Boolean)
                .join(' · ')
            : row.role === 'scope' && row.read
              ? '建议阅读 L' + row.read.startLine + '–' + row.read.endLine
              : row.role === 'candidate'
                ? (row.name ?? '文件名匹配')
                : row.kind && (caption[row.kind] ?? row.kind)
        return (
          <div className="lymap-row" key={i}>
            <button
              type="button"
              className="lymap-link"
              disabled={busy}
              title={'在编程台查看 ' + row.path + ' · ' + row.line + ':' + row.column}
              aria-label={'查看源码 ' + row.path + ' 第 ' + row.line + ' 行第 ' + row.column + ' 列'}
              onClick={() => go(row)}
            >
              <span>
                <bdi dir="ltr">{label(row)}</bdi>
                {detail && <small>{detail}</small>}
              </span>
              {where && !row.via && <code>{where}</code>}
            </button>
            {center && row.via && (
              <button
                type="button"
                className="lymap-via"
                disabled={busy}
                title={'在 ' + center + ' 查看引入语句'}
                aria-label={'查看引入语句 第 ' + row.via + ' 行'}
                onClick={() => go({ role: 'module', path: center, line: row.via!, column: 1 })}
              >
                {where}
              </button>
            )}
            {!focus && (
              <IconButton
                label={'查看关联 ' + row.path}
                icon={ChevronsRight}
                size={16}
                disabled={busy}
                onClick={() => show(row.path)}
              />
            )}
          </div>
        )
      })}
      {rows.length > limit && (
        <button type="button" className="text-btn" onClick={() => more(limit + 32)}>
          再显示 {Math.min(32, rows.length - limit)} 项
        </button>
      )}
    </section>
  )
}
const query = (options: Partial<Request> = {}): Request => parseLookup({ action: 'map', ...options })
export default function ProjectMap({ workspace, project, open, close }: Props) {
  const { lease } = project
  const [entry] = useState(() => {
    const tab = workspace.active
    if (!tab?.base || !eligible(tab.path)) return
    const selected = workspace.codeSelection
    return {
      path: tab.path,
      line: tab.base.text === tab.text ? selected?.fromLine : undefined,
      column: selected?.fromColumn,
      version: tab.base.version,
    }
  })
  const [request, ask] = useState(() => query({ path: entry?.path }))
  const [back, trail] = useState<Request[]>([])
  const [answer, reply] = useState<Answer>()
  const [busy, wait] = useState(true)
  const [count, progress] = useState(0)
  const [problem, warn] = useState('')
  const [term, search] = useState('')
  const cache = useRef<Graph | undefined>(undefined)
  const pending = useRef<AbortController | undefined>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const session = (signal: AbortSignal): Session => ({
    workspace,
    lease,
    signal,
    progress: (n) => {
      if (!signal.aborted) progress(n)
    },
    check() {
      signal.throwIfAborted()
      const state = workspace.getState()
      if (state.project?.lease !== lease || state.opening || state.writing || state.running)
        throw Error('项目正在使用或已切换，请稍后再试。')
    },
  })
  const stop = () => {
    pending.current?.abort()
    close()
  }
  useLayoutEffect(
    () => () => {
      pending.current?.abort()
    },
    [lease, request],
  )
  useEffect(() => {
    const control = (pending.current = new AbortController())
    const ctx = session(control.signal)
    wait(true)
    warn('')
    reply(undefined)
    progress(0)
    async function inspect() {
      try {
        ctx.check()
        await workspace.checkFolder()
        ctx.check()
        let graph = cache.current
        if (
          !graph ||
          graph.partial ||
          graph.scopeOnly ||
          !request.path ||
          request.line !== undefined ||
          !graph.units.has(request.path)
        ) {
          graph = await scanMap(request, ctx)
        }
        ctx.check()
        const result = nearby(graph, request)
        // Keep the explicitly requested line view separate from the
        // metadata cache. Its local source is never a map tool result.
        let peek: Answer['peek']
        if (result.center) {
          const verified = await verify(graph, [result.center], ctx)
          if (request.line) {
            const file = verified.get(result.center)!
            const line = request.line,
              column = request.column ?? 1
            let start = 0
            for (let n = 1; n < line; n++) start = file.text.indexOf('\n', start) + 1
            peek = {
              text: file.text,
              row: {
                path: file.path,
                line,
                column,
                start: start + column - 1,
                length: 0,
                offset: 0,
                snippet: '',
                name: '',
              },
            }
          }
        }
        if (
          request.line &&
          request.path === entry?.path &&
          graph.versions.get(request.path!) !== entry?.version
        )
          throw Error('当前文件的保存版已变化，请重新载入文件后再定位。')
        ctx.check()
        cache.current = graph
        reply({ graph, result, peek })
        if (body.current) body.current.scrollTop = 0
      } catch (e) {
        if (!control.signal.aborted)
          warn(
            e instanceof Error && /^(?:当前|光标|项目|未能读取|查询时)/.test(e.message)
              ? e.message
              : '无法核对当前项目结构，请检查目录授权和保存状态。',
          )
      } finally {
        if (!control.signal.aborted) wait(false)
      }
    }
    void inspect()
    return () => control.abort()
  }, [request, workspace, lease])
  function visit(next: Request) {
    trail((old) => [...old.slice(-19), request])
    search('')
    ask(next)
  }
  function submit() {
    const text = term.trim()
    if (!text) return
    try {
      const hit = /^(.*?)(?:#L?|:)(\d+)(?::(\d+))?$/i.exec(text)
      if (hit)
        visit(query({ path: hit[1], line: Number(hit[2]), column: hit[3] ? Number(hit[3]) : undefined }))
      else if (/^\d+$/.test(text) && answer?.result.center)
        visit(query({ path: answer.result.center, line: Number(text) }))
      else visit(eligible(text) ? query({ path: text }) : query({ symbol: text }))
    } catch {
      warn('请输入源文件相对路径、标识符或 路径:行号。')
    }
  }
  const groups = useMemo(() => {
    if (!answer) return []
    const { center, rows } = answer.result
    return roles.flatMap((role) => {
      const items = rows.filter((row) => row.role === role && !(role === 'module' && center && row.lines))
      return items.length ? [{ role, items }] : []
    })
  }, [answer])
  async function locate(row: Row) {
    if (!answer || busy) return
    const { graph, result } = answer
    const ctrl = (pending.current = new AbortController())
    const ctx = session(ctrl.signal)
    wait(true)
    warn('')
    try {
      ctx.check()
      await workspace.checkFolder()
      const wanted = new Set([row.path])
      if (result.center) wanted.add(result.center)
      const files = await verify(graph, wanted, ctx)
      const file = files.get(row.path)!
      const tab = workspace.getState().tabs.find((t) => t.path === row.path)
      if (workspace.isDirty(row.path))
        throw Error('编程台有未保存的草稿，已保留。请先核对并保存，再按行定位。')
      if (tab && tab.base?.version !== file.version) throw Error('编辑器与保存版不同，请先重新载入。')
      ctx.check()
      open(row.path, row.line, row.column, row.length, file.text)
      close()
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(
          e instanceof Error && /^(?:编程台|编辑器|查询时)/.test(e.message)
            ? e.message
            : '项目或文件已变化，请刷新再定位。',
        )
    } finally {
      if (!ctrl.signal.aborted) wait(false)
    }
  }
  const result = answer?.result
  const center = result?.center
  const active = center && answer?.graph.units.get(center)
  const focus = (path: string) => visit(query({ path }))
  return (
    <Modal title="项目结构" hint={project.name + ' · 本机保存版'} close={stop} wide extra="lyc-modal lymap">
      <div className="lymap-tools">
        <IconButton
          label="上一个位置"
          icon={ArrowLeft}
          size={16}
          disabled={!back.length || busy}
          onClick={() => {
            ask(back.at(-1)!)
            trail(back.slice(0, -1))
            search('')
          }}
        />
        <button
          type="button"
          className="btn sm"
          disabled={busy || (!request.path && !request.symbol)}
          onClick={() => visit(query())}
        >
          概览
        </button>
        <form
          className="search-box"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Search size={15} />
          <input
            aria-label="查询项目结构"
            value={term}
            placeholder="文件、名称或路径:行号"
            maxLength={625}
            spellCheck={false}
            onChange={(e) => search(e.target.value)}
          />
          <button type="submit" aria-label="查询" disabled={busy || !term.trim()}>
            <ArrowRight size={15} />
          </button>
        </form>
        <IconButton
          label="重新分析项目结构"
          icon={RefreshCw}
          disabled={busy}
          onClick={() => {
            cache.current = undefined
            ask({ ...request })
          }}
        />
      </div>
      {problem && (
        <p className="lymap-warning" role="alert">
          {problem}
        </p>
      )}
      {busy && !answer && (
        <div className="lymap-empty" role="status">
          <Spinner />
          {count ? '已核对 ' + count + ' 份源码' : '正在核对项目中的保存版…'}
          <button type="button" className="text-btn" onClick={stop}>
            停止
          </button>
        </div>
      )}
      {answer && result && (
        <div className="lymap-content" ref={body}>
          {center && active && (
            <div className="lymap-center">
              <Network size={20} />
              <div>
                <bdi dir="ltr">{center}</bdi>
                <small>
                  {active.lines} 行 · {active.parts.filter((p) => p.top).length} 个顶层声明
                </small>
              </div>
              <div className="lymap-targets">
                {answer.graph.scopeOnly ? (
                  <button type="button" className="btn sm" disabled={busy} onClick={() => focus(center)}>
                    查看关联
                  </button>
                ) : (
                  center === entry?.path &&
                  entry.line &&
                  entry.version === answer.graph.versions.get(center) && (
                    <button
                      type="button"
                      className="btn sm"
                      disabled={busy}
                      onClick={() => visit(query({ path: center, line: entry.line, column: entry.column }))}
                    >
                      <Focus size={14} />
                      当前行
                    </button>
                  )
                )}
                <IconButton
                  label={'打开源码 ' + center}
                  icon={FileCode2}
                  disabled={busy}
                  onClick={() => void locate({ path: center, role: 'module', line: 1, column: 1 })}
                />
              </div>
            </div>
          )}
          <div className="lymap-meta">
            <span>
              已分析 {answer.graph.units.size} / {answer.graph.total} 份
              {result.partial ? ' · 部分结果' : ''}
            </span>
            <span>
              {answer.peek ? (
                '点声明名定位到开头，点附近代码的定位键回到查询行。'
              ) : (
                <>
                  点名称定位　
                  <ChevronsRight size={13} /> 继续查看关联
                </>
              )}
            </span>
          </div>
          {result.notes.length > 0 && (
            <div className="lymap-notes">
              {result.notes.map((note) => (
                <span key={note}>{note}</span>
              ))}
            </div>
          )}
          <div className="lymap-groups">
            {groups.map(({ role, items }) => (
              <Group
                key={role}
                role={role}
                rows={items}
                center={center}
                busy={busy}
                show={focus}
                go={(row) => void locate(row)}
              />
            ))}
          </div>
          {answer.peek && (
            <SymbolPeek
              text={answer.peek.text}
              row={answer.peek.row}
              choose={(row) =>
                void locate({ path: row.path, line: row.line, column: row.column, role: 'focus' })
              }
            />
          )}
          {!groups.length && <p className="lymap-empty">未找到可显示的关联或声明。</p>}
        </div>
      )}
    </Modal>
  )
}

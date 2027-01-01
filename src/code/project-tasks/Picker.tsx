import { useEffect, useRef, useState } from 'react'
import { ChevronRight, FileCode, Play, RefreshCw } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import { dirtyInputs, prepareTask, savedCatalog } from './list'
import { manifestPath, taskLabels, type Catalog, type Task, type Kind } from './catalog'
import {
  dirty,
  type CodeState,
  type CodeWorkspace,
  type LocalCommand,
  type TerminalEntry,
} from '../workspace'

type Props = {
  workspace: CodeWorkspace
  state: CodeState
  previous?: TerminalEntry
  close: () => void
  open: (path: string) => void
  run: (action: LocalCommand) => void
}
type Prepared = { task: Task; action: Extract<LocalCommand, { type: 'native' }> }
const phases = { pre: '前置', main: '主任务', post: '后置' }
const problem = (e: unknown) => (e instanceof Error ? e.message : '暂时无法准备任务。')

export default function TaskPicker({ workspace, state, previous, run, close, open }: Props) {
  const project = state.project!
  const { lease } = project
  const [revision, refresh] = useState(0)
  const [listing, receive] = useState<Catalog>()
  const [message, notice] = useState('')
  const [name, choose] = useState(previous?.task?.name)
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(80)
  const [ready, review] = useState<Prepared>()
  const [error, issue] = useState('')
  const used = useRef<LocalCommand | null>(null)
  const query = filter.trim().toLowerCase()
  const matches =
    listing?.tasks.filter(
      (item) =>
        !query ||
        item.name.toLowerCase().includes(query) ||
        taskLabels[item.kind].toLowerCase().includes(query),
    ) ?? []
  const selected = matches.find((item) => item.name === name)
  const page = matches.slice(0, limit)
  if (selected && !page.includes(selected)) page.push(selected)
  const busy = state.running || state.writing || state.opening
  const blocked = dirtyInputs(state, selected?.entries)
  const drafts = state.tabs.filter(dirty).length
  const available = selected && ready?.task === selected && !blocked && !busy ? ready.action : undefined
  const reload = () => {
    setFilter('')
    setLimit(80)
    receive(undefined)
    notice('')
    issue('')
    refresh((v) => v + 1)
  }
  function view(path: string) {
    if (project.lease !== workspace.project?.lease) return
    close()
    open(path)
  }

  useEffect(() => {
    let live = true
    void savedCatalog(workspace, lease)
      .then((next) => {
        if (!live) return
        receive(next)
        choose((value) => value ?? next.tasks[0]?.name)
      })
      .catch((e) => {
        if (live) notice(problem(e))
      })
    return () => {
      live = false
    }
  }, [workspace, lease, revision])

  useEffect(() => {
    review(undefined)
    issue('')
    if (!selected || !listing || blocked || busy) return
    let live = true
    let action: Prepared['action'] | undefined
    const release = (item: Prepared['action']) => void workspace.discard(item.plan).catch(() => {})
    void prepareTask(workspace, lease, selected, listing.version)
      .then((item) => {
        if (item.type !== 'native') throw Error('无法核对本机项目命令。')
        if (!live) return release(item)
        action = item
        if (item.plan.task?.version !== listing.version || item.plan.task.name !== selected.name)
          throw Error('任务计划与清单不一致，请先刷新。')
        review({ task: selected, action: item })
      })
      .catch((e) => {
        if (live) issue(problem(e))
      })
    return () => {
      live = false
      if (action && action !== used.current) release(action)
    }
  }, [workspace, lease, listing, selected, blocked, busy])

  function submit() {
    if (!available || used.current || workspace.project?.lease !== lease) return
    used.current = available
    close()
    run(available)
  }

  return (
    <Modal
      title="项目任务"
      extra="lyc-task-dialog"
      close={close}
      hint={project.name + ' · 已保存的 package.json'}
      headerControls={
        <button
          className="btn sm"
          type="button"
          onClick={reload}
          disabled={busy}
          aria-label="重新读取项目任务"
        >
          <RefreshCw size={14} /> 刷新
        </button>
      }
      foot={
        <>
          <button type="button" className="text-btn" disabled={busy} onClick={() => view(manifestPath)}>
            <FileCode size={15} />
            查看清单
          </button>
          <button className="btn" type="button" onClick={close}>
            取消
          </button>
          <button className="btn primary" type="button" onClick={submit} disabled={!available}>
            <Play size={15} />
            执行一次
          </button>
        </>
      }
    >
      {message ? (
        <p className="lyc-task-warning" role="alert">
          {message}
        </p>
      ) : !listing ? (
        <p role="status">
          <Spinner /> 正在核对任务清单…
        </p>
      ) : !listing.tasks.length ? (
        <div className="lyc-task-none">
          <strong>清单中没有可选的单次检查任务。</strong>
          <p>这里只列出能识别的测试、类型检查、构建和 Lint。你可以查看清单，手动核对其他脚本。</p>
        </div>
      ) : (
        <div className="lyc-task-body">
          <nav aria-label="选择项目任务">
            {listing.tasks.length > 10 && (
              <input
                className="input"
                type="search"
                aria-label="筛选任务"
                placeholder="筛选任务"
                maxLength={64}
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value)
                  setLimit(80)
                }}
              />
            )}
            {(Object.keys(taskLabels) as Kind[]).map((kind) => {
              const names = page.filter((item) => item.kind === kind)
              return names.length ? (
                <section key={kind}>
                  <h3>{taskLabels[kind]}</h3>
                  {names.map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      aria-pressed={item === selected}
                      title={item.name}
                      onClick={() => choose(item.name)}
                    >
                      <span>{item.name}</span>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </section>
              ) : null
            })}
            {matches.length > page.length && (
              <button type="button" onClick={() => setLimit(limit + 80)}>
                查看更多 · {matches.length - page.length}
              </button>
            )}
            {!!listing.omitted && <small>另有 {listing.omitted} 项脚本未列入</small>}
          </nav>
          <div className="lyc-task-review">
            <p className="lyc-task-notice">
              {drafts ? drafts + ' 个未保存的草稿不会参与。' : ''}
              只运行可信项目。项目脚本可能加载插件、改动文件或联网。依赖需已安装。
            </p>
            <div className="lyc-task-dir">
              <span>工作目录</span>
              <code>{available?.plan.taskRoot || project.location || project.name}</code>
              <span>清单版本</span>
              <code title={listing.version}>{listing.version.slice(0, 12)}</code>
            </div>
            {previous?.task && previous.task.version !== listing.version && (
              <p className="lyc-task-warning">清单在上次核对后有更新，以下为当前保存版。</p>
            )}
            {!selected ? (
              <p role="status">
                {query
                  ? matches.length
                    ? '请选择要核对的任务。'
                    : '没有匹配的任务。'
                  : '原任务已更改或移除，请重新选择。'}
              </p>
            ) : (
              <>
                <h3>npm run {selected.name}</h3>
                <ol className="lyc-task-phases">
                  {selected.stages.map((x) => (
                    <li key={x.phase}>
                      <div>
                        <b>{phases[x.phase]}</b> <code>{x.name}</code>
                      </div>
                      <pre>{x.body}</pre>
                    </li>
                  ))}
                </ol>
                {!!selected.entries.length && (
                  <div className="lyc-task-files">
                    {selected.entries.map((path) => (
                      <button
                        type="button"
                        key={path}
                        disabled={busy}
                        title={'查看 ' + path}
                        onClick={() => view(path)}
                      >
                        <FileCode size={13} />
                        {path}
                      </button>
                    ))}
                  </div>
                )}
                {blocked ? (
                  <p className="lyc-task-warning" role="alert">
                    请先保存清单或任务入口的修改。
                  </p>
                ) : error ? (
                  <p className="lyc-task-warning" role="alert">
                    {error}
                  </p>
                ) : available ? (
                  <details key={available.plan.id} className="lyc-task-detail">
                    <summary>完整命令与版本核对</summary>
                    <pre>{available.plan.preview}</pre>
                  </details>
                ) : (
                  <p role="status">{busy ? '请先等待当前操作结束。' : '正在核对本机运行环境…'}</p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

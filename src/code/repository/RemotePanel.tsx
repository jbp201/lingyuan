import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CloudDownload, GitFork, GitPullRequest, Link2 } from 'lucide-react'
import { Spinner } from '../../ui/primitives'
import type {
  RemoteIntent,
  RemoteOverview,
  RemotePlan,
  RemoteReceipt,
  RepositoryOverview,
} from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { problem } from './History'
import Clone, { EndpointField } from './Clone'
import RemoteReview from './RemoteReview'
import './remote.css'

export function RemotePanel({
  workspace,
  lease,
  overview,
  busy,
  request,
  refresh,
  done,
}: {
  workspace: CodeWorkspace
  lease: string
  overview: RepositoryOverview
  busy: boolean
  request?: RemoteIntent
  refresh: () => void
  done: (receipt: RemoteReceipt) => void
}) {
  const [data, show] = useState<RemoteOverview>()
  const [selected, choose] = useState('')
  const [branch, name] = useState('')
  const [error, warn] = useState('')
  const [loading, load] = useState(true)
  const [progress, wait] = useState(false)
  const [plan, review] = useState<RemotePlan>()
  const [cloning, clone] = useState(false)
  const [adding, add] = useState(false)
  const mounted = useRef(false)
  const auto = useRef(request)
  const active = useRef<RemotePlan | undefined>(undefined)
  const submitting = useRef(false)
  const pending = useRef(false)
  const current = data?.entries.find((item) => item.name === selected)
  const working = busy || loading || progress
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (active.current) {
        if (submitting.current) void workspace.stopRemote(active.current).catch(() => {})
        else void workspace.discard(active.current).catch(() => {})
      }
    }
  }, [workspace, lease])
  useEffect(() => {
    let live = true
    load(true)
    warn('')
    void workspace.repositoryRemotes(lease).then(
      (value) => {
        if (!live) return
        const preferred = value.entries[0]
        show(value)
        choose(preferred?.name ?? '')
        name(preferred?.branch ?? value.branch)
        add(false)
        load(false)
        if (auto.current) {
          const intent = auto.current
          auto.current = undefined
          void prepare(intent)
        }
      },
      (reason) => {
        if (live) {
          load(false)
          show(undefined)
          warn(problem(reason))
        }
      },
    )
    return () => {
      live = false
    }
  }, [overview, workspace, lease])
  async function prepare(intent: RemoteIntent) {
    if (pending.current || active.current) return
    pending.current = true
    wait(true)
    warn('')
    try {
      const draft = await workspace.prepareRemote(intent, lease)
      if (!mounted.current) {
        await workspace.discard(draft)
        return
      }
      active.current = draft
      review(draft)
    } catch (e) {
      if (mounted.current) warn(problem(e))
    } finally {
      pending.current = false
      if (mounted.current) wait(false)
    }
  }
  function start(kind: 'fetch' | 'push' | 'advance') {
    if (working || !current || !branch.trim()) return
    void prepare({ kind, remote: current.name, branch: branch.trim() })
  }
  function cancel() {
    if (submitting.current) return
    if (active.current) void workspace.discard(active.current).catch(() => {})
    active.current = undefined
    if (error) refresh()
    warn('')
    review(undefined)
  }
  async function confirm() {
    if (submitting.current || !active.current) return
    const next = active.current
    submitting.current = true
    wait(true)
    warn('')
    try {
      const receipt = await workspace.applyRemote(next)
      active.current = undefined
      if (mounted.current) {
        review(undefined)
        done(receipt)
      }
    } catch (e) {
      if (mounted.current) warn(problem(e))
    } finally {
      submitting.current = false
      if (mounted.current) wait(false)
    }
  }
  return (
    <div className="lyr-remotes">
      <div className="lyr-remote-head">
        <div>
          <h3>远程仓库</h3>
          <small>显示上次获取的本机记录，打开面板不会联网。</small>
        </div>
        <button type="button" className="btn sm" disabled={progress || busy} onClick={() => clone(true)}>
          <GitFork size={15} />
          克隆仓库
        </button>
      </div>
      {loading && <Spinner />}
      {data && (
        <div className="lyr-connect">
          <section>
            {data.entries.length > 1 && (
              <label>
                远程名称
                <select
                  className="lyc-input"
                  value={selected}
                  onChange={(event) => {
                    const item = data.entries.find((v) => v.name === event.target.value)
                    if (item) {
                      choose(item.name)
                      name(item.branch)
                    }
                  }}
                  disabled={working}
                >
                  {data.entries.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} · {v.host}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {current && (
              <>
                <div className="lyr-endpoint">
                  <Link2 size={17} />
                  <span>
                    <strong>
                      <bdi>{current.name}</bdi> · <bdi>{current.host}</bdi>
                    </strong>
                    <bdi>{current.project}</bdi>
                  </span>
                </div>
                <dl className="lyr-direction">
                  <div>
                    <dt>本地分支</dt>
                    <dd>
                      <bdi>{data.branch}</bdi>
                      <code>{data.head?.slice(0, 10) ?? '尚未提交'}</code>
                    </dd>
                  </div>
                  {current.tracked && (
                    <div>
                      <dt>已关联</dt>
                      <dd>
                        <bdi>
                          {current.name}/{current.branch}
                        </bdi>
                        <code>{current.head?.slice(0, 10) ?? '尚未获取'}</code>
                      </dd>
                    </div>
                  )}
                </dl>
                {!current.tracked && (
                  <label>
                    目标分支
                    <input
                      className="lyc-input"
                      spellCheck={false}
                      autoComplete="off"
                      value={branch}
                      disabled={working}
                      onChange={(e) => name(e.target.value)}
                    />
                  </label>
                )}
                {current.tracked && current.head && (
                  <div className="lyr-sync-count">
                    <span>
                      <ArrowUp size={15} />
                      领先 {overview.ahead}
                    </span>
                    <span>
                      <ArrowDown size={15} />
                      落后 {overview.behind}
                    </span>
                  </div>
                )}
                {!current.tracked && <small>首次成功推送后，将当前分支与目标分支关联。</small>}
                {!data.head && <small>完成首次提交后才能推送。已有远程项目可直接克隆。</small>}
              </>
            )}
            {data.blocked && <p>{data.blocked}</p>}
            {!current && !data.canAdd && !data.blocked && <p>没有可用的标准 HTTPS 远程。</p>}
            {!!data.skipped && (
              <small>
                已略去 {data.skipped} 个无法直接核对的远程。特殊地址、多目标配置请用原 Git 工具处理。
              </small>
            )}
            {data.canAdd && current && (
              <button className="text-btn" type="button" disabled={working} onClick={() => add(!adding)}>
                {adding ? '取消添加' : '另添加 origin'}
              </button>
            )}
            {data.canAdd && (!current || adding) && (
              <>
                <h3>添加 origin</h3>
                <EndpointField
                  label="核对地址"
                  busy={working}
                  act={(url) => void prepare({ kind: 'origin', url })}
                />
              </>
            )}
          </section>
          {current && (
            <section className="lyr-remote-actions">
              <button type="button" disabled={working || !branch.trim()} onClick={() => start('fetch')}>
                <CloudDownload size={18} />
                <span>
                  <strong>获取更新</strong>
                  <small>下载目标分支，保留工作文件。</small>
                </span>
              </button>
              <button
                type="button"
                disabled={working || !data.head || !branch.trim()}
                onClick={() => start('advance')}
              >
                <GitPullRequest size={18} />
                <span>
                  <strong>审阅并快进</strong>
                  <small>核对已获取的提交和文件差异。仅在能直接前移时应用。</small>
                </span>
              </button>
              <button
                type="button"
                disabled={working || !data.head || !branch.trim()}
                onClick={() => start('push')}
              >
                <ArrowUp size={18} />
                <span>
                  <strong>推送分支</strong>
                  <small>核对接收项目、目标分支和提交范围。不能强制推送。</small>
                </span>
              </button>
            </section>
          )}
        </div>
      )}
      {progress && !plan && (
        <p role="status">
          <Spinner /> 正在本机核对…
        </p>
      )}
      {!!error && !plan && (
        <p role="alert" className="lyc-error">
          {error}
        </p>
      )}
      {plan && (
        <RemoteReview
          key={plan.id}
          workspace={workspace}
          plan={plan}
          busy={progress}
          issue={error}
          approve={() => void confirm()}
          cancel={cancel}
          stop={() => void workspace.stopRemote(plan).catch(() => {})}
        />
      )}
      {cloning && <Clone workspace={workspace} close={() => clone(false)} />}
    </div>
  )
}

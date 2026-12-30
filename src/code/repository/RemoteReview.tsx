import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Check, Download, GitPullRequest, Link2, Upload } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import { CompareModal, type Comparison } from '../DiffView'
import type { CodeWorkspace } from '../workspace'
import type { RemotePlan } from '../contracts'
import { FileRows, problem } from './History'
import '../code.css'
import './repository.css'
import './remote.css'

interface Props {
  workspace: CodeWorkspace
  plan: RemotePlan
  approve: () => void
  cancel: () => void
  busy?: boolean
  issue?: string
  stop?: () => void
  inline?: boolean
}

function Surface({ inline, ...props }: ComponentProps<typeof Modal> & { inline?: boolean }) {
  if (!inline) return <Modal {...props} />
  return (
    <section
      aria-label="核对 Git 远程操作"
      className="approval ly-agent-sync lyr-confirm lyr-remote-review"
    >
      <header>
        <strong>{props.title}</strong>
      </header>
      {props.children}
      <div className="row end wrap">{props.foot}</div>
    </section>
  )
}

const actions = {
  origin: ['添加 origin', Link2],
  fetch: ['获取更新', Download],
  advance: ['快进当前分支', GitPullRequest],
  push: ['推送分支', Upload],
} as const

export function AccessNote({ auth }: { auth: RemotePlan['auth'] }) {
  if (auth === 'local') return null
  return (
    <p className="lyr-access">
      {auth === 'manager'
        ? '使用本机已配置的凭据管理器，不弹出登录窗口。'
        : '仅可匿名访问。私有仓库或推送可能需要先在本机 Git 中登录。'}
    </p>
  )
}

/** Review-only surface, usable from the desk and a local chat approval.
 * This component never initiates a write or stores the plan in a thread. */
export default function RemoteReview(props: Props) {
  return <Review key={props.plan.id} {...props} />
}
function Review({ workspace, plan, approve, cancel, busy = false, issue = '', stop, inline }: Props) {
  const [error, warn] = useState('')
  const [preview, view] = useState<Comparison>()
  const [reading, wait] = useState(false)
  const [stopping, stopped] = useState(false)
  const [label, Icon] = actions[plan.kind]
  const current = useRef(plan.id)
  const once = useRef(false)
  const outgoing = plan.kind === 'push'
  const updating = plan.kind === 'advance'
  const network = outgoing || plan.kind === 'fetch'
  const [reviewed, check] = useState(false)
  useEffect(() => {
    if (busy) return
    const timer = setTimeout(
      () => warn('审阅已过期，请返回刷新后再核对。'),
      Math.max(0, plan.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [plan.expires, busy])
  async function compare(path: string) {
    wait(true)
    try {
      const patch = await workspace.remoteTransition(plan, path)
      view({ path, title: '快进差异', patch, hint: path, locatable: false })
    } catch (e) {
      warn(problem(e))
    } finally {
      wait(false)
    }
  }
  const disabled = busy || reading || !!issue || !!error || (outgoing && !reviewed)
  return (
    <Surface
      inline={inline}
      title={'确认' + label}
      hint={workspace.project?.location || workspace.project?.name}
      extra="lyc-modal lyr-confirm lyr-remote-review"
      close={() => {
        if (!busy) cancel()
      }}
      foot={
        <>
          {busy && network && stop ? (
            <button
              type="button"
              className="btn"
              disabled={stopping}
              onClick={() => {
                stopped(true)
                stop()
              }}
            >
              {stopping ? '正在停止' : '停止'}
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy} onClick={cancel}>
              {issue || error ? '返回' : '取消'}
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={disabled}
            onClick={() => {
              if (disabled || once.current || current.current !== plan.id) return
              if (plan.expires <= Date.now() || plan.lease !== workspace.project?.lease) {
                warn('仓库或审阅已变化，请重新核对。')
                return
              }
              once.current = true
              approve()
            }}
          >
            {busy ? <Spinner /> : outgoing ? <Upload size={15} /> : <Check size={15} />}
            {busy ? '正在处理' : label}
          </button>
        </>
      }
    >
      <div className="lyr-confirm-body">
        <div className="lyr-endpoint">
          <Icon size={19} />
          <span>
            <strong>
              <bdi>{plan.host}</bdi>
            </strong>
            <bdi>{plan.project}</bdi>
          </span>
        </div>
        {plan.kind === 'origin' ? (
          <p>
            只在当前仓库保存 HTTPS 地址，名称为 <bdi>origin</bdi>。本次不联网或上传文件。
          </p>
        ) : (
          <>
            <dl className="lyr-direction">
              {(outgoing
                ? [
                    ['从本地', plan.branch, plan.head],
                    ['到远程', plan.remote + '/' + plan.target, plan.targetHead],
                  ]
                : updating
                  ? [
                      ['跟踪记录', plan.remote + '/' + plan.target, plan.targetHead],
                      ['更新本地', plan.branch, plan.head],
                    ]
                  : [
                      ['从远程', plan.remote + '/' + plan.target, null],
                      ['更新跟踪', plan.remote + '/' + plan.target, plan.targetHead],
                    ]
              ).map(([title, ref, head]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>
                    <bdi>{ref}</bdi>
                    {head && <code title={head}>{head.slice(0, 12)}</code>}
                  </dd>
                </div>
              ))}
            </dl>
            {plan.kind === 'fetch' && (
              <p>只从所选仓库下载此分支的对象，更新本机跟踪记录。工作文件、当前分支和草稿保持原样。</p>
            )}
            {outgoing && (
              <>
                <p>
                  {plan.targetHead
                    ? '推送前核对远程分支，只允许普通推送。'
                    : '先核对远程是否已有此分支，再尝试发布。'}
                  {plan.track ? '成功后将此分支关联到上述上游。' : ''}
                </p>
                <p>
                  会上传提交及可达历史，可能包含作者邮箱、旧版本和已删除的文件。未提交的工作文件和草稿不参与。
                </p>
              </>
            )}
            {updating && (
              <p>
                仅使用本机已获取的记录，直接前移当前分支。若分支分叉或相关文件已变化，将停止快进。
                {plan.carried ? '未受影响的本地改动会保留。' : ''}
              </p>
            )}
            {plan.count > 0 && (
              <div>
                <strong>
                  {outgoing ? '待推送' : '待快进'} · {plan.count} 个提交
                </strong>
                <ol className="lyr-commits">
                  {plan.commits.map((commit, i) => (
                    <li key={i}>
                      <code>{commit.short}</code>
                      <span>{commit.subject}</span>
                    </li>
                  ))}
                </ol>
                {plan.count > plan.commits.length && (
                  <small>
                    这里只列出最近 {plan.commits.length} 条。
                    {outgoing ? '可在提交历史中核对其他记录。' : '请逐个核对本次文件差异。'}
                  </small>
                )}
              </div>
            )}
            {updating && (
              <>
                <strong>工作文件 · {plan.files.length}</strong>
                <FileRows
                  files={plan.files}
                  show={(file) => void compare(file.path)}
                  disabled={reading || busy}
                />
              </>
            )}
          </>
        )}
        <AccessNote auth={plan.auth} />
        {outgoing && (
          <label className="lyr-ack">
            <input
              type="checkbox"
              checked={reviewed}
              disabled={busy}
              onChange={(e) => check(e.target.checked)}
            />
            已核对接收项目、分支和提交范围
          </label>
        )}
        {(issue || error) && (
          <p className="lyc-error" role="alert">
            {issue || error}
          </p>
        )}
      </div>
      {preview && <CompareModal value={preview} close={() => view(undefined)} open={() => {}} />}
    </Surface>
  )
}

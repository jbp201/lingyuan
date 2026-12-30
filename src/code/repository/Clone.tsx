import { useEffect, useRef, useState } from 'react'
import { Check, FolderOpen, GitFork } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import type { CodeWorkspace } from '../workspace'
import { address, endpointURL, type ClonePlan, type CloneReceipt } from './remotes'
import { AccessNote } from './RemoteReview'
import { problem } from './History'
import './remote.css'

export function EndpointField({
  label,
  act,
  busy,
}: {
  label: string
  act: (value: string) => void
  busy: boolean
}) {
  const [input, set] = useState('')
  const [error, warn] = useState('')
  function change(value: string) {
    const next = value.trim()
    if (
      /[@#?%\s\\]/.test(next) ||
      (next.replace(/^https?:\/\//, '').includes(':') && next.includes('//')) ||
      /\/(?:gh[porsu]_|glpat-|github_pat_|sk-|gitea_)/i.test(next)
    ) {
      set('')
      warn('请只填写 HTTPS 仓库地址，移除账号、密钥和额外参数。')
      return
    }
    set(next)
    warn('')
  }
  return (
    <form
      className="lyr-endpoint-field"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        try {
          const url = endpointURL(address(input))
          warn('')
          act(url)
        } catch (e) {
          warn(problem(e))
        }
      }}
    >
      <label>
        <span>仓库 HTTPS 地址</span>
        <input
          className="lyc-input"
          inputMode="url"
          value={input}
          spellCheck={false}
          autoComplete="off"
          maxLength={520}
          disabled={busy}
          placeholder="https://"
          onChange={(e) => change(e.currentTarget.value)}
        />
      </label>
      <small>只填仓库链接。不要填账号、密码或令牌。</small>
      {error && (
        <p role="alert" className="lyc-error">
          {error}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={busy || !input}>
        {busy ? <Spinner /> : <FolderOpen size={15} />}
        {label}
      </button>
    </form>
  )
}

export default function Clone({ workspace, close }: { workspace: CodeWorkspace; close: () => void }) {
  const [plan, review] = useState<ClonePlan>()
  const [result, done] = useState<CloneReceipt>()
  const [issue, warn] = useState('')
  const [busy, wait] = useState(false)
  const [stopping, stopped] = useState(false)
  const active = useRef<ClonePlan | undefined>(undefined)
  const live = useRef(true)
  const pending = useRef(false)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      if (active.current) void workspace.cancelClone(active.current).catch(() => {})
    }
  }, [workspace])
  async function choose(url: string) {
    if (pending.current) return
    pending.current = true
    wait(true)
    warn('')
    try {
      const proposal = await workspace.prepareClone(url)
      if (proposal) {
        if (!live.current) {
          await workspace.cancelClone(proposal)
          return
        }
        active.current = proposal
        review(proposal)
      }
    } catch (e) {
      warn(problem(e))
    } finally {
      wait(false)
      pending.current = false
    }
  }
  function back() {
    if (pending.current) return
    if (active.current) void workspace.cancelClone(active.current).catch(() => {})
    active.current = undefined
    review(undefined)
    warn('')
  }
  async function apply() {
    if (!plan || pending.current || plan.id !== active.current?.id) return
    pending.current = true
    wait(true)
    stopped(false)
    try {
      done(await workspace.applyClone(plan))
    } catch (e) {
      warn(problem(e))
    } finally {
      active.current = undefined
      wait(false)
      pending.current = false
    }
  }
  async function open(id: string) {
    if (pending.current) return
    pending.current = true
    wait(true)
    try {
      await workspace.reopenFolder(id)
      close()
    } catch (e) {
      warn(problem(e))
    } finally {
      wait(false)
      pending.current = false
    }
  }
  return (
    <Modal
      title={result ? '已克隆仓库' : plan ? '确认克隆' : '克隆仓库'}
      extra="lyc-modal lyr-confirm lyr-remote-review"
      close={() => {
        if (!pending.current) close()
      }}
      foot={
        result ? (
          <>
            <button className="btn" type="button" disabled={busy} onClick={close}>
              完成
            </button>
            {result.folderId && (
              <button
                className="btn primary"
                type="button"
                disabled={busy}
                onClick={() => void open(result.folderId!)}
              >
                <FolderOpen size={15} />
                打开项目
              </button>
            )}
          </>
        ) : plan ? (
          <>
            {busy ? (
              <button
                className="btn"
                type="button"
                disabled={stopping}
                onClick={() => {
                  stopped(true)
                  void workspace.cancelClone(plan).catch(() => {})
                }}
              >
                {stopping ? '正在停止' : '停止'}
              </button>
            ) : (
              <button className="btn" type="button" onClick={back}>
                返回
              </button>
            )}
            <button
              className="btn primary"
              type="button"
              disabled={busy || !!issue}
              onClick={() => void apply()}
            >
              {busy ? <Spinner /> : <GitFork size={16} />}
              {busy ? '正在克隆' : '克隆到此处'}
            </button>
          </>
        ) : undefined
      }
    >
      <div className="lyr-confirm-body">
        {result ? (
          <>
            <div className="lyr-endpoint">
              <Check size={19} />
              <bdi>{result.target}</bdi>
            </div>
            <p>
              当前分支 <bdi>{result.branch}</bdi> {result.head?.slice(0, 10) ?? '· 暂无提交'}
            </p>
            {result.notice && <p>{result.notice}</p>}
          </>
        ) : plan ? (
          <>
            <div className="lyr-endpoint">
              <GitFork size={19} />
              <span>
                <strong>
                  <bdi>{plan.host}</bdi>
                </strong>
                <bdi>{plan.project}</bdi>
              </span>
            </div>
            <p>存放到本机空文件夹</p>
            <bdi>{plan.target}</bdi>
            <p>
              将下载 Git
              仓库和提交历史，检出默认分支。成功后加入最近文件夹，不自动打开、运行代码或初始化子模块。
            </p>
            <AccessNote auth={plan.auth} />
          </>
        ) : (
          <>
            <p>选择一个空文件夹。下一步核对地址和位置，确认后再连接远程。</p>
            <EndpointField label="选择空文件夹" act={(url) => void choose(url)} busy={busy} />
          </>
        )}
        {issue && (
          <p className="lyc-error" role="alert">
            {issue}
          </p>
        )}
      </div>
    </Modal>
  )
}

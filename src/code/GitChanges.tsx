import { memo, useState } from 'react'
import { ChevronRight, GitBranch, RefreshCw } from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import type { GitFile, GitLayer, GitSummary } from './contracts'
import type { CodeState, CodeWorkspace } from './workspace'
import type { Comparison } from './DiffView'

type Props = {
  inventory: CodeState['files']
  blocked: boolean
  workspace: CodeWorkspace
  compare: (view: Comparison) => void
}
const captions: Record<GitLayer, string> = { working: '未暂存', staged: '已暂存', untracked: '未跟踪' }
const statusNames: Record<string, string> = {
  '?': '未跟踪',
  M: '已修改',
  A: '已添加',
  D: '已删除',
  T: '类型变更',
  U: '冲突',
}
const code = (file: GitFile, layer: GitLayer) => (layer === 'staged' ? file.index : file.work)

export const GitChanges = memo(function GitChanges({ inventory, blocked, workspace, compare }: Props) {
  const [snapshot, store] = useState<{ data: GitSummary; files: CodeState['files'] }>()
  const [filter, find] = useState('')
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const status = snapshot?.data
  const needle = filter.trim().toLowerCase()
  const files = status?.files.filter((file) => file.path.toLowerCase().includes(needle)) ?? []
  const locks = busy || blocked
  const groups: Record<GitLayer, GitFile[]> = {
    staged: files.filter((file) => file.index !== '.'),
    working: files.filter((file) => file.work !== '.' && file.work !== '?'),
    untracked: files.filter((file) => file.work === '?'),
  }
  async function read(work: () => Promise<void>) {
    if (locks) return
    working(true)
    warn('')
    try {
      await work()
    } catch (error) {
      warn(error instanceof Error ? error.message : 'Git 不可用，仍可使用本机备份。')
    } finally {
      working(false)
    }
  }
  function load() {
    void read(async () => {
      store({ data: await workspace.gitStatus(), files: inventory })
    })
  }
  function inspect(file: GitFile, layer: GitLayer) {
    void read(async () => {
      const view = await workspace.gitPatch(file.path, layer)
      const dirty = workspace.isDirty(file.path)
      const locatable = !view.deleted && !dirty && !(layer === 'staged' && file.work !== '.')
      const range =
        layer === 'untracked' ? '新文件' : layer === 'staged' ? 'HEAD 与暂存区' : '暂存区与工作区'
      compare({
        path: file.path,
        origin: layer,
        title: captions[layer] + ' · ' + statusNames[code(file, layer)],
        patch: view.patch,
        hint:
          range +
          (dirty
            ? ' · 本次差异不包含未保存草稿。'
            : !locatable
              ? ' · 当前文件与此版本不同。'
              : ' · 点击行号在编辑器中定位。'),
        locatable,
      })
    })
  }
  return (
    <section className="lyc-git">
      <div className="lyc-changes-title">
        <GitBranch size={15} />
        <strong title={status?.branch}>{status?.branch || 'Git 变更'}</strong>
        {busy ? (
          <Spinner />
        ) : (
          status && (
            <IconButton label="刷新 Git 状态" icon={RefreshCw} size={14} disabled={locks} onClick={load} />
          )
        )}
      </div>
      {!status ? (
        <button
          className="lyc-button"
          onClick={load}
          disabled={locks}
          title="仅查询已打开项目的分支与文件变更，不提交或拉取"
        >
          读取 Git 状态
        </button>
      ) : (
        <>
          <div className="lyc-git-caption">
            {status.files.length} 个文件 · 已保存内容
            {!!(status.ahead || status.behind) && (
              <span>
                ↑{status.ahead} ↓{status.behind}
              </span>
            )}
          </div>
          {snapshot.files !== inventory && (
            <button className="text-btn" disabled={locks} onClick={load}>
              目录已刷新，重新读取 Git
            </button>
          )}
          {status.files.length > 8 && (
            <input
              aria-label="筛选 Git 变更"
              className="lyc-input"
              placeholder="筛选变更"
              value={filter}
              onChange={(e) => find(e.target.value)}
            />
          )}
          {(['working', 'staged', 'untracked'] as GitLayer[]).map((layer) => {
            const list = groups[layer]
            return list.length ? (
              <details key={layer} open>
                <summary>
                  {captions[layer]} · {list.length}
                </summary>
                {list.map((file) => (
                  <button
                    className="lyc-path-diff"
                    key={file.path}
                    disabled={locks}
                    data-git-layer={layer}
                    data-git-path={file.path}
                    onClick={() => inspect(file, layer)}
                    title={file.path + ' · ' + statusNames[code(file, layer)]}
                  >
                    <b data-flag={code(file, layer)}>{code(file, layer)}</b>
                    <span>{file.path}</span>
                    <ChevronRight size={13} />
                  </button>
                ))}
              </details>
            ) : null
          })}
          {(status.truncated || !!status.skipped) && (
            <p className="lyc-inset">
              {status.skipped > 0 ? '已略去 ' + status.skipped + ' 个私密或不支持的路径。' : ''}
              {status.truncated ? '仅显示前 1,200 个文件。' : ''}
            </p>
          )}
        </>
      )}
      {error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
})

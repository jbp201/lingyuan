import { create } from 'zustand'
import { CheckCircle2, Download, FolderOpen, Square } from 'lucide-react'
import { safeError, warn } from '../core/app'
import { call } from '../platform/desktop'
import type { DownloadProgress, DownloadReceipt } from '../platform/verified-download'
import type { Release, ReleaseFile } from '../catalog/release'
import { formatBytes } from '../shared/lan'
import './local-download.css'

type Transfer = {
  file?: string
  state?: DownloadProgress
  receipt?: DownloadReceipt
  error?: string
}
const useTransfer = create<Transfer>(() => ({}))
const status = { choose: '选择文件夹', receive: '正在下载', check: '核对文件摘要', save: '保存文件' }
async function start(release: Release, file: ReleaseFile) {
  if (useTransfer.getState().state || !window.lingyuan || !release.signed || !file.local) return
  const id = crypto.randomUUID()
  useTransfer.setState({
    file: file.name,
    state: { id, received: 0, bytes: file.bytes, stage: 'choose' },
    error: undefined,
    receipt: undefined,
  })
  const stop = window.lingyuan.listen('release.progress', (value) => {
    const next = value as DownloadProgress
    if (next.id === id && useTransfer.getState().state?.id === id) useTransfer.setState({ state: next })
  })
  try {
    const saved = await call('release.download', { id, signed: release.signed, name: file.name })
    useTransfer.setState({ state: undefined, receipt: saved ?? undefined, file: saved?.file })
  } catch (e) {
    useTransfer.setState({ state: undefined, error: safeError(e) })
  } finally {
    stop()
  }
}
export function LocalDownload({ file, release }: { file: ReleaseFile; release: Release }) {
  const active = useTransfer((s) => !!s.state)
  if (!window.lingyuan || !release.signed || !file.local) return null
  return (
    <button
      className="btn sm ly-release-direct"
      aria-label={'下载并核对 ' + file.name}
      disabled={active}
      onClick={() => void start(release, file)}
    >
      <Download size={15} />
      本机下载
    </button>
  )
}

export function DownloadStatus() {
  const { file, state, receipt, error } = useTransfer()
  if (!file) return null
  return (
    <section className="ly-release-status">
      <strong dir="ltr">{file}</strong>
      {state && (
        <>
          <div className="ly-release-metrics">
            <span role="status">{status[state.stage]}</span>
            {state.stage === 'receive' && (
              <>
                <small>
                  {formatBytes(state.received)} / {formatBytes(state.bytes)}
                </small>
                <button
                  className="text-btn"
                  onClick={() => void call('release.cancel', state.id).catch(warn)}
                >
                  <Square size={14} />
                  停止
                </button>
              </>
            )}
          </div>
          <progress aria-label="下载进度" max={state.bytes} value={state.received} />
          <small>关闭此面板后仍会继续。请保持灵元运行，下载完成后核对结果。</small>
        </>
      )}
      {receipt && (
        <>
          <div className="ly-release-metrics">
            <span role="status">
              <CheckCircle2 size={16} />
              {receipt.reused ? '已核对现有文件' : '已下载并核对'} · {formatBytes(receipt.bytes)}
            </span>
            <button className="text-btn" onClick={() => void call('release.show', receipt.id).catch(warn)}>
              <FolderOpen size={16} />
              打开所在文件夹
            </button>
          </div>
          <small>与签名清单记录的大小和 SHA-256 一致。不会自动安装或运行。</small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

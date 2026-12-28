import { useState } from 'react'
import { Archive, Check, Download, FileSpreadsheet, FileText, Share2 } from 'lucide-react'
import { safeError } from '../core/app'
import { Modal } from '../ui/primitives'
import type { OrganizeProps, Preview, Progress } from './contracts'
import type { OrganizeDesk } from './session'
import { sizeLabel } from './plan'
import { bundle, csv, mime, spreadsheet, uniqueName, type Format } from './output'

export function JobProgress({ progress, stop }: { progress: Progress; stop: () => void }) {
  return (
    <div className="lyo-progress" role="status">
      <div>
        <strong>{progress.step}</strong>
        {progress.name && <small>{progress.name}</small>}
        {!progress.step.startsWith('等待系统') && (
          <button className="text-btn" onClick={stop}>
            停止
          </button>
        )}
      </div>
      <progress value={progress.done} max={Math.max(1, progress.count)} />
    </div>
  )
}

type Props = Pick<OrganizeProps, 'saveFile' | 'shareFile'> & {
  desk: OrganizeDesk
  preview: Preview
  close: () => void
  progress?: Progress
}
const types = [
  ['zip', '整理副本 ZIP', Archive],
  ['xlsx', 'Excel 清单', FileSpreadsheet],
  ['csv', 'CSV 清单', FileText],
] as const
export function ExportDialog({ desk, preview, saveFile, shareFile, close, progress }: Props) {
  const [format, set] = useState<Format>(preview.archive.length ? 'zip' : 'xlsx')
  const [original, paths] = useState(true)
  const [all, excluded] = useState(!preview.selected.length)
  const [position, change] = useState(0)
  const [completed, mark] = useState<Set<number>>(new Set())
  const [error, warn] = useState('')
  const archive = format === 'zip'
  const part = preview.archive[position]
  const rows = archive ? (part?.rows ?? []) : all ? preview.items : preview.selected
  const busy = !!progress
  const [success, report] = useState('')
  async function save(share = false) {
    if (!rows.length || busy) return
    warn('')
    report('')
    try {
      await desk.work('准备导出', async (job) => {
        const name = uniqueName(format, archive ? part.number : undefined)
        const output = archive
          ? await bundle(part, original, preview.cap, job)
          : format === 'xlsx'
            ? await spreadsheet(rows, original, job)
            : csv(rows, original)
        job.signal.throwIfAborted()
        if (!desk.live()) throw new Error('账号已切换，已取消本次导出。')
        job.progress({ step: share ? '等待系统分享' : '等待系统保存', count: 1, done: 1, name })
        await (share && shareFile ? shareFile : saveFile)(name, mime[format], output)
        report((share ? '已交给分享面板 · ' : '已保存 · ') + name + ' · ' + sizeLabel(output.byteLength))
        if (archive && !share) {
          const next = new Set(completed).add(part.number)
          mark(next)
          const index = preview.archive.findIndex((row) => !next.has(row.number))
          if (index >= 0) change(index)
        }
      })
    } catch (reason) {
      warn(
        reason instanceof DOMException && reason.name === 'AbortError'
          ? '已停止，未生成文件。'
          : safeError(reason),
      )
    }
  }
  return (
    <Modal
      title="导出整理结果"
      hint="只创建新文件。压缩包和清单不加密，分享前请核对所选内容。"
      extra="lyo-modal"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" onClick={close} disabled={busy}>
            完成
          </button>
          {shareFile && (
            <button className="btn" disabled={!rows.length || busy} onClick={() => void save(true)}>
              <Share2 size={15} />
              分享
            </button>
          )}
          <button
            className="btn primary"
            disabled={!rows.length || busy}
            onClick={() => void save()}
            data-organize-save=""
          >
            <Download size={15} />
            {archive && preview.archive.length > 1 ? '保存第 ' + part.number + ' 包' : '保存新文件'}
          </button>
        </>
      }
    >
      <div className="lyo-formats">
        {types.map(([id, label, Icon]) => (
          <button
            key={id}
            aria-pressed={format === id}
            data-organize-format={id}
            disabled={busy || (id === 'zip' && !preview.archive.length)}
            onClick={() => {
              set(id)
              report('')
              warn('')
            }}
          >
            <Icon size={18} />
            {label}
          </button>
        ))}
      </div>
      <div className="lyo-receipt">
        {archive && part ? (
          <>
            <strong>
              {part.rows.length} 份副本 · 原始大小 {sizeLabel(part.bytes)}
            </strong>
            <p>每包根目录附“整理索引.csv”，只列本包实际收录的文件。原始内容不变，来源压缩包保持原样。</p>
            {preview.skipped > 0 && (
              <button
                className="text-btn"
                disabled={busy}
                onClick={() => {
                  excluded(true)
                  set('csv')
                  warn('')
                  report('')
                }}
              >
                转到完整清单，包含 {preview.skipped} 份排除项
              </button>
            )}
            {preview.archive.length > 1 && (
              <>
                <label className="field">
                  <span>
                    选择要保存的分包 · 已保存 {completed.size} / {preview.archive.length}
                  </span>
                  <select disabled={busy} value={position} onChange={(e) => change(Number(e.target.value))}>
                    {preview.archive.map((entry, i) => (
                      <option key={entry.number} value={i}>
                        第 {entry.number} 包 · {entry.rows.length} 份 · {sizeLabel(entry.bytes)}
                        {completed.has(entry.number) ? ' · 已保存' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <p>每次只导出当前分包。保存后自动选中下一包，需再次点击保存。</p>
              </>
            )}
            <details>
              <summary>查看本包文件</summary>
              <div>
                {part.rows.map((row) => (
                  <span key={row.source.id}>{row.path}</span>
                ))}
              </div>
            </details>
          </>
        ) : (
          <>
            <strong>清单共 {rows.length.toLocaleString()} 行</strong>
            <p>包含输出路径、大小、分类、日期来源、去重结果、分包号和说明，不含原件数据。</p>
            <label className="lyo-check">
              <input
                type="checkbox"
                checked={all}
                disabled={busy}
                onChange={(e) => excluded(e.target.checked)}
              />
              同时列出 {preview.skipped} 份排除项（含重复文件）
            </label>
          </>
        )}
        <label className="lyo-check">
          <input
            type="checkbox"
            checked={original}
            disabled={busy}
            onChange={(e) => {
              paths(e.target.checked)
              mark(new Set())
            }}
          />
          索引中附原始相对路径
        </label>
      </div>
      {preview.skipped > 0 && (
        <p className="footnote">整理规则排除 {preview.skipped} 份，搜索和筛选仅影响预览。</p>
      )}
      {!!preview.indexOnly && (
        <p className="lyo-alert">
          {preview.indexOnly} 份文件超过单包容量 {sizeLabel(preview.cap)}，仅能列入 Excel 或 CSV 清单。
        </p>
      )}
      {success && (
        <p className="lyo-saved" role="status">
          <Check size={15} />
          {success}
        </p>
      )}
      {progress && <JobProgress progress={progress} stop={desk.abort} />}
      {error && (
        <p className="alert-panel" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}

import { useEffect, useState } from 'react'
import { Download, FileArchive, FileText, Library } from 'lucide-react'
import { safeError } from '../core/app'
import { asRanges } from '../scan/ranges'
import { Modal, Spinner } from '../ui/primitives'
import type { AssembleProps } from './contract'
import { fileStem, partition, partName, type SplitMode } from './pages'
import type { AssembleDesk } from './session'

export function ExportDialog({
  desk,
  props,
  close,
}: {
  desk: AssembleDesk
  props: AssembleProps
  close: () => void
}) {
  const { deck, progress } = desk.get()
  const { pages, sources, picked } = deck
  const [extract, setExtract] = useState(picked.size > 0 && picked.size < pages.length)
  const [mode, setMode] = useState<SplitMode>('one')
  const [size, setSize] = useState('1')
  const [cuts, setCuts] = useState('')
  const [title, setTitle] = useState(() =>
    sources.length === 1
      ? [...fileStem(sources[0].file.name)].slice(0, 40).join('') + ' · 组卷'
      : '合并资料',
  )
  const [problem, setProblem] = useState('')
  const [accepted, accept] = useState(false)
  const subset = extract ? pages.filter((p) => picked.has(p.id)) : pages
  const split = mode !== 'one'
  const stem = fileStem(title)
  const { parts, error } = partition(subset, mode, mode === 'cuts' ? cuts : size)
  const positions = new Map(pages.map((page, i) => [page, i + 1]))
  const numbers = (group: typeof pages) => asRanges(group.map((p) => positions.get(p)!))
  const byId = new Map(sources.map((s) => [s.id, s]))
  const marked = subset.filter((p) => byId.get(p.source)?.marked.includes(p.n))
  const layers = subset.some((p) => byId.get(p.source)?.layers)
  const review = !!marked.length || layers
  const disabled = !!progress || !stem || !parts.length || (review && !accepted)

  useEffect(
    () => () => {
      if (desk.get().progress?.phase === 'write') desk.cancel()
    },
    [desk],
  )

  function changeRange(selected: boolean) {
    setExtract(selected)
    setProblem('')
    accept(false)
    setCuts('')
    setSize('1')
    if (selected && picked.size < 2) setMode('one')
  }
  async function save(office: boolean) {
    if (disabled) return
    setProblem('')
    try {
      await desk.deliver(props, parts, stem, office)
      close()
    } catch (e) {
      setProblem(safeError(e))
    }
  }
  return (
    <Modal
      title="导出组卷"
      extra="lyasm-modal lyasm-export"
      close={progress ? desk.cancel : close}
      foot={
        progress ? (
          <>
            <span role="status">
              <Spinner /> {progress.title}
              {progress.total > 1 && ` ${progress.current}/${progress.total}`}
            </span>
            {progress.phase !== 'save' && (
              <button className="btn" onClick={desk.cancel}>
                取消生成
              </button>
            )}
          </>
        ) : (
          <>
            {problem && (
              <p className="lyasm-problem" role="alert">
                {problem}
              </p>
            )}
            {!split && (
              <button className="btn" disabled={disabled} onClick={() => void save(true)}>
                <Library size={16} />
                导入科研办公
              </button>
            )}
            <button className="btn primary" disabled={disabled} onClick={() => void save(false)}>
              <Download size={16} />
              {split ? '保存 ZIP' : '保存 PDF'}
            </button>
          </>
        )
      }
    >
      <fieldset className="lyasm-options" disabled={!!progress}>
        <div>
          <div className="switch-tabs" role="group" aria-label="导出页码">
            <button data-active={!extract} aria-pressed={!extract} onClick={() => changeRange(false)}>
              整卷 {pages.length} 页
            </button>
            <button
              data-active={extract}
              aria-pressed={extract}
              disabled={!picked.size}
              onClick={() => changeRange(true)}
            >
              已选 {picked.size} 页
            </button>
          </div>
          {extract && <p className="lyasm-numbers">仅提取卷内第 {numbers(subset)} 页</p>}
        </div>
        <label className="field">
          <span>导出方式</span>
          <select
            value={mode}
            disabled={subset.length < 2}
            onChange={(e) => {
              setMode(e.target.value as SplitMode)
              setProblem('')
            }}
          >
            <option value="one">合成一份 PDF</option>
            <option value="every">每隔固定页数拆分</option>
            <option value="cuts">指定分隔页拆分</option>
            <option value="source">按来源文件拆分</option>
          </select>
        </label>
        {mode === 'every' && (
          <label className="field">
            <span>每份页数</span>
            <input
              inputMode="numeric"
              value={size}
              maxLength={5}
              onChange={(e) => setSize(e.target.value)}
            />
            <small>填 1 可拆为单页 PDF。最后不足一份的页面会单独成册。</small>
          </label>
        )}
        {mode === 'cuts' && (
          <label className="field">
            <span>在哪几页之后分开</span>
            <input
              value={cuts}
              placeholder={subset.length > 4 ? '如 2, 4' : '如 1'}
              maxLength={2200}
              onChange={(e) => setCuts(e.target.value)}
            />
            <small>
              从{extract ? '已选的第一' : '卷内第一'}页开始计数，到 {subset.length}{' '}
              页结束。多个位置用逗号分隔。
            </small>
          </label>
        )}
        {mode === 'source' && (
          <p className="lyasm-hint">同一来源合成一份，保留卷内顺序。文件按首次出现的位置编号。</p>
        )}
        {error && (
          <p className="lyasm-problem" role="alert">
            {error}
          </p>
        )}
        <label className="field">
          <span>文件名</span>
          <input value={title} maxLength={96} onChange={(e) => setTitle(e.target.value)} />
          {stem && stem !== title.trim().replace(/\.(?:pdf|zip)$/i, '') && (
            <small>文件名已缩短或替换特殊字符，请核对下方预览。</small>
          )}
        </label>
        {!stem ? (
          <p className="lyasm-problem" role="alert">
            请输入文件名。
          </p>
        ) : (
          <div className="lyasm-result">
            <strong>
              {split ? <FileArchive size={18} /> : <FileText size={18} />}
              {stem}
              {split ? '.zip' : '.pdf'}
            </strong>
            {parts.length > 0 && (
              <p>
                共 {subset.length} 页 · {parts.length} 份 PDF
              </p>
            )}
            {parts.length > 1 && (
              <ol aria-label="拆分预览">
                {parts.map((part, i) => (
                  <li key={i}>
                    <span>{partName(stem, i)}</span>
                    <span>卷内第 {numbers(part)} 页</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
        {review && (
          <div className="lyasm-review">
            {!!marked.length && (
              <>
                <p>手写、印章或遮盖批注可能丢失，下方内容可能露出。</p>
                <p className="lyasm-marked">涉及卷内第 {numbers(marked)} 页。</p>
              </>
            )}
            {layers && <p>来源含可选图层。导出结果可能与预览不同，隐藏的内容可能显示。</p>}
            <label className="lyasm-check">
              <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
              我已核对页面，确认继续组卷
            </label>
          </div>
        )}
        <p className="lyasm-hint">
          保留原页内容，不带入批注、链接、书签和阅读笔记。隐藏内容可能仍在，敏感信息请先用随手扫描遮挡。
        </p>
      </fieldset>
    </Modal>
  )
}

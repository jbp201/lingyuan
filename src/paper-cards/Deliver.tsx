import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, FolderOpen, LibraryBig } from 'lucide-react'
import { openStudio } from '../core/app'
import { copyText } from '../core/clipboard'
import { platform } from '../platform'
import { Modal, Spinner } from '../ui/primitives'
import type { CitationStyle } from '../studio/model'
import { citeLabels } from '../studio/research/citations'
import { citations, formats, output, type Format } from './output'
import { saveCopy, type Selection } from './selection'

export default function Deliver({
  owner,
  selection,
  validate,
  close,
}: {
  owner: string
  selection: Selection
  validate: () => void
  close: () => void
}) {
  const [name, setName] = useState(() => '对话题录 ' + new Date().toLocaleDateString('sv-SE'))
  const [style, setStyle] = useState<CitationStyle>('gb')
  const [format, setFormat] = useState<Format>('bib')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')
  const [note, setNote] = useState('')
  const active = useRef(true)
  const { records } = selection
  const preview = useMemo(() => citations(records, style), [records, style])
  const title = name.trim()
  const unknown = records.filter((s) => s.type === 'other').length
  const partial = records.filter(
    (s) => s.type === 'journal' && (!s.publication || !s.volume || !s.issue || !s.pages),
  ).length
  const flagged = records.filter((s) => !!s.flag).length
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  async function run(action: () => Promise<string>) {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      validate()
      const message = await action()
      if (active.current) setNote(message)
    } catch (e) {
      if (active.current)
        setNote(
          e instanceof Error
            ? e.name === 'AbortError'
              ? '已取消。'
              : e.message
            : '操作未完成，请稍后重试。',
        )
    } finally {
      if (active.current) setBusy(false)
    }
  }
  function save() {
    void run(async () => {
      const id = await saveCopy(owner, title, style, selection, () => active.current)
      if (active.current) setSaved(id)
      return '已保存独立文献库，可在科研办公里继续编辑。'
    })
  }
  function download() {
    void run(async () => {
      const file = output(title, selection, style, format)
      await platform.saveFile(file.name, file.mime, file.bytes)
      return '已导出 ' + file.name
    })
  }
  return (
    <Modal
      title="题录预览与保存"
      hint={'共 ' + records.length + ' 条 · 按列表顺序'}
      extra="pc-modal pc-deliver"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          {note && (
            <div role="status" className="pc-note">
              {note}
            </div>
          )}
          <button className="btn" disabled={busy} onClick={close}>
            返回列表
          </button>
          {saved ? (
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => {
                void run(async () => {
                  openStudio({ kind: 'research', itemId: saved })
                  return ''
                })
              }}
            >
              <FolderOpen size={16} />
              打开文献库
            </button>
          ) : (
            <button className="btn primary" disabled={!title || busy} onClick={save}>
              {busy ? <Spinner /> : <LibraryBig size={16} />}保存为新文献库
            </button>
          )}
        </>
      }
    >
      <div className="pc-fields">
        <label>
          文献库或文件名
          <input
            value={name}
            maxLength={80}
            placeholder="填写名称"
            disabled={busy || !!saved}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          引文样式
          <select value={style} onChange={(e) => setStyle(e.target.value as CitationStyle)} disabled={busy}>
            {Object.entries(citeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {saved && (
        <p className="pc-status" data-ready="true">
          <Check size={15} />
          已另存。之后切换样式仅影响预览和文本导出。
        </p>
      )}
      <div className="pc-inline pc-heading">
        <b>参考文献</b>
        <button
          className="text-btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await copyText(preview)
              return '已复制 ' + records.length + ' 条参考文献。'
            })
          }
        >
          <Copy size={14} />
          复制引文
        </button>
      </div>
      <div className="pc-preview" tabIndex={0} role="region" aria-label="引文预览">
        {preview}
      </div>
      {!!unknown && (
        <p className="pc-hint">
          {unknown} 条缺少文献类型，暂按“其他”排版。可返回核对 DOI，或在文献库中补全。
        </p>
      )}
      {!!partial && <p className="pc-hint">{partial} 条期刊记录的刊名、卷、期或页码不全，缺项保持为空。</p>}
      {!!flagged && (
        <p className="pc-warning">
          {flagged} 条可能涉及撤回、撤稿或更正，请查阅原始发布记录。导出文件附注中会保留提醒。
        </p>
      )}
      <div className="pc-export">
        <select
          aria-label="导出格式"
          disabled={busy}
          value={format}
          onChange={(e) => setFormat(e.target.value as Format)}
        >
          {Object.entries(formats).map(([value, label]) => (
            <option key={value} value={value}>
              {label} (.{value})
            </option>
          ))}
        </select>
        <button className="btn" disabled={!title || busy} onClick={download}>
          <Download size={15} />
          导出文件
        </button>
      </div>
      <p className="pc-hint">
        导出为明文文件，只包含题录信息和出处，不含对话、查询词或附件。正式引用前请按投稿规范复核。
      </p>
    </Modal>
  )
}

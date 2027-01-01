import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileDown, FileCheck2, ShieldAlert } from 'lucide-react'
import { safeError } from '../../../core/app'
import { isDesktop, platform } from '../../../platform'
import { saveNewDesktopFile } from '../../../platform/desktop'
import { Modal, Spinner } from '../../../ui/primitives'
import type { Paper } from '../../../studio/model'
import { stamp, type View } from '../Desk'
import type { Comparison } from '../proof'
import { author, bodies, type Counts } from './plan'
import './export.css'

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const inlineData = /\bdata:[\w.+-]+\/[\w.+-]+(?:;[\w-]+=[\w.+-]+){0,4};base64,[a-z0-9+/_=\-\r\n]{160,}/iu
type Props = { view: View<Paper>; comparison: Comparison }
type Copy = { bytes: Uint8Array; counts: Counts }

function filename(title: string) {
  const name = title
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\p{Cf}\p{Cc}\p{Cs}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/\.docx$/iu, '')
  const when = new Date()
  const part = (n: number) => String(n).padStart(2, '0')
  const date =
    String(when.getFullYear()) +
    part(when.getMonth() + 1) +
    part(when.getDate()) +
    '-' +
    part(when.getHours()) +
    part(when.getMinutes()) +
    part(when.getSeconds())
  return '正文修订稿-' + (Array.from(name).slice(0, 52).join('') || '文稿') + '-' + date + '.docx'
}

function RevisionDialog({ view, comparison, close }: Props & { close: () => void }) {
  const { current, older, version } = view
  const [pair] = useState(() => bodies(comparison))
  const [embedded] = useState(() => inlineData.test(pair.old) || inlineData.test(pair.current))
  const [name] = useState(() => filename(current.title))
  const [copy, prepare] = useState<Copy>()
  const [issue, alert] = useState('')
  const [writing, write] = useState(false)
  const [saved, complete] = useState(false)
  const saving = useRef(false)
  const operation = useRef<AbortController | null>(null)

  async function recheck() {
    await view.verify()
    if (pair.current !== current.content.text || pair.old !== (older?.content.text ?? version?.text))
      throw Error('正文已变化。没有保存副本，请重新载入后再对照。')
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    operation.current = controller
    async function build() {
      await recheck()
      signal.throwIfAborted()
      const { createRevision } = await import('./package')
      const checked = await createRevision(pair, signal)
      signal.throwIfAborted()
      await recheck()
      if (!signal.aborted) prepare(checked)
    }
    void build().catch((reason) => {
      if (!signal.aborted) alert(safeError(reason))
    })
    return () => controller.abort()
  }, [pair])

  function dismiss() {
    operation.current?.abort()
    close()
  }
  async function save() {
    const signal = operation.current?.signal
    if (!copy || !signal || signal.aborted || saving.current || saved) return
    saving.current = true
    write(true)
    alert('')
    try {
      await recheck()
      signal.throwIfAborted()
      if (isDesktop) await saveNewDesktopFile(name, mime, copy.bytes)
      else await platform.saveFile(name, mime, copy.bytes)
      if (!signal.aborted) complete(true)
    } catch (reason) {
      if (!signal.aborted) alert(safeError(reason))
    } finally {
      saving.current = false
      if (!signal.aborted) write(false)
    }
  }
  const totals = copy?.counts
  return createPortal(
    <Modal
      title="导出正文修订稿"
      hint="新建独立 Word 副本，原稿和现稿均不改动。"
      extra="ly-redline"
      close={dismiss}
      foot={
        <>
          <button type="button" className="btn" onClick={dismiss}>
            {saved || (issue && !copy) ? '关闭' : '取消'}
          </button>
          {!saved && (
            <button
              type="button"
              className="btn primary"
              disabled={!copy || writing}
              onClick={() => void save()}
            >
              {writing ? <Spinner /> : <FileDown size={16} />}
              {writing ? '正在另存' : '另存为 Word'}
            </button>
          )}
        </>
      }
    >
      <div className="ly-redline-pair">
        <div>
          <b>旧稿</b>
          <span>
            <strong>{older?.title || version?.name || '历史正文'}</strong>
            <small>
              {version ? '历史正文' : '已保存文稿'} · {stamp(version?.created ?? older?.updatedAt)}
            </small>
          </span>
        </div>
        <div>
          <b>现稿</b>
          <span>
            <strong>{current.title}</strong>
            <small>已保存文稿 · {stamp(current.updatedAt)}</small>
          </span>
        </div>
      </div>
      <p className="ly-redline-warning">
        <ShieldAlert size={18} />
        <span>
          <strong>修订稿会保留删文。</strong>
          隐藏标记后，收件人仍能查看。请确认两版正文都适合分享。
          {embedded && (
            <span className="ly-redline-encoded">
              正文中有较长的内嵌编码，会作为文字保留，不会另外打包成附件。
            </span>
          )}
        </span>
      </p>
      {totals ? (
        <div className="ly-redline-status" role="status">
          <strong>
            <FileCheck2 size={17} />
            已核对两版全文 · {comparison.edits} 处文字差异
          </strong>
          <p>接受全部得到现稿，拒绝全部得到旧稿。导出范围不受筛选影响。</p>
        </div>
      ) : (
        !issue && (
          <div className="loading" role="status">
            <Spinner />
            正在生成并核对修订稿
          </div>
        )
      )}
      <p>仅导出正文。在 Word 的「审阅」中选「所有标记」逐条处理。</p>
      {!!comparison.records && <p>另有 {comparison.records} 项题录或原图变化，不写入修订稿。</p>}
      <details className="ly-redline-info">
        <summary>修订标记与文件内容</summary>
        {totals && (
          <dl>
            <dt>文字标记</dt>
            <dd>插入 {totals.inserted} · 删除 {totals.deleted}</dd>
            <dt>段落标记</dt>
            <dd>插入 {totals.addedBreaks} · 删除 {totals.removedBreaks}</dd>
          </dl>
        )}
        <p>引文、脚注、公式和图表标记按原文保留。副本不保留原排版、图片、题录字段或批注。</p>
        <p>副本开启修订，修订者为“{author}”，按生成时间记录。替换可能显示成删除、插入两步。</p>
        {totals && <p>已从生成的 Word 文件回读两份正文。核对时仅统一换行符。</p>}
      </details>
      <small className="ly-redline-name">{name}</small>
      {issue && (
        <p role="alert" className="ly-redline-error">
          {issue}
        </p>
      )}
      {saved && (
        <p className="ly-redline-saved" role="status">
          已交给系统另存。请在 Word 中确认修订显示。
        </p>
      )}
    </Modal>,
    document.body,
  )
}

export function RevisionButton({ view, comparison }: Props) {
  const [open, show] = useState(false)
  return (
    <>
      <button
        className="btn ly-redline-button"
        type="button"
        aria-haspopup="dialog"
        disabled={view.busy}
        onClick={() => show(true)}
      >
        <FileDown size={15} />
        导出修订稿
      </button>
      {open && <RevisionDialog view={view} comparison={comparison} close={() => show(false)} />}
    </>
  )
}

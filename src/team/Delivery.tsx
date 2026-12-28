import { useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileText,
  MessageSquareText,
  NotebookPen,
  Presentation,
  Trash2,
} from 'lucide-react'
import { copyText } from '../core/clipboard'
import type { TeamProps, TeamRecord, MarkKind, Attempt } from './contracts'
import type { Desk } from './session'
import { Markdown } from '../ui/Markdown'
import { IconButton, Modal } from '../ui/primitives'
import { byId, compared, deliveryText, label, markNames, title } from './records'

type HandOff = Pick<TeamProps, 'ask' | 'openOffice' | 'saveFile'>
export type WorkProps = HandOff & { doc: TeamRecord; desk: Desk }
export function saveText(text: string, name: string, saveFile: TeamProps['saveFile']) {
  const safe =
    name
      .trim()
      .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
      .slice(0, 84) || '协作记录'
  return saveFile(safe + '.md', 'text/markdown;charset=utf-8', new TextEncoder().encode(text))
}
export function CopyButton({ text, warn }: { text: string; warn: (reason: unknown) => void }) {
  const [copied, show] = useState(false)
  return (
    <IconButton
      label={copied ? '已复制' : '复制全文'}
      size={15}
      icon={copied ? Check : Copy}
      disabled={!text}
      onClick={() =>
        void copyText(text)
          .then(() => {
            show(true)
            setTimeout(() => show(false), 1400)
          })
          .catch(warn)
      }
    />
  )
}
export function Share({ doc, desk, openOffice, ask, saveFile, close }: WorkProps & { close: () => void }) {
  const [busy, working] = useState(false)
  async function download() {
    working(true)
    try {
      await saveText(compared(doc), title(doc) + ' · 对照', saveFile)
      close()
    } catch (error) {
      desk.warn(error)
    } finally {
      working(false)
    }
  }
  return (
    <Modal
      title="导出对照"
      hint="包含共同问题、各版回复、模型标记、摘录和文稿。不附原始文件和通道凭据，请检查正文中的敏感内容。"
      close={() => {
        if (!busy) close()
      }}
      extra="lyt-modal"
      small
    >
      <div className="lyt-export-list">
        <button disabled={busy} onClick={() => void download()}>
          <Download size={17} />
          保存 Markdown
        </button>
        <button
          disabled={busy}
          onClick={() => {
            openOffice({ kind: 'document', title: title(doc) + ' · 对照', text: compared(doc) })
            close()
          }}
        >
          <FileText size={17} />
          转为可编辑文档
        </button>
        <button
          disabled={busy}
          onClick={() => {
            ask('请基于以下团队意见继续讨论，保留证据边界和分歧。\n\n' + compared(doc))
            close()
          }}
        >
          <MessageSquareText size={17} />
          带到主对话草稿
        </button>
      </div>
      {doc.calls.some((row) => row.state === 'running') && (
        <p className="footnote">仍有成员生成中。此时导出将保留已经收到的部分内容。</p>
      )}
    </Modal>
  )
}

export function AddMark({
  doc,
  desk,
  source,
  close,
  excerpt,
}: {
  doc: TeamRecord
  desk: Desk
  source: Attempt
  close: () => void
  excerpt: string
}) {
  const [kind, set] = useState<MarkKind>('idea')
  const [note, write] = useState('')
  const [value, edit] = useState(excerpt)
  const valid = !!value.trim() && excerpt.includes(value.trim())
  return (
    <Modal
      title="摘录这条意见"
      hint={label(doc, source) + ' · 只保存在本机，合稿时可单独勾选。'}
      close={close}
      extra="lyt-modal"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!valid}
            onClick={() => {
              desk.mark({ attempt: source.id, kind, excerpt: value.trim(), note: note.trim() })
              close()
            }}
          >
            <NotebookPen size={15} />
            保留摘录
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lyt-tabs">
          {(Object.keys(markNames) as MarkKind[]).map((id) => (
            <button key={id} data-active={id === kind} onClick={() => set(id)}>
              {markNames[id]}
            </button>
          ))}
        </div>
        <label className="field">
          <span>原句</span>
          <textarea value={value} onChange={(e) => edit(e.target.value)} rows={5} maxLength={2400} />
          <small>{valid ? '可截取片段。修改观点请写入下方备注。' : '请保留一段连续的原文。'}</small>
        </label>
        <label className="field">
          <span>我的备注</span>
          <textarea
            rows={3}
            maxLength={1200}
            value={note}
            onChange={(e) => write(e.target.value)}
            placeholder={
              kind === 'dispute' ? '写下与哪条意见有冲突，以及待核实之处。' : '补充取舍理由或待验证的事项…'
            }
          />
        </label>
      </div>
    </Modal>
  )
}

export function MarkList({
  doc,
  desk,
  read,
}: {
  doc: TeamRecord
  desk: Desk
  read: (row: Attempt) => void
}) {
  if (!doc.marks.length)
    return (
      <div className="lyt-quiet">
        <NotebookPen size={22} />
        <strong>还没有摘录</strong>
        <p>在回答中选中原句，点“摘录”可标为证据、分歧或可采纳意见。</p>
      </div>
    )
  return (
    <div className="lyt-mark-list">
      {(['dispute', 'evidence', 'idea'] as MarkKind[]).map((kind) => {
        const list = doc.marks.filter((item) => item.kind === kind)
        if (!list.length) return null
        return (
          <section key={kind}>
            <h3>
              {markNames[kind]} <small>{list.length}</small>
            </h3>
            {list.map((item) => {
              const source = byId(doc, item.attempt)
              return (
                <article key={item.id} data-kind={item.kind}>
                  <div>
                    {source && (
                      <button onClick={() => read(source)}>
                        {label(doc, source)} <ArrowUpRight size={13} />
                      </button>
                    )}
                    <IconButton
                      icon={Trash2}
                      label="移除摘录"
                      size={15}
                      onClick={() => desk.unmark(item.id)}
                    />
                  </div>
                  <blockquote>{item.excerpt}</blockquote>
                  {item.note && <p>{item.note}</p>}
                </article>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}

export function Delivery({ doc, desk, ask, saveFile, openOffice }: WorkProps) {
  const [preview, show] = useState(false)
  const current = byId(doc, doc.delivery)
  const text = deliveryText(doc)
  const pending = current?.state === 'running'
  const disabled = !text.trim() || pending
  if (!current)
    return (
      <div className="lyt-quiet">
        <FileText size={22} />
        <strong>选择一版意见作为文稿</strong>
        <p>在回复下点击“采用”，或按需发起一次综合。之后可在本机继续编辑。</p>
      </div>
    )
  return (
    <section className="lyt-delivery">
      <div className="lyt-paper-heading">
        <div className="lyt-tabs">
          <button data-active={!preview} onClick={() => show(false)}>
            编辑
          </button>
          <button data-active={preview} onClick={() => show(true)}>
            预览
          </button>
        </div>
        <select
          aria-label="切换文稿版本"
          value={current.id}
          onChange={(e) => desk.delivery(e.target.value)}
        >
          {doc.calls
            .filter((row) => row.id === current.id || (row.text.trim() && row.state !== 'running'))
            .map((row) => (
              <option value={row.id} key={row.id}>
                {label(doc, row)}
                {doc.drafts[row.id] !== undefined ? ' · 已编辑' : ''}
              </option>
            ))}
        </select>
        <CopyButton text={text} warn={desk.warn} />
      </div>
      {current.error && <div className="lyt-caution">{current.error}</div>}
      {pending ? (
        <div role="status" className="lyt-paper lyt-stream">
          {text || '主编正在整理已选意见…'}
        </div>
      ) : preview ? (
        <div className="lyt-paper">
          <Markdown text={text} />
        </div>
      ) : (
        <textarea
          className="lyt-paper"
          aria-label="文稿内容"
          value={text}
          onChange={(e) => desk.revise(e.target.value)}
        />
      )}
      <div className="lyt-paper-export">
        <small>{text.length.toLocaleString()} 字 · 本机自动保存</small>
        <button
          className="btn sm"
          disabled={disabled}
          onClick={() => void saveText(text, title(doc), saveFile).catch(desk.warn)}
        >
          <Download size={15} />
          保存
        </button>
        <button className="btn sm" disabled={disabled} onClick={() => ask(text)}>
          <MessageSquareText size={15} />
          主对话
        </button>
        <button
          className="btn sm"
          disabled={disabled}
          onClick={() => openOffice({ kind: 'slides', title: title(doc), text })}
        >
          <Presentation size={15} />
          演示
        </button>
        <button
          className="btn sm primary"
          disabled={disabled}
          onClick={() => openOffice({ kind: 'document', title: title(doc), text })}
        >
          <FileText size={15} />
          转到文档
        </button>
      </div>
    </section>
  )
}

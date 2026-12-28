import { useState } from 'react'
import {
  Check,
  ChevronRight,
  Download,
  FileImage,
  FileText,
  Files,
  MessageSquare,
  NotebookPen,
  Plus,
  ScanText,
  Share2,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { Modal, Confirm, IconButton } from '../ui/primitives'
import { platform } from '../platform'
import { outdated } from './geometry'
import { titleOf, type Archive } from './library'
import { masked, outputTitle, pageText } from './marks'
import type { ScanBook, Shelf } from './contract'
import type { Output } from './jobs'
import type { PdfOptions } from './pdf'

export function LibraryDialog({
  shelf,
  archive,
  close,
}: {
  shelf: Shelf
  archive: Archive
  close: () => void
}) {
  const [deleting, ask] = useState<ScanBook>()
  const books = shelf.books.filter((item) => item.pages.length)
  return (
    <Modal
      title="我的扫描件"
      hint="保存在本机的当前空间"
      close={close}
      extra="lys-dialog"
      foot={
        <button
          className="btn primary"
          onClick={() => {
            archive.newDocument()
            close()
          }}
        >
          <Plus size={16} />
          新建扫描件
        </button>
      }
    >
      {books.length ? (
        <div className="lys-collection">
          {books.map((item) => (
            <div className="lys-book" key={item.id}>
              <button
                type="button"
                onClick={() => {
                  archive.choose(item.id)
                  close()
                }}
                aria-current={shelf.active === item.id}
              >
                <img src={item.pages[0].thumb} alt="" />
                <span>
                  <b>{titleOf(item)}</b>
                  <small>
                    {item.pages.length} 页 ·{' '}
                    {new Date(item.updated).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </small>
                </span>
                {shelf.active === item.id && <Check size={16} />}
              </button>
              <IconButton icon={Trash2} label={`删除「${titleOf(item)}」`} onClick={() => ask(item)} />
            </div>
          ))}
        </div>
      ) : (
        <p className="footnote">导入图片或 PDF 页面后，扫描件会自动保存在这里。</p>
      )}
      {deleting && (
        <Confirm
          title="删除这组扫描件？"
          danger
          action="删除"
          close={() => ask(undefined)}
          confirm={async () => {
            archive.deleteDocument(deleting.id)
            await archive.flush()
          }}
        >
          「{titleOf(deleting)}」中的 {deleting.pages.length}{' '}
          页图像和修订文字将从本机移除。已导出的文件不受影响。
        </Confirm>
      )}
    </Modal>
  )
}

type Route = { action: Output; label: string; icon: LucideIcon }
const textRoutes: Route[] = [
  { action: 'document', label: '转为办公文稿', icon: FileText },
  { action: 'note', label: '保存为笔记', icon: NotebookPen },
  { action: 'chat', label: '文字带入对话', icon: MessageSquare },
  { action: 'text', label: '保存为 TXT', icon: Download },
]
const choices = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' },
  { value: 'image', label: '图像比例' },
] as const

export function ExportDialog({
  book,
  close,
  send,
  recognize,
  preferences,
}: {
  book: ScanBook
  close: () => void
  send: (output: Output, options: PdfOptions) => void
  recognize: () => void
  preferences: PdfOptions
}) {
  const [options, configure] = useState(preferences)
  const pages = book.pages
  const count = pages.filter((p) => pageText(p).trim()).length
  const protectedCount = pages.filter(masked).length
  const stale = pages.filter(outdated).length
  const run = (output: Output) => send(output, options)
  return (
    <Modal
      title="导出与使用"
      hint={`${outputTitle(book)} · ${pages.length} 页`}
      extra="lys-dialog"
      close={close}
      foot={
        <>
          {platform.shareFile && (
            <button className="btn" onClick={() => run('share')}>
              <Share2 size={16} />
              分享 PDF
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => run('pdf')}
            data-scan-action="save-pdf"
          >
            <Download size={16} />
            保存 PDF
          </button>
        </>
      }
    >
      {protectedCount > 0 && (
        <p className="lys-warning">
          {protectedCount} 页含遮挡。图像和 PDF 会写入黑块，导出名称统一为「已遮挡扫描件」。
          请逐页核对边缘及校对文字。本机草稿仍可恢复原图。
        </p>
      )}
      <section className="lys-route">
        <h3>多页 PDF</h3>
        <div className="lys-switch" aria-label="纸张">
          {choices.map((item) => (
            <button
              type="button"
              key={item.value}
              aria-pressed={options.paper === item.value}
              onClick={() => configure({ ...options, paper: item.value })}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="lys-option-line">
          <label>
            <input
              type="checkbox"
              checked={options.margin}
              onChange={(e) => configure({ ...options, margin: e.currentTarget.checked })}
            />
            留白边
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.compact}
              onChange={(e) => configure({ ...options, compact: e.currentTarget.checked })}
            />
            紧凑文件
          </label>
        </div>
        <p>按当前顺序合并校正后的图像。每页自动适配横竖方向，修订文字单独导出。</p>
        <button
          type="button"
          className="lys-row"
          onClick={() => run('studio-pdf')}
          data-scan-action="open-pdf"
        >
          <Files size={17} />
          在科研办公中打开 PDF <ChevronRight size={16} />
        </button>
      </section>
      <section className="lys-route">
        <h3>本页图像</h3>
        <div className="lys-actions">
          <button className="btn sm" onClick={() => run('image')}>
            <FileImage size={16} />
            保存 JPG
          </button>
          <button className="btn sm" onClick={() => run('visual')}>
            <MessageSquare size={16} />
            本页带入对话
          </button>
        </div>
      </section>
      <section className="lys-route">
        <h3>
          识别与修订文字{' '}
          <span>
            {count} / {pages.length} 页
          </span>
        </h3>
        {count < pages.length && <p>只导出已录入文字的页面，保留原始页码。</p>}
        {stale > 0 && <p className="lys-warning">{stale} 页图像在录入文字后有调整，请核对。</p>}
        {platform.recognizeText && count < pages.length && (
          <button type="button" className="text-btn" onClick={recognize}>
            <ScanText size={16} />
            识别剩余 {pages.length - count} 页
          </button>
        )}
        <div className="lys-text-routes">
          {textRoutes.map(({ action, icon: Icon, label }) => (
            <button
              type="button"
              key={action}
              disabled={!count}
              className="btn sm"
              data-scan-action={action}
              onClick={() => run(action)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        <p>带入对话后由你检查和发送，不会自动提交给模型。</p>
      </section>
    </Modal>
  )
}

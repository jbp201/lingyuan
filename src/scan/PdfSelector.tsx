import { useCallback, useState } from 'react'
import { FilePlus2 } from 'lucide-react'
import { Modal } from '../ui/primitives'
import { PageChoices, type TileRenderer } from './PageChoices'
import { pdfImage, type PdfPrompt } from './pdf-import'
import { parsePages } from './ranges'

function UnlockPdf({ name, invalid, answer }: Extract<PdfPrompt, { kind: 'password' }>) {
  const [value, change] = useState('')
  function submit() {
    if (!value) return
    answer(value)
    change('')
  }
  return (
    <Modal
      title="打开加密 PDF"
      hint={name}
      extra="lys-chooser"
      close={() => answer()}
      foot={
        <>
          <button className="btn" onClick={() => answer()}>
            取消
          </button>
          <button className="btn primary" onClick={submit} disabled={!value}>
            打开
          </button>
        </>
      }
    >
      <input
        className="lys-range"
        type="password"
        aria-label="PDF 打开密码"
        placeholder="输入 PDF 打开密码"
        autoComplete="off"
        value={value}
        onChange={(e) => change(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
        }}
      />
      {invalid && (
        <p className="lys-warning" role="alert">
          密码有误，请重新输入。
        </p>
      )}
      <p className="lys-choice-note">密码只用于这次在本机打开文件。</p>
    </Modal>
  )
}

function SelectPages({ doc, name, answer }: Extract<PdfPrompt, { kind: 'pages' }>) {
  const count = doc.numPages
  const [value, change] = useState(count === 1 ? '1' : '')
  const { pages } = parsePages(value, count)
  const render = useCallback<TileRenderer>((n, signal) => pdfImage(doc, n, 286, signal), [doc])
  return (
    <Modal
      title="选取 PDF 页面"
      hint={`共 ${count} 页 · ${name}`}
      extra="lys-chooser"
      close={() => answer()}
      foot={
        <>
          <button className="btn" onClick={() => answer()}>
            取消
          </button>
          <button
            className="btn primary"
            data-scan-action="import-pdf"
            onClick={() => answer(pages)}
            disabled={!pages.length}
          >
            <FilePlus2 size={16} />
            导入 {pages.length || ''} 页
          </button>
        </>
      }
    >
      <p className="lys-choice-note">
        点选缩略图或输入页码，按所选顺序导入图片。原文层、附件和链接不会带入。
      </p>
      <PageChoices count={count} render={render} value={value} change={change} />
    </Modal>
  )
}

export function PdfSelector({ prompt }: { prompt: PdfPrompt }) {
  return prompt.kind === 'password' ? <UnlockPdf {...prompt} /> : <SelectPages {...prompt} />
}

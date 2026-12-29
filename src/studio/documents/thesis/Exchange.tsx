import { useState } from 'react'
import { Download } from 'lucide-react'
import { errorText } from '../../model'
import { Button, Dialog, useStudio } from '../../shared'
import type { Format } from './schema'
import type { Sample } from './sample'
import { describeFormat, formatBytes } from './format-file'

export type Proposal = ({ kind: 'word' } & Sample) | { kind: 'import' | 'export'; format: Format }

export function Exchange({
  proposal,
  close,
  load,
}: {
  proposal: Proposal
  close: () => void
  load: (format: Format) => void
}) {
  const { save } = useStudio()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const exporting = proposal.kind === 'export'
  const fields = proposal.kind === 'word' ? proposal.fields : describeFormat(proposal.format)
  async function write() {
    if (busy) return
    wait(true)
    fail('')
    try {
      await save('论文排版方案', 'json', formatBytes(proposal.format))
      close()
    } catch (error) {
      fail(errorText(error))
      wait(false)
    }
  }
  return (
    <Dialog
      title={exporting ? '导出格式预览' : proposal.kind === 'word' ? 'Word 范例识别预览' : '导入格式预览'}
      onClose={() => {
        if (!busy) close()
      }}
      footer={
        <div className="lyth-actions">
          {error && (
            <p role="alert" className="lyx-error">
              {error}
            </p>
          )}
          <Button disabled={busy} onClick={close}>
            取消
          </Button>
          {exporting ? (
            <Button icon={Download} tone="primary" disabled={busy} onClick={() => void write()}>
              {busy ? '保存中…' : '保存 JSON'}
            </Button>
          ) : (
            <Button tone="primary" onClick={() => load(proposal.format)}>
              {proposal.kind === 'word' ? '采用识别设置' : '载入排版草稿'}
            </Button>
          )}
        </div>
      }
    >
      <div className="lyth-form">
        <p className="lyth-tip">
          {exporting
            ? '将当前排版草稿保存为「论文排版方案.json」。只包含格式规则，不写入方案名、文稿、署名、学校、题录或分节位置。'
            : '正在预览，尚未保存或改动文稿。载入后可继续调整，只在选择「应用到本稿」或「另建排版副本」时用于文稿。'}
        </p>
        <strong>{proposal.kind === 'word' ? `已识别 ${fields.length} 项格式` : '格式清单'}</strong>
        <div className="lyth-format-list">
          {fields.map((value) => (
            <p key={value}>{value}</p>
          ))}
        </div>
        {proposal.kind === 'word' ? (
          <>
            {proposal.warnings.map((value) => (
              <p key={value} className="lyx-caution">
                {value}
              </p>
            ))}
            <small>未识别的设置沿用当前草稿。请对照校方要求检查样式继承、特殊字体、分节和目录位置。</small>
          </>
        ) : (
          !exporting && (
            <small>章节位置、封面资料与署名沿用本稿。需要留存方案时，载入后到「方案」页命名并保存。</small>
          )
        )}
      </div>
    </Dialog>
  )
}

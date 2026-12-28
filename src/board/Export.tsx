import { useState } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { Preview } from './Art'
import type { BoardData, BoardProps } from './contracts'
import { drawing } from './geometry'
import { errorText } from './model'
import { palettes } from './palette'
import { exportBoard, formats, type Format } from './output'
import { Alert, Dialog } from './ui'

const captions: Record<Format, string> = {
  json: '保存完整布局与关系，之后可重新导入继续编辑。导出文件不加密，请妥善保管。',
  svg: '可缩放的矢量图，保留真实文字，适合排版与打印。',
  png: '通用位图，适合粘贴到文档、幻灯片或工作群。',
  markdown: '以标题、缩进列表和关系清单导出，便于继续写作。',
  document: '在办公区新建带图题和图示说明的文稿，可编辑并导出 DOCX。',
  slides: '在办公区新建含图解和讲稿的演示，可编辑并导出 PPTX。',
}

export function ExportDialog({
  api,
  data,
  art,
  close,
}: {
  api: BoardProps
  data: BoardData
  art: () => SVGGElement | null
  close: () => void
}) {
  const [format, choose] = useState<Format>(api.saveFile ? 'svg' : 'document')
  const [transparent, set] = useState(false)
  const [density, resolution] = useState(2)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const internal = format === 'document' || format === 'slides'
  const exportNow = async () => {
    if (busy) return
    const group = art()
    if (!group) return
    wait(true)
    try {
      const { bounds } = drawing(data)
      await exportBoard({ api, data, art: group, bounds, format, transparent, density })
      close()
    } catch (e) {
      fail(errorText(e))
      wait(false)
    }
  }
  return (
    <Dialog
      title="导出与插入"
      close={() => {
        if (!busy) close()
      }}
      footer={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void exportNow()}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Download size={16} />}
            {internal ? '在办公区创建' : '保存文件'}
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lyb-preview" style={{ background: palettes[data.theme].paper }}>
          <Preview data={data} />
        </div>
        <div className="lyb-formats">
          {(Object.keys(formats) as Format[])
            .filter((k) => (k === 'document' || k === 'slides' ? api.openStudio : api.saveFile))
            .map((k) => (
              <button
                key={k}
                aria-pressed={k === format}
                onClick={() => {
                  choose(k)
                  fail('')
                }}
              >
                {formats[k]}
              </button>
            ))}
        </div>
        <p className="lyb-caption">{captions[format]}</p>
        {(format === 'png' || format === 'svg') && (
          <div className="row spread wrap">
            <label className="row">
              <input type="checkbox" checked={transparent} onChange={(e) => set(e.target.checked)} />
              透明背景
            </label>
            {format === 'png' && (
              <div className="switch-tabs">
                {[1, 2, 3].map((n) => (
                  <button key={n} data-active={density === n} onClick={() => resolution(n)}>
                    {n}×
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <Alert error={error} />
      </div>
    </Dialog>
  )
}

import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button, Dialog, useStudio } from '../shared'
import type { Source, CitationStyle } from '../model'
import { asCsl } from './csl'
import { citeLabels, reference } from './citations'
import { asBibTex, asRis } from './exchange'

export function ExportSources({
  batch,
  title,
  style,
  close,
}: {
  batch: Source[]
  title: string
  style: CitationStyle
  close: () => void
}) {
  const { save, run } = useStudio()
  const [privateFields, includePrivate] = useState(false)
  const records = privateFields
    ? batch
    : batch.map((item) => ({ ...item, notes: undefined, tags: undefined }))
  return (
    <Dialog title={'导出 ' + batch.length + ' 条题录'} onClose={close}>
      <div className="lyx-stack">
        <p className="lyx-muted">
          仅导出勾选项，未勾选时导出当前筛选结果。转入 Zotero 可用 RIS、BibTeX 或 CSL
          JSON。题录文件包含公开摘要，不带 PDF 或综述矩阵。
        </p>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={privateFields}
            onChange={(e) => includePrivate(e.target.checked)}
          />
          在题录文件中附加本机笔记和标签
        </label>
        {(['bib', 'ris', 'json', 'txt'] as const).map((format) => (
          <Button
            icon={Download}
            tone="outline"
            key={format}
            onClick={() => {
              close()
              run('导出题录', () =>
                save(
                  title + ' · 选录',
                  format,
                  format === 'bib'
                    ? asBibTex(records)
                    : format === 'ris'
                      ? asRis(records)
                      : format === 'json'
                        ? asCsl(records)
                        : batch.map((s, i) => reference(s, style, i + 1)).join('\n\n'),
                ),
              )
            }}
          >
            {
              { bib: 'BibTeX', ris: 'RIS', json: 'CSL JSON', txt: citeLabels[style] + ' · 仅参考文献' }[
                format
              ]
            }
          </Button>
        ))}
      </div>
    </Dialog>
  )
}

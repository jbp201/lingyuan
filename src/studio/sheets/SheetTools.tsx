import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Copy, Download, FileText, Upload, X } from 'lucide-react'
import type { Workbook } from '../model'
import { blankPaper, errorText, fileStem } from '../model'
import { Button, Dialog, Empty, useCopy, useStudio } from '../shared'
import { ExampleHelp } from '../ExampleHelp'
import { delimited } from './delimited'
import { calculator, displayCell } from './formula'
import { headers, summaryRow } from './analysis'
import { bytesOf } from '../files'
import { readLocalFile } from '../ingest'
import { listStudioItems, loadWork } from '../library'
import type { StudioSummary } from '../contract'
import { prepareWordMerge, fieldKeys, fillText } from './word-merge'
import { emptyRecord } from './empty-record'

type ToolsProps = {
  book: Workbook
  evaluate: ReturnType<typeof calculator>
  close: () => void
  title: string
  onChange: (s: string) => void
}

export function MailMerge({ book, evaluate, close, title, onChange }: ToolsProps) {
  const { save, run, scope } = useStudio()
  const copy = useCopy()
  const labels = useMemo(() => headers(book), [book])
  const sheet = book.sheets[book.active]
  const source = useMemo(
    () =>
      sheet.rows.flatMap((line, i) =>
        !i || summaryRow(line) || emptyRecord(line, (x) => evaluate(i, x)) ? [] : [i],
      ),
    [sheet.rows, evaluate],
  )
  const [index, setIndex] = useState(0)
  const [word, setWord] = useState<ReturnType<typeof prepareWordMerge>>()
  const [error, setError] = useState('')
  const [library, setLibrary] = useState<StudioSummary[]>([])
  const [skip, setSkip] = useState(true)
  const [ident, setIdent] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const template = word?.preview ?? sheet.message ?? book.message ?? ''
  const salutation =
    labels.find((v) => /^(姓名|称呼|名字|联系人|收件人|学生姓名|教师姓名)$/u.test(v)) ?? labels[0]
  const keys = useMemo(() => fieldKeys(template), [template])
  const missing = keys.filter((name) => !labels.includes(name))

  useEffect(() => {
    let alive = true
    void listStudioItems(scope)
      .then((items) => {
        if (alive) setLibrary(items.filter((item) => item.kind === 'document'))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [scope])

  const { records, incomplete } = useMemo(() => {
    let incomplete = 0
    const fields = keys.map((key) => ({ key, column: labels.indexOf(key) }))
    const records = source.flatMap((row) => {
      const record = new Map<string, string>()
      let empty = false
      for (const field of fields) {
        if (field.column < 0) continue
        const cell = evaluate(row, field.column)
        const val = displayCell(sheet, row, field.column, cell.value)
        record.set(field.key, val)
        if (!val.trim() || cell.error) empty = true
      }
      if (empty) incomplete++
      if (empty && skip) return []
      return [{ row, record, empty, name: displayCell(sheet, row, ident, evaluate(row, ident).value) }]
    })
    return { records, incomplete }
  }, [keys, labels, evaluate, ident, source, skip, sheet])

  const selected = Math.min(index, records.length - 1)
  const active = records[selected]
  const preview = active ? fillText(template, active.record) : ''
  const invalid = Boolean(missing.length || !template.trim() || !records.length)
  const insert = (name: string) => {
    const marker = '{{' + name + '}}'
    const from = area.current?.selectionStart ?? template.length
    const to = area.current?.selectionEnd ?? from
    onChange(template.slice(0, from) + marker + template.slice(to))
    requestAnimationFrame(() => {
      area.current?.focus()
      area.current?.setSelectionRange(from + marker.length, from + marker.length)
    })
  }
  const selectDocument = async (id: string) => {
    if (!id) return
    try {
      const item = await loadWork(id, scope)
      if (item.content.kind === 'document') onChange(item.content.text)
    } catch (e) {
      setError(errorText(e))
    }
  }
  const useFile = async (picked?: File) => {
    if (!picked) return
    try {
      setError('')
      const data = await readLocalFile(picked)
      setWord(prepareWordMerge(data.name, data.bytes))
    } catch (e) {
      setError(errorText(e))
    }
  }

  function exportBatch(kind: 'zip' | 'csv' | 'docx' | 'current') {
    if (!active || invalid) return
    if (kind === 'zip' && word && (records.length > 250 || records.length * word.bytes > 90_000_000)) {
      setError('保留格式的套打包最多 250 份且不超过 90 MB，请拆分名册或压缩模板图片。')
      return
    }
    if (kind !== 'current' && template.length * records.length > 20_000_000) {
      setError('预计输出过大，请缩小名单或精简模板。')
      return
    }
    close()
    run(kind === 'current' ? '正在生成单份文件' : '正在生成 ' + records.length + ' 份通知', async () => {
      const name = title + ' · 批量通知'
      if (kind === 'current' && word) {
        await save(
          fileStem(active.name || '通知') + ' · 第 ' + (active.row + 1) + ' 行',
          'docx',
          word.render(active.record),
        )
      } else if (kind === 'zip') {
        const { zipSync } = await import('fflate')
        const entries: Record<string, Uint8Array> = {}
        for (const [i, item] of records.entries()) {
          const stem =
            String(item.row + 1).padStart(4, '0') + '-' + (item.name ? fileStem(item.name) : '通知')
          entries[stem + (word ? '.docx' : '.txt')] = word
            ? word.render(item.record)
            : bytesOf(fillText(template, item.record))
          if (i % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
        }
        await save(name, 'zip', zipSync(entries, { level: word ? 0 : 3 }))
      } else if (kind === 'csv') {
        const output = [
          ['数据行', '标识', '通知内容'],
          ...records.map((item) => [String(item.row + 1), item.name, fillText(template, item.record)]),
        ]
        await save(name, 'csv', '\uFEFF' + delimited(output, ',', true))
      } else {
        const { writeWord } = await import('../documents/docx-export')
        const doc = blankPaper(
          records.map((item) => fillText(template, item.record)).join('\n\n<!-- page -->\n\n'),
          'memo',
        )
        await save(name, 'docx', await writeWord(name, { ...doc, pageNumbers: false }))
      }
    })
  }

  return (
    <Dialog
      title="批量通知与套打"
      onClose={close}
      wide
      footer={
        <>
          <Button disabled={invalid} onClick={() => exportBatch('csv')}>
            通知清单
          </Button>
          {word ? (
            <Button disabled={invalid} tone="outline" onClick={() => exportBatch('current')}>
              当前 Word
            </Button>
          ) : (
            <Button
              disabled={invalid || records.length > 300}
              title="最多 300 条，逐条分页"
              tone="outline"
              onClick={() => exportBatch('docx')}
            >
              按人分页 Word
            </Button>
          )}
          <Button icon={Download} disabled={invalid} tone="primary" onClick={() => exportBatch('zip')}>
            {word ? '套打' : '逐份导出'} ZIP
          </Button>
        </>
      }
    >
      {!source.length ? (
        <Empty title="暂无可用名单">
          <p>请在工作表首行填写列名，从第二行起填写数据。</p>
        </Empty>
      ) : (
        <div className="lyx-stack">
          <p className="lyx-muted">
            按首行列名识别字段，自动排除空行与合计行。所有通知仅在本地合并，不会向任何人发送。
          </p>
          <input
            ref={file}
            type="file"
            hidden
            accept=".docx"
            onChange={(e) => {
              const pick = e.target.files?.[0]
              e.target.value = ''
              void useFile(pick)
            }}
          />
          {word ? (
            <div className="lyx-line lyx-notice">
              <FileText size={18} />
              <span className="lyx-flex">
                使用 {word.name} 套打，替换正文、表格和页眉页脚中的字段。原文件保持不变。
              </span>
              <Button
                icon={X}
                label="移除模板"
                onClick={() => {
                  setWord(undefined)
                  setError('')
                }}
              />
            </div>
          ) : (
            <>
              <div className="lyx-wrap">
                <Button tone="outline" icon={Upload} onClick={() => file.current?.click()}>
                  套用 Word 模板
                </Button>
                <select
                  aria-label="使用文稿作为模板"
                  value=""
                  onChange={(e) => void selectDocument(e.target.value)}
                >
                  <option value="">从文稿选模板</option>
                  {library.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lyx-wrap">
                {labels.map((name) => (
                  <Button key={name} tone="soft" onClick={() => insert(name)}>
                    {name}
                  </Button>
                ))}
              </div>
              <label className="lyx-field">
                通知模板
                <textarea
                  ref={area}
                  rows={5}
                  value={template}
                  aria-label="通知模板"
                  placeholder="输入通知正文，点击列名插入字段"
                  onChange={(e) => onChange(e.target.value)}
                />
              </label>
              <ExampleHelp>
                <p>正文和 Word 模板都可使用 {'{{列名}}'}。生成时按各行的实际值替换。</p>
                {salutation && !template.trim() && (
                  <Button tone="outline" onClick={() => onChange('{{' + salutation + '}}，你好！\n')}>
                    用「{salutation}」插入称呼
                  </Button>
                )}
              </ExampleHelp>
            </>
          )}
          <div className="lyx-wrap">
            <label className="lyx-inline">
              文件名字段
              <select value={ident} onChange={(e) => setIdent(+e.target.value)}>
                {labels.map((name, i) => (
                  <option key={name} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="lyx-check">
              <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
              跳过缺值或公式错误的行（{incomplete}）
            </label>
          </div>
          {missing.length > 0 && <p className="lyx-error">找不到字段：{missing.join('、')}</p>}
          {!!template.trim() && !keys.length && (
            <p className="lyx-notice">尚未插入字段，每条通知的内容都相同。</p>
          )}
          {error && (
            <p role="alert" className="lyx-error">
              {error}
            </p>
          )}
          {!template.trim() ? null : active ? (
            <>
              <div className="lyx-line">
                <strong>
                  预览 {selected + 1} / {records.length} · 第 {active.row + 1} 行
                </strong>
                <div className="lyx-inline">
                  <Button
                    icon={ArrowLeft}
                    label="上一条"
                    disabled={!selected}
                    onClick={() => setIndex(selected - 1)}
                  />
                  <Button
                    icon={ArrowRight}
                    label="下一条"
                    disabled={selected >= records.length - 1}
                    onClick={() => setIndex(selected + 1)}
                  />
                  <Button icon={Copy} label="复制这条通知" onClick={() => void copy(preview)} />
                </div>
              </div>
              {active.empty && <small className="lyx-error">此行有空白字段或公式错误，请核对。</small>}
              <div className="lyx-message-preview">
                {preview.slice(0, 15000)}
                {preview.length > 15000 ? '…' : ''}
              </div>
            </>
          ) : (
            <p>没有可导出的记录，请检查数据是否完整。</p>
          )}
        </div>
      )}
    </Dialog>
  )
}

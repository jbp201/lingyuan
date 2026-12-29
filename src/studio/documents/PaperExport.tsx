import { useEffect, useState } from 'react'
import { Download, FileArchive, FileText, LoaderCircle, MessagesSquare } from 'lucide-react'
import type { Paper } from '../model'
import { errorText } from '../model'
import { Button, Dialog, useStudio } from '../shared'
import type { ExportNotice } from './typesetting'
import { reviewOf, statuses } from './review/notes'
import './academic.css'

export type ExportKind = 'word' | 'review' | 'latex'
interface Preview {
  bytes: Uint8Array
  summary: string
  warnings: ExportNotice[]
  source?: string
}
const names = { word: 'Word 导出检查', review: '导出含批注的 Word 副本', latex: 'LaTeX 源项目' }
async function prepare(title: string, paper: Paper, kind: ExportKind): Promise<Preview> {
  if (kind === 'latex') {
    const pkg = (await import('./latex')).prepareLatex(title, paper)
    return {
      ...pkg,
      summary: '主文件、原始 Markdown、' + pkg.references + ' 条引文、' + pkg.figures + ' 张插图和编译说明',
    }
  }
  const doc = await (await import('./docx-export')).prepareWord(title, paper, kind === 'review')
  return {
    ...doc,
    summary: [
      doc.converted + ' 个原生公式',
      doc.footnoteCount + ' 个脚注',
      ...(doc.plan
        ? [
            doc.plan.sections + ' 节',
            ...(doc.plan.depth ? [doc.plan.depth + ' 级目录'] : []),
            ...(doc.plan.captions ? [doc.plan.captions + ' 处图表题注'] : []),
            ...(doc.plan.three && doc.plan.tables ? [doc.plan.tables + ' 个三线表'] : []),
          ]
        : []),
      kind === 'review' ? doc.comments + ' 条批注与回复' : '无审阅批注',
    ].join(' · '),
  }
}
export default function PaperExport({
  title,
  paper,
  kind,
  close,
  locate,
}: {
  title: string
  paper: Paper
  kind: ExportKind
  close: () => void
  locate?: (issue: ExportNotice) => void
}) {
  const { save } = useStudio()
  const [result, ready] = useState<Preview>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const Icon = kind === 'latex' ? FileArchive : kind === 'review' ? MessagesSquare : FileText
  const ext = kind === 'latex' ? 'zip' : 'docx'
  const filename = title + (kind === 'review' ? ' · 含批注' : kind === 'latex' ? ' · LaTeX' : '')
  const dismiss = () => {
    if (!busy) close()
  }
  const threads = reviewOf(paper).threads
  useEffect(() => {
    let active = true
    void prepare(title, paper, kind)
      .then((data) => active && ready(data))
      .catch((e) => active && fail(errorText(e)))
    return () => {
      active = false
    }
  }, [kind, paper, title])
  const submit = async () => {
    if (!result || busy) return
    wait(true)
    fail('')
    try {
      await save(filename, ext, result.bytes)
      close()
    } catch (error) {
      fail(errorText(error))
      wait(false)
    }
  }
  return (
    <Dialog
      title={names[kind]}
      onClose={dismiss}
      footer={
        <>
          <Button disabled={busy} onClick={dismiss}>
            返回修改
          </Button>
          <Button tone="primary" icon={Download} disabled={!result || busy} onClick={() => void submit()}>
            {kind === 'review' ? '导出含批注稿' : kind === 'latex' ? '保存项目 ZIP' : '保存 Word'}
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        {!result && !error && (
          <div className="lyx-inline">
            <LoaderCircle size={18} className="lyx-spin" />
            正在检查排版…
          </div>
        )}
        {result && (
          <>
            <div className="lyx-academic-summary">
              <Icon size={22} />
              <div className="lyx-flex">
                <strong>
                  {filename}.{ext}
                </strong>
                <p>{result.summary}</p>
              </div>
            </div>
            {kind !== 'latex' && paper.layout?.thesis && (
              <p className="lyx-muted">
                分节和页码由 Word 排版。请在兼容编辑器中更新全部域，核对目录、页码、题注与跨页表格。
              </p>
            )}
            {kind === 'review' ? (
              <>
                <p className="lyx-caution">
                  此副本会显示批注人、原句、修改建议、处理状态及回复。建议以批注文字写入，Word
                  正文使用当前版本。外发前请核对隐私信息。
                </p>
                <details className="lyx-details" open>
                  <summary>批注预览 · {threads.length} 条</summary>
                  <div className="lyx-export-notes">
                    {threads.map((thread) => (
                      <article key={thread.id}>
                        <strong>
                          {thread.author} · {statuses[thread.status]}
                        </strong>
                        <p>{thread.message}</p>
                        {thread.original && <p className="lyx-muted">原句　{thread.original}</p>}
                        {thread.suggestion !== undefined && (
                          <p>建议　{thread.suggestion || '删除所选文字'}</p>
                        )}
                        {thread.replies.map((reply, i) => (
                          <p key={i}>
                            {reply.author}　{reply.text}
                          </p>
                        ))}
                      </article>
                    ))}
                  </div>
                </details>
              </>
            ) : kind === 'latex' ? (
              <>
                <p className="lyx-muted">
                  使用 XeLaTeX 与 Biber 编译。ZIP 不含审阅记录或私人题录笔记。文稿正文和署名会保留。
                </p>
                <details className="lyx-details">
                  <summary>查看 main.tex</summary>
                  <pre className="lyx-latex-source">{result.source}</pre>
                </details>
              </>
            ) : (
              <p className="lyx-muted">
                导出当前正文。公式可在支持 Office 数学格式的编辑器中修改，审阅记录和历史版本保留在灵元中。
              </p>
            )}
            {!!result.warnings.length && (
              <section className="lyx-export-notes">
                <strong className="lyx-caution">有 {result.warnings.length} 处需要复核</strong>
                {result.warnings.map((w, i) => (
                  <article key={i}>
                    <p>
                      {w.line ? '第 ' + w.line + ' 行　' : ''}
                      {w.reason}
                    </p>
                    <code>{w.source}</code>
                    {locate && w.line > 0 && (
                      <Button
                        tone="soft"
                        onClick={() => {
                          close()
                          locate(w)
                        }}
                      >
                        定位原文
                      </Button>
                    )}
                  </article>
                ))}
                <p className="lyx-muted">不能转换的公式以源码文字保留，建议核对后再提交。</p>
              </section>
            )}
          </>
        )}
        {error && (
          <p className="lyx-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

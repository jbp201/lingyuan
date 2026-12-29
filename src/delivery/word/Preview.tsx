import { memo, useMemo, useRef, useState } from 'react'
import { BookOpenCheck, FileCheck2, MessageSquareText, TriangleAlert } from 'lucide-react'
import { formatBytes } from '../../shared/lan'
import type { Paper } from '../../studio/model'
import { PaperPreview } from '../../studio/documents/PaperPreview'
import { previewMath } from '../../studio/documents/typesetting'
import { continuesTable, coverTitleLine, outlineOf, tableAt } from '../../studio/documents/thesis/plan'
import { inspectPaper, layoutOf } from '../../studio/documents/layout'
import { compileCitations } from '../../studio/research/citations'
import { splitTableRow } from '../../studio/sheets/delimited'
import { description, type ReadyWord } from './review'
import { bodyLines } from './source'
import '../../studio/documents/paper.css'

type PreviewProps = { title: string; paper: Paper }
export const Preview = memo(function Preview({ title, paper }: PreviewProps) {
  const [full, show] = useState(false)
  if (!full && paper.text.length > 128000)
    return (
      <div className="lyd-word-long">
        <BookOpenCheck size={22} />
        <strong>文稿有 {paper.text.length.toLocaleString('zh-CN')} 个字符</strong>
        <p>展开全文会增加本机内存使用。Word 检查和另存仍使用完整正文。</p>
        <button className="btn" type="button" onClick={() => show(true)}>
          展开完整预览
        </button>
      </div>
    )
  return <Page title={title} paper={paper} />
})

function formattedPreview(value: string) {
  if (!/<br\s*\/?>/iu.test(value)) return previewMath(value)
  const { lines, plain } = bodyLines(value)
  let inTable = false
  for (let i = 0; i < lines.length; i++) {
    inTable = (inTable && continuesTable(plain[i])) || tableAt(plain[i], plain[i + 1])
    // Decode to a text newline after GFM has delimited the cells. Do not
    // enable raw HTML rendering in the preview.
    if (inTable) lines[i] = lines[i].replace(/<br\s*\/?>/giu, '&#10;')
  }
  return previewMath(lines.join('\n'))
}

function Page({ title, paper }: PreviewProps) {
  const preview = useRef<HTMLDivElement>(null)
  const { text, citationStyle, references } = paper
  const citations = useMemo(
    () => compileCitations(text, references, citationStyle),
    [text, references, citationStyle],
  )
  const reading = useMemo(() => formattedPreview(citations.markdown), [citations])
  const headings = useMemo(() => outlineOf(text), [text])
  function jump(at: number) {
    const t = paper.layout?.thesis
    const hidden = t && coverTitleLine(text, headings, t, !!paper.layout?.cover)
    const index = headings.filter((item) => item.line !== hidden).findIndex((h) => h.at === at)
    if (index < 0) return
    const body = preview.current?.querySelector('article.lyx-type-' + paper.style)
    body?.querySelectorAll('h1,h2,h3,h4,h5,h6')[index]?.scrollIntoView({ block: 'start' })
  }
  return (
    <PaperPreview
      value={paper}
      title={title}
      preview={preview}
      structure={headings}
      reading={reading}
      focus={jump}
      citations={citations}
      openExternal={() => {}}
    />
  )
}

function checksFor(value: Paper, output: ReadyWord) {
  const brief = (text: string) => {
    const raw = text.slice(0, 200).replace(/\*\*([^*\n]+)\*\*/gu, '$1')
    return raw.trim().startsWith('|')
      ? splitTableRow(raw)
          .map((cell) => cell.replace(/\n/g, ' / '))
          .join(' · ')
      : raw
  }
  const checks = inspectPaper(value)
  const issues = checks.map((check) => ({
    title: check.title,
    body: brief(check.hint),
  }))
  if (layoutOf(value).contents && !outlineOf(value.text).some((h) => h.level >= 2 && h.level <= 4))
    issues.unshift({ title: '目录没有可收录的标题', body: '请在文稿中补充二至四级标题，或关闭自动目录。' })
  if (layoutOf(value).cover && !value.author && !layoutOf(value).school)
    issues.push({
      title: '封面署名为空',
      body: '将只显示本稿已有的封面字段，请按实际要求填写。',
    })
  if (/待核实|待确认|待核对/.test(value.text)) {
    const known = new Set(checks.filter((c) => c.title === '检查占位文字').map((c) => c.at))
    const { lines, plain } = bodyLines(value.text)
    let offset = 0
    for (const [i, row] of lines.entries()) {
      if (!known.has(offset) && /待核实|待确认|待核对/.test(plain[i]))
        issues.push({ title: '正文第 ' + (i + 1) + ' 行待确认', body: brief(plain[i]) })
      offset += row.length + 1
    }
  }
  return [
    ...output.warnings.map((w) => ({
      title: '正文第 ' + w.line + ' 行 · ' + w.reason,
      body: w.source.slice(0, 200),
    })),
    ...issues,
  ]
}

export function Report({ value, output, name }: { value: Paper; output: ReadyWord; name: string }) {
  const [limit, more] = useState(12)
  const checks = useMemo(() => checksFor(value, output), [value, output])
  const cites = useMemo(() => compileCitations(value.text, value.references, value.citationStyle), [value])
  const threads = value.review?.threads ?? []
  return (
    <>
      <section role="status">
        <div className="lyd-word-caption">
          <b>
            <FileCheck2 size={17} />
            已在本机生成待存文件
          </b>
        </div>
        <strong>{name}</strong>
        <p>
          {formatBytes(output.bytes.byteLength)} · A4 · {description(value)}
        </p>
        {output.plan && (
          <p>
            {output.plan.sections} 个分节 · {output.plan.tables} 张表格 · {output.plan.captions} 条题注
          </p>
        )}
        <p>
          {output.converted} 处 Word 公式 · {output.footnoteCount} 条脚注 · {cites.ordered.length}{' '}
          条已关联题录
        </p>
        {output.plan?.depth || layoutOf(value).contents ? (
          <p>请在 Word 中更新目录域并核对页码。屏幕仅预览版式。</p>
        ) : (
          <p>请在 Word 中核对最终分页与字体。</p>
        )}
      </section>
      {output.comments ? (
        <section>
          <div className="lyd-word-caption">
            <b>
              <MessageSquareText size={16} />
              含批注和回复 · {output.comments} 条
            </b>
          </div>
          <p className="lyd-word-alert">
            此稿会显示批注人、原句、建议和回复。若要发送清洁稿，请返回并取消包含批注。
          </p>
          {threads.some((t) => /^\s*\d+[.)、]\s/u.test(t.anchor.quote)) && (
            <p>有批注定位在数字编号上。为保留批注位置，本次含批注稿的有序列表沿用原文编号。</p>
          )}
          <details className="lyd-word-details">
            <summary>查看批注内容</summary>
            {threads.map((t) => (
              <article key={t.id}>
                <b>{t.author}</b>
                <p>{t.message}</p>
                {t.original && <p>原句　{t.original}</p>}
                {t.suggestion !== undefined && <p>建议　{t.suggestion || '删除选段'}</p>}
                {t.replies.map((reply, i) => (
                  <p key={i}>
                    {reply.author}　{reply.text}
                  </p>
                ))}
              </article>
            ))}
          </details>
        </section>
      ) : (
        <p>
          当前 Word 不含审阅批注和本机历史。{threads.length ? '原稿的批注仍保留。' : ''}
          {value.author || layoutOf(value).school ? '稿件仍可能带有署名、单位和文件属性。' : ''}
        </p>
      )}
      <section>
        <div className="lyd-word-caption">
          <b>
            {checks.length ? <TriangleAlert size={16} /> : <BookOpenCheck size={16} />}需核对 ·{' '}
            {checks.length} 项
          </b>
        </div>
        {!checks.length ? (
          <p>本次检查没有发现常见排版问题。事实、署名和文献出处仍需人工核实。</p>
        ) : (
          <div className="lyd-word-issues">
            {checks.slice(0, limit).map((item, i) => (
              <article key={i}>
                <strong>{item.title}</strong>
                <p>{item.body}</p>
              </article>
            ))}
            {limit < checks.length && (
              <button type="button" className="text-btn" onClick={() => more((n) => n + 30)}>
                继续查看 · 还有 {checks.length - limit} 项
              </button>
            )}
          </div>
        )}
      </section>
    </>
  )
}

import { useContext, useMemo, type RefObject } from 'react'
import { Pilcrow } from 'lucide-react'
import { Empty, ServicesContext } from '../shared'
import { CoverPage } from './PaperOptions'
import { coverOf, layoutOf } from './layout'
import { frontLabel, makePreview } from './thesis/preview'
import type { Heading } from './thesis/plan'
import type { Paper } from '../model'
import type { compileCitations } from '../research/citations'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

interface Props {
  value: Paper
  title: string
  openExternal?: (url: string) => void
  preview: RefObject<HTMLDivElement | null>
  reading: string
  structure: Heading[]
  focus: (at: number, end: number, scroll: boolean) => void
  citations: ReturnType<typeof compileCitations>
}
export function PaperPreview({
  value,
  title,
  preview,
  reading,
  structure,
  focus,
  citations,
  openExternal,
}: Props) {
  const services = useContext(ServicesContext)
  const openUrl = openExternal ?? services?.openUrl
  const format = layoutOf(value)
  const { text } = value
  const planned = useMemo(
    () => makePreview(value, format, coverOf(title, value, structure).title, reading, structure),
    [value, title, reading, structure, format],
  )
  const toc = format.contents && (
    <section className={planned?.inlineToc ? 'lyx-toc lyth-inset-toc' : 'lyx-paper lyx-toc'}>
      {planned && <small>目录 · 前置页 {frontLabel(format, value.pageNumbers)}</small>}
      <h1>目　录</h1>
      {(planned && !planned.error
        ? planned.tocRows
        : structure.filter((item) => item.level >= 2 && item.level <= 4)
      ).map((item) => (
        <button
          key={item.at}
          style={{ paddingLeft: (item.level - 2) * 18 }}
          onClick={() => focus(item.at, item.at, true)}
        >
          {'display' in item ? String(item.display) : item.title}
        </button>
      ))}
      {citations.references.length && !citations.hasReferenceHeading ? <p>参考文献</p> : null}
    </section>
  )
  return (
    <div className="lyx-reading" ref={preview}>
      {planned && (
        <div className="lyth-preview-note" role={planned.error ? 'alert' : undefined}>
          {planned.error ||
            (value.style === 'paper' ? '论文排版示意' : '版式示意') +
              ' · 仅标出分节位置，实际页码请在 Word 更新域后核对。'}
        </div>
      )}
      {format.cover && <CoverPage paper={value} title={title} />}
      {!planned?.inlineToc && toc}
      <article
        className={'lyx-paper lyx-type-' + value.style + (value.indent ? ' lyx-indented' : '')}
        data-thesis-table={planned?.rules.table}
        style={{
          lineHeight: value.lineSpacing,
          fontSize: format.points + 'pt',
          fontFamily: '"Times New Roman", "' + format.font + '", serif',
          ...planned?.bodyStyle,
        }}
      >
        {planned && !planned.error && planned.opening}
        {!planned && value.author && (
          <header>
            {value.author}　·　{title}
          </header>
        )}
        {text ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkMath]}
            remarkRehypeOptions={{ footnoteLabel: '脚注', footnoteBackLabel: '返回正文' }}
            rehypePlugins={[[rehypeKatex, { trust: false, strict: false, maxExpand: 400, maxSize: 40 }]]}
            components={{
              ...planned?.render(toc),
              a: ({ href, children }) => (
                <a
                  href={href}
                  onClick={(e) => {
                    e.preventDefault()
                    if (href?.startsWith('#')) {
                      const target = preview.current?.querySelector('#' + CSS.escape(href.slice(1)))
                      target?.scrollIntoView({ block: 'center' })
                    } else if (href) openUrl?.(href)
                  }}
                >
                  {children}
                </a>
              ),
              img: ({ src, alt, node }) => {
                const image =
                  typeof src === 'string' && /^lyfig-[\w-]+$/.test(src) ? value.figures?.[src] : undefined
                const item = !planned?.error && planned?.captions.get(node?.position?.start.line ?? 0)
                const caption = item && item.type === 'figure' ? item.prefix + item.text : alt
                return image ? (
                  <span className="lyx-paper-image">
                    <img src={image.data} alt={alt || ''} />
                    <small style={planned ? { fontSize: planned.rules.captionPoints + 'pt' } : undefined}>
                      {caption}
                    </small>
                  </span>
                ) : (
                  <span className="lyx-muted">〔{alt || '外部图片'}〕</span>
                )
              },
            }}
          >
            {planned?.content ?? reading}
          </ReactMarkdown>
        ) : (
          <Empty icon={Pilcrow} title="排版预览">
            <p>标题、列表、表格和文末题录会随正文更新。</p>
          </Empty>
        )}
      </article>
    </div>
  )
}

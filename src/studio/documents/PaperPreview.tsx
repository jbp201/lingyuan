import type { RefObject } from 'react'
import { Pilcrow } from 'lucide-react'
import { Empty, useStudio } from '../shared'
import { CoverPage } from './PaperOptions'
import { layoutOf } from './layout'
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
  preview: RefObject<HTMLDivElement | null>
  reading: string
  structure: { title: string; level: number; at: number }[]
  focus: (at: number, end: number, scroll: boolean) => void
  citations: ReturnType<typeof compileCitations>
}
export function PaperPreview({ value, title, preview, reading, structure, focus, citations }: Props) {
  const { openUrl } = useStudio()
  const format = layoutOf(value)
  const { text } = value
  return (
    <div className="lyx-reading" ref={preview}>
      {format.cover && <CoverPage paper={value} title={title} />}
      {format.contents && (
        <article className="lyx-paper lyx-toc">
          <h1>目　录</h1>
          {structure
            .filter((item) => item.level >= 2 && item.level <= 4)
            .map((item) => (
              <button
                key={item.at}
                style={{ paddingLeft: (item.level - 2) * 18 }}
                onClick={() => focus(item.at, item.at, true)}
              >
                {item.title}
              </button>
            ))}
          {citations.references.length && !citations.hasReferenceHeading ? <p>参考文献</p> : null}
        </article>
      )}
      <article
        className={'lyx-paper lyx-type-' + value.style + (value.indent ? ' lyx-indented' : '')}
        style={{
          lineHeight: value.lineSpacing,
          fontSize: format.points + 'pt',
          fontFamily: '"Times New Roman", "' + format.font + '", serif',
        }}
      >
        {value.author && (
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
              a: ({ href, children }) => (
                <a
                  href={href}
                  onClick={(e) => {
                    e.preventDefault()
                    if (href?.startsWith('#')) {
                      const target = preview.current?.querySelector('#' + CSS.escape(href.slice(1)))
                      target?.scrollIntoView({ block: 'center' })
                    } else if (href) openUrl(href)
                  }}
                >
                  {children}
                </a>
              ),
              img: ({ src, alt }) => {
                const image =
                  typeof src === 'string' && /^lyfig-[\w-]+$/.test(src) ? value.figures?.[src] : undefined
                return image ? (
                  <span className="lyx-paper-image">
                    <img src={image.data} alt={alt || ''} />
                    <small>{alt}</small>
                  </span>
                ) : (
                  <span className="lyx-muted">〔{alt || '外部图片'}〕</span>
                )
              },
            }}
          >
            {reading}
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

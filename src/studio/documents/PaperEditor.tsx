import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bold,
  BookOpen,
  Braces,
  ClipboardCheck,
  Heading2,
  ImagePlus,
  Italic,
  List,
  ListTree,
  Pilcrow,
  Quote,
  Search,
  Settings2,
  Sparkles,
  Table2,
  TextQuote,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { Assistant, Button, Dialog, Empty, Tabs, useStudio, Toolstrip, type EditorProps } from '../shared'
import { budget, figureKey, readFigure } from '../media'
import { citationLibrary } from '../library'
import { citeLabels, compileCitations, mergeSources, reference } from '../research/citations'
import { parseSources } from '../research/exchange'
import { errorText, type CitationStyle, type Paper, type PaperStyle, type Source } from '../model'
import { CoverPage, PageSetup, PaperCheck } from './PaperOptions'
import { layoutOf } from './layout'
import './paper.css'

type Pane = 'source' | 'both' | 'view'
type Tool = 'format' | 'outline' | 'search' | 'cite' | 'ai' | 'check'

const pageStyles: Record<PaperStyle, string> = { paper: '论文', report: '报告', memo: '简报' }
const words = (input: string) =>
  input.match(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[a-zA-Z0-9\u00C0-\u024F\u0370-\u052F]+/gu,
  )?.length ?? 0

function revealOffset(input: HTMLTextAreaElement, offset: number) {
  const style = getComputedStyle(input)
  const mirror = document.createElement('div')
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0',
    top: '0',
    width: input.clientWidth + 'px',
    font: style.font,
    paddingInline: style.paddingInline,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    boxSizing: 'border-box',
    tabSize: style.tabSize,
  })
  mirror.textContent = input.value.slice(0, offset) + '\u200b'
  document.body.append(mirror)
  const top = mirror.offsetHeight
  mirror.remove()
  input.scrollTop = Math.max(0, top - input.clientHeight * 0.25)
}

export default function PaperEditor({ value, title, change, locator }: EditorProps<Paper>) {
  const { openUrl, run } = useStudio()
  const figurePick = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [pane, setPane] = useState<Pane>('both')
  const [tool, setTool] = useState<Tool>()
  const [range, setRange] = useState([0, 0])
  const [find, setFind] = useState('')
  const [replace, setReplace] = useState('')
  const [sync, setSync] = useState(true)
  const mode = narrow && pane === 'both' ? 'source' : pane
  const { text, references, citationStyle } = value
  const format = layoutOf(value)
  const citations = useMemo(
    () => compileCitations(text, references, citationStyle),
    [text, references, citationStyle],
  )
  const structure = useMemo(
    () =>
      [...text.matchAll(/^(#{1,5})[ \t]+(.+)$/gm)].map((match) => ({
        title: match[2],
        level: match[1].length,
        at: match.index ?? 0,
      })),
    [text],
  )
  const count = useMemo(() => words(text), [text])
  const hits = find ? text.split(find).length - 1 : 0
  const close = () => setTool(undefined)
  const patch = (item: Partial<Paper>, group?: string) => change({ ...value, ...item }, group)
  const selection = (): [number, number] =>
    area.current ? [area.current.selectionStart, area.current.selectionEnd] : [text.length, text.length]

  useEffect(() => {
    const observer = new ResizeObserver(([size]) => setNarrow(size.contentRect.width < 780))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (locator?.offset === undefined) return
    const at = Math.min(text.length, Math.max(0, locator.offset))
    const end = Math.min(text.length, at + Math.max(0, locator.length ?? 0))
    const frame = requestAnimationFrame(() => {
      const input = area.current
      if (!input) return
      if (matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true })
      input.setSelectionRange(at, end)
      revealOffset(input, at)
    })
    return () => cancelAnimationFrame(frame)
  }, [locator])
  function focus(at: number, end = at, scroll = false) {
    if (mode === 'view') setPane('source')
    requestAnimationFrame(() => {
      const input = area.current
      if (!input) return
      input.focus()
      input.setSelectionRange(at, end)
      if (scroll) revealOffset(input, at)
    })
  }
  function splice(start: number, end: number, insert: string, extra: Partial<Paper> = {}) {
    patch({ text: text.slice(0, start) + insert + text.slice(end), ...extra })
    focus(start + insert.length)
  }
  function wrap(prefix: string, suffix: string, fallback: string) {
    const [a, b] = selection()
    const selected = text.slice(a, b) || fallback
    splice(a, b, prefix + selected + suffix)
    focus(a + prefix.length, a + prefix.length + selected.length)
  }
  function lines(prefix: string) {
    const [a, b] = selection()
    const beginning = text.lastIndexOf('\n', Math.max(-1, a - 1)) + 1
    const target = text
      .slice(beginning, b)
      .split('\n')
      .map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : prefix + line))
    splice(beginning, b, target.join('\n'))
  }
  function insertFigure(file?: File) {
    if (!file) return
    const [a, b] = selection()
    run('正在处理插图', async () => {
      if (file.size > 14 * 1024 * 1024) throw new Error('单张插图不能超过 14 MB。')
      const picture = await readFigure(new Uint8Array(await file.arrayBuffer()), file.type)
      const saved = Object.fromEntries(
        Object.entries(value.figures || {}).filter(([id]) => text.includes(id)),
      )
      budget(Object.values(saved), picture)
      const id = figureKey()
      const caption = (text.slice(a, b) || file.name.replace(/\.[^.]+$/, ''))
        .replace(/[\[\]\n]/g, ' ')
        .slice(0, 160)
      splice(a, b, '\n\n![' + caption + '](' + id + ')\n\n', { figures: { ...saved, [id]: picture } })
    })
  }
  function show(next: Tool) {
    const positions = selection()
    setRange(positions)
    if (next === 'search' && positions[0] !== positions[1]) setFind(text.slice(...positions))
    setTool(next)
  }
  const selected = text.slice(range[0], range[1])
  const toolbar = [
    { icon: Heading2, label: '小标题', click: () => lines('## ') },
    { icon: Bold, label: '加粗', click: () => wrap('**', '**', '重点') },
    { icon: Italic, label: '斜体', click: () => wrap('*', '*', '斜体') },
    { icon: List, label: '列表', click: () => lines('- ') },
    { icon: TextQuote, label: '引用段落', click: () => lines('> ') },
    {
      icon: Table2,
      label: '插入表格',
      click: () => wrap('\n\n| 项目 | 数值 |\n| --- | --- |\n| ', ' |  |\n\n', '内容'),
    },
    { icon: ImagePlus, label: '插入本机图片', click: () => figurePick.current?.click() },
    { icon: Braces, label: 'LaTeX 公式', click: () => wrap('$', '$', 'x^2') },
  ]
  return (
    <div ref={root} className="lyx-surface">
      <input
        type="file"
        hidden
        ref={figurePick}
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          insertFigure(file)
        }}
      />
      <Toolstrip>
        <Tabs<Pane>
          label="文稿视图"
          value={mode}
          onChange={setPane}
          options={
            narrow
              ? [
                  ['source', '编辑'],
                  ['view', '预览'],
                ]
              : [
                  ['source', '编辑'],
                  ['both', '双栏'],
                  ['view', '预览'],
                ]
          }
        />
        <Button label="排版设置" icon={Settings2} onClick={() => show('format')}>
          排版
        </Button>
        <Button label="插入文献" icon={Quote} onClick={() => show('cite')}>
          引文 {citations.ordered.length || ''}
        </Button>
        <Button icon={ClipboardCheck} onClick={() => show('check')}>
          自查
        </Button>
        <Button icon={Sparkles} tone="soft" onClick={() => show('ai')}>
          改写
        </Button>
        <span className="lyx-vert" />
        {mode !== 'view' &&
          toolbar.map(({ icon, label, click }) => (
            <Button key={label} icon={icon} label={label} onClick={click} />
          ))}
        <span className="lyx-tool-push" />
        <Button label="文稿大纲" icon={ListTree} onClick={() => show('outline')} />
        <Button label="查找和替换" icon={Search} onClick={() => show('search')} />
      </Toolstrip>
      <div className={'lyx-paper-work lyx-paper-' + mode}>
        {mode !== 'view' && (
          <textarea
            ref={area}
            className="lyx-manuscript"
            aria-label="文稿正文"
            spellCheck={false}
            placeholder={'# ' + title + '\n\n在这里写下第一段。支持 Markdown、表格和 LaTeX 公式。'}
            value={text}
            onChange={(e) => patch({ text: e.target.value }, 'typing')}
            onScroll={(e) => {
              const input = e.currentTarget,
                to = preview.current
              if (sync && to)
                to.scrollTop =
                  ((to.scrollHeight - to.clientHeight) * input.scrollTop) /
                  Math.max(1, input.scrollHeight - input.clientHeight)
            }}
            onKeyDown={(e) => {
              if (!e.ctrlKey && !e.metaKey) return
              const key = e.key.toLowerCase()
              if (key === 'b' || key === 'i') {
                e.preventDefault()
                toolbar[key === 'b' ? 1 : 2].click()
              }
              if (key === 'f') {
                e.preventDefault()
                show('search')
              }
            }}
          />
        )}
        {mode !== 'source' && (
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
                  rehypePlugins={[[rehypeKatex, { trust: false, strict: false }]]}
                  components={{
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        onClick={(e) => {
                          e.preventDefault()
                          if (href) openUrl(href)
                        }}
                      >
                        {children}
                      </a>
                    ),
                    img: ({ src, alt }) => {
                      const image =
                        typeof src === 'string' && /^lyfig-[\w-]+$/.test(src)
                          ? value.figures?.[src]
                          : undefined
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
                  {citations.markdown}
                </ReactMarkdown>
              ) : (
                <Empty icon={Pilcrow} title="排版预览">
                  <p>标题、列表、表格和文末题录会随正文更新。</p>
                </Empty>
              )}
            </article>
          </div>
        )}
      </div>
      <div className="lyx-foot">
        <span>
          {count.toLocaleString()} 字词　{structure.length} 个标题　{pageStyles[value.style]}
        </span>
        {citations.unresolved.length ? (
          <button className="lyx-error" onClick={() => show('cite')}>
            待补题录 {citations.unresolved.length} 条
          </button>
        ) : (
          <span>{citeLabels[citationStyle]}</span>
        )}
        {mode === 'both' && (
          <label className="lyx-check">
            <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
            同步滚动
          </label>
        )}
      </div>
      {tool === 'check' && <PaperCheck paper={value} close={close} focus={focus} />}
      {tool === 'format' && (
        <Dialog
          title="文稿排版"
          onClose={close}
          footer={
            <Button tone="primary" onClick={close}>
              完成
            </Button>
          }
        >
          <div className="lyx-stack">
            <label className="lyx-field">
              样式
              <Tabs<PaperStyle>
                label="文档样式"
                value={value.style}
                options={[
                  ['paper', '学位论文'],
                  ['report', '正式报告'],
                  ['memo', '简报'],
                ]}
                onChange={(style) =>
                  patch({ style, indent: style === 'paper', lineSpacing: style === 'paper' ? 1.5 : 1.4 })
                }
              />
            </label>
            <label className="lyx-field">
              署名与页眉
              <input
                placeholder="作者或单位"
                value={value.author}
                onChange={(e) => patch({ author: e.target.value }, 'author')}
              />
            </label>
            <label className="lyx-field">
              行距
              <select
                value={value.lineSpacing}
                onChange={(e) => patch({ lineSpacing: Number(e.target.value) })}
              >
                {[1, 1.25, 1.4, 1.5, 1.75, 2].map((n) => (
                  <option key={n} value={n}>
                    {n} 倍
                  </option>
                ))}
              </select>
            </label>
            <label className="lyx-check">
              <input
                type="checkbox"
                checked={value.indent}
                onChange={(e) => patch({ indent: e.target.checked })}
              />
              正文首行缩进 2 字符
            </label>
            <label className="lyx-check">
              <input
                type="checkbox"
                checked={value.pageNumbers}
                onChange={(e) => patch({ pageNumbers: e.target.checked })}
              />
              Word 文档底部添加页码
            </label>
            <PageSetup paper={value} update={(layout, group) => patch({ layout }, group)} />
            <StylePick style={citationStyle} onSelect={(next) => patch({ citationStyle: next })} />
            <p className="lyx-muted">
              Word 使用 A4 纸张和分级标题。请按学校要求复核格式。设备没有指定字体时会使用备用字体，公式在
              Word 中保留 LaTeX 源码。
            </p>
          </div>
        </Dialog>
      )}
      {tool === 'outline' && (
        <Dialog title="文稿大纲" onClose={close}>
          {!structure.length ? (
            <Empty icon={ListTree} title="还没有标题">
              <p>用 # 和空格标出标题，就可以从这里跳转。</p>
            </Empty>
          ) : (
            <div className="lyx-outline">
              {structure.map((section) => (
                <button
                  key={section.at}
                  style={{ paddingLeft: (section.level - 1) * 16 + 8 }}
                  onClick={() => {
                    close()
                    focus(section.at, section.at, true)
                  }}
                >
                  {section.title}
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}
      {tool === 'search' && (
        <Dialog
          title="查找和替换"
          onClose={close}
          footer={
            <>
              <span className="lyx-muted lyx-flex">{hits} 处匹配</span>
              <Button
                disabled={!hits}
                onClick={() => {
                  const found = text.indexOf(find, range[1])
                  const at = found < 0 ? text.indexOf(find) : found
                  close()
                  focus(at, at + find.length, true)
                }}
              >
                下一处
              </Button>
              <Button
                disabled={!hits}
                tone="primary"
                onClick={() => {
                  patch({ text: text.replaceAll(find, () => replace) })
                  close()
                }}
              >
                全部替换
              </Button>
            </>
          }
        >
          <div className="lyx-stack">
            <label className="lyx-field">
              查找
              <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
            <label className="lyx-field">
              替换为
              <input value={replace} onChange={(e) => setReplace(e.target.value)} />
            </label>
          </div>
        </Dialog>
      )}
      {tool === 'cite' && (
        <CitationDialog
          value={value}
          missing={citations.unresolved}
          onStyle={(style) => patch({ citationStyle: style })}
          onInsert={(item, locator, missingKey) => {
            const next = references.some((entry) => entry.key === item.key)
              ? references
              : [...references, item]
            close()
            if (missingKey) {
              const updated = text.replace(/\[@([\w:.-]+)(?=[,\]])/g, (marker, key) =>
                key === missingKey ? '[@' + item.key : marker,
              )
              patch({ references: next, text: updated })
            } else {
              const citation = '[@' + item.key + (locator ? ', ' + locator : '') + ']'
              splice(range[1], range[1], citation, { references: next })
            }
          }}
          close={close}
        />
      )}
      {tool === 'ai' && (
        <Assistant
          title={selected ? '修订选中文本' : '润色文稿'}
          excerpt={selected || text}
          choices={[
            '润色语句，保持事实和引文标记不变',
            '检查逻辑并给出具体修改意见',
            '整理为会议纪要',
            '提炼中英文摘要和关键词',
          ]}
          onClose={close}
          applyLabel={selected ? '替换选区' : '追加到文末'}
          onApply={(reply) =>
            selected ? splice(range[0], range[1], reply) : splice(text.length, text.length, '\n\n' + reply)
          }
        />
      )}
    </div>
  )
}

function StylePick({ style, onSelect }: { style: CitationStyle; onSelect: (v: CitationStyle) => void }) {
  return (
    <label className="lyx-field">
      引文样式
      <select value={style} onChange={(e) => onSelect(e.target.value as CitationStyle)}>
        {Object.entries(citeLabels).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

function CitationDialog({
  value,
  missing,
  close,
  onInsert,
  onStyle,
}: {
  value: Paper
  missing: string[]
  close: () => void
  onInsert: (source: Source, locator: string, missingKey: string) => void
  onStyle: (style: CitationStyle) => void
}) {
  const { scope } = useStudio()
  const [sources, setSources] = useState<Source[]>(value.references)
  const [filter, setFilter] = useState('')
  const [paste, setPaste] = useState('')
  const [locator, setLocator] = useState('')
  const [missingKey, setMissingKey] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void citationLibrary(scope)
      .then((all) => {
        if (active) setSources((rows) => mergeSources(rows, all).items)
      })
      .catch((e) => setError(errorText(e)))
    return () => {
      active = false
    }
  }, [scope])
  const matched = sources.filter((s) =>
    [s.title, ...s.authors, s.doi, s.year, s.key].join(' ').toLowerCase().includes(filter.toLowerCase()),
  )
  return (
    <Dialog title="插入引文" onClose={close} wide>
      <div className="lyx-stack">
        <StylePick style={value.citationStyle} onSelect={onStyle} />
        {missing.length > 0 && (
          <label className="lyx-field">
            补全缺失引文
            <select value={missingKey} onChange={(e) => setMissingKey(e.target.value)}>
              <option value="">在光标处插入新引文</option>
              {missing.map((key) => (
                <option key={key} value={key}>
                  替换所有 [@{key}] 的来源
                </option>
              ))}
            </select>
          </label>
        )}
        {!missingKey && (
          <label className="lyx-field">
            页码或章节（可选）
            <input
              value={locator}
              maxLength={60}
              onChange={(e) => setLocator(e.target.value.replaceAll(']', ''))}
              placeholder="例如 第 12 页、p. 18 或 第 3 章"
            />
          </label>
        )}
        <details className="lyx-details" open={!sources.length}>
          <summary>粘贴 BibTeX、RIS、CSL JSON 或题录</summary>
          <textarea
            value={paste}
            aria-label="粘贴题录"
            placeholder="每行一条参考文献，或粘贴题录文件内容"
            rows={4}
            onChange={(e) => setPaste(e.target.value)}
          />
          <Button
            tone="soft"
            disabled={!paste.trim()}
            onClick={() => {
              try {
                const entries = parseSources(paste)
                setSources(mergeSources(sources, entries).items)
                setPaste('')
                setError('')
              } catch (e) {
                setError(errorText(e))
              }
            }}
          >
            加入候选列表
          </Button>
        </details>
        {error && <p className="lyx-error">{error}</p>}
        <input
          type="search"
          placeholder="检索已存文献、作者、年份或 DOI"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {matched.length ? (
          <div className="lyx-outline">
            {matched.slice(0, 160).map((item) => (
              <button key={item.key} onClick={() => onInsert(item, locator.trim(), missingKey)}>
                {reference(item, value.citationStyle)}
                <small>
                  {item.provenance === 'local' ? '本地录入 · 待核对' : item.provenance}　[@{item.key}]
                </small>
              </button>
            ))}
          </div>
        ) : (
          <Empty icon={BookOpen} title="没有匹配的题录">
            <p>可粘贴资料，或先在文献库中检索并收藏。</p>
          </Empty>
        )}
      </div>
    </Dialog>
  )
}
